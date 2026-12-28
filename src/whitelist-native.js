'use strict';
const SERVICE_IDS=['20289430','20289553','20298043'];
const MAPS=['ASTRAEOS','RAGNAROK','DRAGONTOPIA'];
const EXACT_ID=/^[a-f0-9]{32}$/i;
function includesEOS(value,eos){
 if(Array.isArray(value))return value.some(x=>typeof x==='string'&&x.trim().toLowerCase()===eos.toLowerCase());
 if(typeof value!=='string')return false;
 return value.split(/[\s,;]+/).some(x=>EXACT_ID.test(x)&&x.toLowerCase()===eos.toLowerCase());
}
function matchesMap(gs,map,env){
 const actual=String(gs?.settings?.config?.map||gs?.game_specific?.map||'');
 const configured=MAPS.find(x=>new RegExp('\\b'+x+'\\b','i').test(actual));
 if(configured)return configured===map;
 const p='RCON_'+map+'_';
 const host=String(gs?.ip||gs?.hostname||'');
 return Boolean(env[p+'HOST']&&host===env[p+'HOST']&&Number(env[p+'PORT'])>0&&Number(env[p+'PORT'])===Number(gs?.rcon_port||gs?.settings?.config?.RCONPort||0));
}
async function gameserver(token,serviceId){
 const resp=await fetch('https://api.nitrado.net/services/'+serviceId+'/gameservers',{headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(7000)});
 if(!resp.ok)return null;
 return (await resp.json()).data?.gameserver||null;
}
function listPaths(gs){
 const logs=gs.game_specific?.log_files||[];
 const bases=['','/'];
 for(const log of logs){
  const p=typeof log==='string'?log:log?.path||log?.name;
  if(!p)continue;
  const i=p.search(/ShooterGame\//i);
  if(i>=0)bases.push(p.slice(0,i));
 }
 return [...new Set(bases.flatMap(base=>['Win64','Linux'].map(platform=>base+'ShooterGame/Binaries/'+platform+'/PlayersJoinNoCheckList.txt')))];
}
async function verifyNative(map,eos,env=process.env){
 if(!MAPS.includes(map)||!EXACT_ID.test(eos))return false;
 const db=require('./db'),vault=require('./crypto');
 const cfg=(await db.one('SELECT config FROM ark_guilds WHERE id=$1',['1413520544657313904']))?.config;
 const token=cfg?.nitrado_token_enc?vault.decrypt(cfg.nitrado_token_enc):env.NITRADO_TOKEN;
 if(!token)return false;
 const services=(await Promise.all(SERVICE_IDS.map(id=>gameserver(token,id).catch(()=>null)))).filter(gs=>gs&&matchesMap(gs,map,env));
 if(services.length!==1)return false;
 const gs=services[0];
 // Nitrado may expose an explicit normal whitelist field in its config.
 // Never treat an unrelated adm/tribe list or an exclusive list as proof.
 for(const section of Object.values(gs.settings||{})){
  if(!section||typeof section!=='object')continue;
  for(const [key,value] of Object.entries(section)){
   if(/^(?:white[-_ ]?list|players[-_ ]?join[-_ ]?no[-_ ]?check[-_ ]?list)$/i.test(key)&&includesEOS(value,eos))return true;
  }
 }
 const f=gs.credentials?.ftp;if(!f?.hostname||!f?.username||!f?.password)return false;
 const {Client}=require('basic-ftp'),{Writable}=require('node:stream');
 const ftp=new Client(8000);
 try{
  await ftp.access({host:f.hostname,port:Number(f.port||21),user:f.username,password:f.password,secure:env.NITRADO_FTP_TLS==='true'});
  for(const p of listPaths(gs)){
   try{
    const size=await ftp.size(p);if(!size||size>1000000)continue;
    let bytes=0;const chunks=[];
    await ftp.downloadTo(new Writable({write(chunk,enc,cb){bytes+=chunk.length;if(bytes>1000000)return cb(Error('list_limit'));chunks.push(Buffer.from(chunk));cb();}}),p);
    if(bytes===size&&includesEOS(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/,''),eos))return true;
   }catch{}
  }
 }finally{ftp.close();}
 return false;
}

// Read-only admission audit. Never writes Nitrado files, changes passwords,
// restarts a server, kicks players, or records their EOS IDs in logs.
const AUDIT_KEYS=/(?:exclusive|white[-_ ]?list|join[-_ ]?no[-_ ]?check|access[-_ ]?list|allowed[-_ ]?players|password)/i;
const SECRET_KEYS=/(?:admin|rcon|ftp|spectator|webhook|token|secret)/i;
const idValues=value=>{
 const result=new Set();
 const walk=x=>{
  if(typeof x==='string'){for(const item of x.split(/[\s,;]+/))if(EXACT_ID.test(item)||/^\d{17}$/.test(item))result.add(item.toLowerCase());}
  else if(Array.isArray(x))x.forEach(walk);
  else if(x&&typeof x==='object'){for(const [k,v] of Object.entries(x)){if(EXACT_ID.test(k)||/^\d{17}$/.test(k))result.add(k.toLowerCase());if(/^(?:id|eos|eos_id|steamid|steam_id|player_id|value)$/i.test(k))walk(v);}}
 };
 walk(value);return result;
};
function safeSettings(gs){
 const fields=[],ids=new Set(),exclusiveIds=new Set(),passwordStates=[],flags=[];
 for(const [section,config] of Object.entries(gs.settings||{})){
  if(!config||typeof config!=='object')continue;
  for(const [key,value] of Object.entries(config)){
   if(!AUDIT_KEYS.test(key)||SECRET_KEYS.test(key))continue;
   const safeKey=section+'.'+key;
   if(/password/i.test(key)){
    const present=typeof value==='string'?value.trim().length>0:typeof value==='boolean'?value:null;
    fields.push({key:safeKey,kind:'password',present});passwordStates.push(present);continue;
   }
   const norm=String(value??'').trim().toLowerCase();
   if(/^(?:true|false|1|0|on|off|yes|no)$/.test(norm)&&!Array.isArray(value)){
    const enabled=/^(?:true|1|on|yes)$/.test(norm);
    fields.push({key:safeKey,kind:'flag',enabled});if(/exclusive/i.test(key))flags.push(enabled);continue;
   }
   const list=idValues(value);
   const target=/exclusive/i.test(key)?exclusiveIds:ids;
   list.forEach(id=>target.add(id));
   fields.push({key:safeKey,kind:'list_or_other',ids:list.size,empty:value==null||value===''||(Array.isArray(value)&&value.length===0)});
  }
 }
 return {fields,ids,exclusiveIds,exclusive:flags.length?(flags.every(x=>x===true)?true:flags.every(x=>x===false)?false:null):null,password:passwordStates.includes(true)?true:passwordStates.length&&passwordStates.every(x=>x===false)?false:null};
}

function inspectIniAccess(text,env){
 let section='',password=null,exclusive=null,botPasswordMatches=null;
 for(const raw of String(text).split(/\r?\n/)){
  const line=raw.trim();if(!line||/^[;#]/.test(line))continue;
  const header=line.match(/^\[([^\]]+)\]$/);if(header){section=header[1].toLowerCase();continue;}
  if(section!=='serversettings')continue;
  const assign=line.match(/^([^=]+)=(.*)$/);if(!assign)continue;
  const key=assign[1].trim().toLowerCase(),value=assign[2].trim().replace(/^"(.*)"$/,'$1');
  if(key==='serverpassword'){password=value.length>0;botPasswordMatches=env.ARK_JOIN_PASSWORD?value===env.ARK_JOIN_PASSWORD:null;}
  if(key==='useexclusivelist'&&/^(?:true|false|1|0)$/i.test(value))exclusive=/^(?:true|1)$/i.test(value);
 }
 return {readable:true,password,exclusive,botPasswordMatches};
}
async function auditIni(ftp,gs,env){
 const logs=gs.game_specific?.log_files||[];
 const bases=['','/'];
 for(const log of logs){
  const filename=typeof log==='string'?log:log?.path||log?.name;
  if(!filename)continue;const i=filename.search(/ShooterGame\//i);
  if(i>=0)bases.push(filename.slice(0,i));
 }
 const paths=[...new Set(bases.flatMap(base=>['WindowsServer','LinuxServer'].map(platform=>base+'ShooterGame/Saved/Config/'+platform+'/GameUserSettings.ini')))];
 const {Writable}=require('node:stream');
 for(const p of paths){
  try{
   const size=await ftp.size(p);if(!size||size>2000000)continue;
   const chunks=[];let total=0;
   await ftp.downloadTo(new Writable({write(chunk,enc,cb){total+=chunk.length;if(total>2000000)return cb(Error('ini_limit'));chunks.push(Buffer.from(chunk));cb();}}),p);
   if(total!==size)continue;
   const result=inspectIniAccess(Buffer.concat(chunks).toString('utf8'),env);
   if(result.password!==null||result.exclusive!==null)return result;
  }catch{}
 }
 return {readable:false,password:null,exclusive:null,botPasswordMatches:null};
}

async function auditFiles(gs,env){
 const result={normal:new Set(),exclusive:new Set(),normalReadable:false,exclusiveReadable:false,ini:{readable:false,password:null,exclusive:null,botPasswordMatches:null}};
 const f=gs.credentials?.ftp;if(!f?.hostname||!f?.username||!f?.password)return result;
 const {Client}=require('basic-ftp'),{Writable}=require('node:stream');
 const ftp=new Client(5000);
 try{
  await ftp.access({host:f.hostname,port:Number(f.port||21),user:f.username,password:f.password,secure:env.NITRADO_FTP_TLS==='true'});
  result.ini=await auditIni(ftp,gs,env);
  for(const type of ['normal','exclusive']){
   const paths=listPaths(gs).map(p=>type==='normal'?p:p.replace('PlayersJoinNoCheckList.txt','PlayersExclusiveJoinList.txt'));
   for(const p of paths){
    try{
     const size=await ftp.size(p);if(!Number.isFinite(size)||size<0||size>1000000)continue;
     const chunks=[];let total=0;
     if(size)await ftp.downloadTo(new Writable({write(chunk,enc,cb){total+=chunk.length;if(total>1000000)return cb(Error('list_limit'));chunks.push(Buffer.from(chunk));cb();}}),p);
     if(total!==size)continue;
     result[type+'Readable']=true;
     idValues(Buffer.concat(chunks).toString('utf8').replace(/^\uFEFF/,'')).forEach(id=>result[type].add(id));
    }catch{}
   }
  }
 }catch{}finally{ftp.close();}
 return result;
}
async function auditAccess(env=process.env){
 const db=require('./db'),vault=require('./crypto'),call=require('./inventory').request;
 const config=(await db.one('SELECT config FROM ark_guilds WHERE id=$1',['1413520544657313904']))?.config;
 const token=config?.nitrado_token_enc?vault.decrypt(config.nitrado_token_enc):env.NITRADO_TOKEN;
 if(!token){console.warn('ARK access audit token unavailable');return;}
 const services=(await Promise.all(SERVICE_IDS.map(id=>gameserver(token,id).catch(()=>null)))).filter(Boolean);
 for(const map of MAPS){
  const found=services.filter(gs=>matchesMap(gs,map,env));
  if(found.length!==1){console.warn('ARK access audit '+map+' server_unverified');continue;}
  const gs=found[0],settings=safeSettings(gs);
  const files=await auditFiles(gs,env);
  const trusted=new Set([...settings.ids,...settings.exclusiveIds,...files.normal,...files.exclusive]);
  const p='RCON_'+map+'_',server={host:env[p+'HOST'],port:Number(env[p+'PORT']),password:env[p+'PASSWORD']||env.RCON_PASSWORD};
  let online=null,onlineInList=null;
  if(server.host&&server.port&&server.password){
   try{
    const reply=String(await call(server,'ListPlayers'));
    const matches=reply.split(/\r?\n/).map(x=>x.match(/^\s*\d+\.\s+.+,\s*([a-f0-9]{32})\s*$/i)).filter(Boolean);
    if(matches.length||/no players connected/i.test(reply)){const active=new Set(matches.map(x=>x[1].toLowerCase()));online=active.size;onlineInList=[...active].filter(id=>trusted.has(id)).length;}
   }catch{}
  }
  let approved=0,waiting=0;
  try{const counts=await db.one("SELECT count(*) FILTER(WHERE state='approved')::int AS approved,count(*) FILTER(WHERE state IN('pending','unconfirmed','processing'))::int AS waiting FROM ark_whitelist_requests WHERE guild_id=$1 AND map=$2",['1413520544657313904',map]);approved=counts?.approved||0;waiting=counts?.waiting||0;}catch{}
  const summary={map,exclusive:settings.exclusive,passwordSet:settings.password,ini:files.ini,configFields:settings.fields,normalFileReadable:files.normalReadable,normalFileCount:files.normal.size,exclusiveFileReadable:files.exclusiveReadable,exclusiveFileCount:files.exclusive.size,existingListCount:trusted.size,online,onlineInList,approved,waiting};
  console.log('ARK access audit '+JSON.stringify(summary));
 }
 console.log('ARK access audit complete read_only=true');
}

// Only accept explicit EOS evidence from the selected Nitrado service.
// A matching display name is a candidate for staff review, not proof of ownership.
function loggedEOS(lines,player){
 const target=String(player).trim().toLowerCase();
 const found=new Set();
 for(const entry of lines){
  if(typeof entry.player_name==='string'&&entry.player_name.trim().toLowerCase()===target&&EXACT_ID.test(entry.player_id||''))found.add(entry.player_id.toLowerCase());
  const line=String(entry.line||'');
  const match=line.match(/(?:Join succeeded:|Logout:)\s*(.+?)\s*\(\s*(?:EOS(?:[ _-]?ID)?|ProductUserId)\s*[:=]\s*([a-f0-9]{32})\s*\)/i);
  if(match&&match[1].trim().toLowerCase()===target)found.add(match[2].toLowerCase());
 }
 return found.size===1?[...found][0]:'';
}
async function lookupLoggedEOS(db,map,player,env=process.env){
 if(!MAPS.includes(map)||!player)return '';
 const cfg=(await db.one('SELECT config FROM ark_guilds WHERE id=$1',['1413520544657313904']))?.config;
 const token=cfg?.nitrado_token_enc?require('./crypto').decrypt(cfg.nitrado_token_enc):env.NITRADO_TOKEN;
 if(!token)return '';
 const servers=await Promise.all(SERVICE_IDS.map(async id=>({id,gs:await gameserver(token,id).catch(()=>null)})));
 const matches=servers.filter(x=>x.gs&&matchesMap(x.gs,map,env));
 if(matches.length!==1)return '';
 const source='Nitrado '+matches[0].id;
 const args=['1413520544657313904',source,player];
 const activity=await db.all("SELECT player_name,player_id FROM ark_activity_logs WHERE guild_id=$1 AND source=$2 AND lower(trim(player_name))=lower($3) AND player_id ~* '^[a-f0-9]{32}$' AND event_type IN ('connect','disconnect') LIMIT 1000",args);
 const raw=await db.all("SELECT line FROM ark_game_logs WHERE guild_id=$1 AND source=$2 AND strpos(lower(line),lower($3))>0 AND (line ILIKE '%EOS%' OR line ILIKE '%ProductUserId%') ORDER BY id DESC LIMIT 1000",args);
 return loggedEOS([...activity,...raw],player);
}

module.exports={loggedEOS,lookupLoggedEOS,verifyNative,includesEOS,matchesMap,listPaths,auditAccess,safeSettings,inspectIniAccess};
