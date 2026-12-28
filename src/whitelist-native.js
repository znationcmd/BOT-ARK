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
module.exports={verifyNative,includesEOS,matchesMap,listPaths};
