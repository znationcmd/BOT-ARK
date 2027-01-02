const db=require('./db'),s=require('./service'),vault=require('./crypto');
const {fail}=require('./errors');
const {createAdminDeduper}=require('./admin-log-dedup');
async function api(token,path){const r=await fetch('https://api.nitrado.net'+path,{headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(15000)});if(!r.ok){const e=new Error('Nitrado HTTP '+r.status);e.code='nitrado_http_'+r.status+'_'+(path.includes('/file_server/')?'download':path.endsWith('/gameservers')?'gameserver':'services');throw e;}const b=await r.json();return b.data||b}
async function services(g){const row=await db.one('SELECT config FROM ark_guilds WHERE id=$1',[g]);if(!row?.config.nitrado_token_enc)fail('nitradoMissing');const b=await api(vault.decrypt(row.config.nitrado_token_enc),'/services');return (b.services||[]).map(x=>({id:x.id,label:x.details?.name||x.details?.game||String(x.id)}))}
async function poll(g){const row=await db.one('SELECT config FROM ark_guilds WHERE id=$1',[g]);const c=row?.config;if(!c?.nitrado_token_enc||!c.nitrado_service_id)fail('nitradoMissing');const token=vault.decrypt(c.nitrado_token_enc);let file=c.nitrado_log_path;
 if(!file){const data=await api(token,`/services/${encodeURIComponent(c.nitrado_service_id)}/gameservers`);const files=data.gameserver?.game_specific?.log_files||[];const f=files.find(x=>String(typeof x==='string'?x:x.path||x.name).includes('ShooterGame'))||files[0];file=typeof f==='string'?f:f?.path||f?.name;if(!file)fail('logPathMissing')}
 const info=await api(token,`/services/${encodeURIComponent(c.nitrado_service_id)}/gameservers/file_server/download?`+new URLSearchParams({file}));
 if(!info.token?.url||!info.token?.token)fail('nitradoError',502);const url=new URL(info.token.url);if(url.protocol!=='https:')fail('nitradoSecureUrl');url.searchParams.set('token',info.token.token);
 const response=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!response.ok)fail('nitradoError',502);
 const limit=1000000;let bytes=0;const chunks=[];for await(const chunk of response.body){bytes+=chunk.length;if(bytes>limit)fail('logTooLarge');chunks.push(Buffer.from(chunk));}
 const result=await s.rawLogs(g,'Nitrado '+c.nitrado_service_id,Buffer.concat(chunks).toString('utf8'));await db.query("UPDATE ark_guilds SET config=config||$2::jsonb WHERE id=$1",[g,JSON.stringify({last_poll:new Date().toISOString(),poll_error:null})]);return result;
}
let timer,busy=false;
function start(){timer=setInterval(async()=>{if(busy)return;busy=true;try{const rows=await db.all("SELECT id FROM ark_guilds WHERE config->>'nitrado_service_id' IS NOT NULL AND config->>'nitrado_service_id'<>''");for(const row of rows){try{await poll(row.id)}catch(e){await db.query('UPDATE ark_guilds SET config=config||$2::jsonb WHERE id=$1',[row.id,JSON.stringify({poll_error:e.code||'nitradoError'})]);}}}catch(e){console.error('Collecte logs :',e.code||e.name)}finally{busy=false}},Math.max(120000,Number(process.env.NITRADO_POLL_MS)||300000));timer.unref()}
async function readStructureFTP(gs,file,map){const {Client}=require('basic-ftp'),{Writable}=require('node:stream');const f=gs.credentials?.ftp;if(!f?.hostname||!f?.username||!f?.password){const e=new Error('FTP credentials missing');e.code='ftp_credentials_missing';throw e;}const ftp=new Client(20000);try{await ftp.access({host:f.hostname,port:Number(f.port||21),user:f.username,password:f.password,secure:process.env.NITRADO_FTP_TLS==='true'});const candidates=[file,file.replace(/^\/+/,''),'/'+file.replace(/^\/+/,''),file.replace(/^.*?\/ShooterGame\//,'ShooterGame/')];let selected,size;for(const p of [...new Set(candidates)]){try{size=await ftp.size(p);selected=p;break;}catch{}}if(!selected){const e=new Error('FTP log not found');e.code='ftp_log_not_found';throw e;}const chunks=[];let total=0;const out=new Writable({write(chunk,enc,cb){total+=chunk.length;if(total>2000000)return cb(new Error('FTP log limit'));chunks.push(Buffer.from(chunk));cb();}});await ftp.downloadTo(out,selected,Math.max(0,size-1000000));console.log('ARK structure FTP read '+map+' bytes='+total);return Buffer.concat(chunks);}finally{ftp.close();}}

const saveDiscoveryAt=new Map();
async function discoverWorldSave(gs,map,file){
 if(Date.now()-(saveDiscoveryAt.get(map)||0)<300000)return;
 saveDiscoveryAt.set(map,Date.now());
 const f=gs.credentials?.ftp;if(!f?.hostname||!f?.username||!f?.password)return;
 const {Client}=require('basic-ftp');const ftp=new Client(20000);
 try{
 await ftp.access({host:f.hostname,port:Number(f.port||21),user:f.username,password:f.password,secure:process.env.NITRADO_FTP_TLS==='true'});
 const root=file.replace(/\/Saved\/Logs\/.*$/i,'/Saved/SavedArks');
 const dirs=[root,root.replace(/^\/+/,''),'ShooterGame/Saved/SavedArks','/ShooterGame/Saved/SavedArks'];
 for(const dir of new Set(dirs)){
 if(!/SavedArks$/i.test(dir))continue;
 try{
 const entries=await ftp.list(dir);
 const candidates=entries.filter(x=>x.isFile&&/\.ark$/i.test(x.name));
 for(const sub of entries.filter(x=>x.isDirectory&&/^[\w-]+$/.test(x.name)&&x.name.toUpperCase().includes(map)).slice(0,5)){
 const children=await ftp.list(dir+'/'+sub.name);
 for(const x of children.filter(x=>x.isFile&&/\.ark$/i.test(x.name)))candidates.push({...x,name:sub.name+'/'+x.name});
 }
 console.log('ARK world save discovery '+map+' '+JSON.stringify(candidates.map(x=>({path:dir+'/'+x.name,size:x.size,modified:x.modifiedAt}))));
 if(candidates.length)return;
 }catch{}
 }
 console.warn('ARK world save not located '+map);
 }finally{ftp.close();}
}

const inspectedIni=new Set();
async function inspectLoggingIni(gs,map,file){if(inspectedIni.has(map))return;const {Client}=require('basic-ftp'),{Writable}=require('node:stream');const f=gs.credentials?.ftp;if(!f?.hostname||!f?.username||!f?.password)return;const ftp=new Client(20000);try{await ftp.access({host:f.hostname,port:Number(f.port||21),user:f.username,password:f.password,secure:process.env.NITRADO_FTP_TLS==='true'});const root=file.replace(/\/Saved\/Logs\/.*$/i,'/Saved/Config/WindowsServer/GameUserSettings.ini');const paths=[root,root.replace('WindowsServer','LinuxServer'),'/ShooterGame/Saved/Config/WindowsServer/GameUserSettings.ini','ShooterGame/Saved/Config/WindowsServer/GameUserSettings.ini','/ShooterGame/Saved/Config/LinuxServer/GameUserSettings.ini'];for(const p of [...new Set(paths)]){if(!/GameUserSettings\.ini$/i.test(p))continue;try{const size=await ftp.size(p);if(size>2000000)continue;const chunks=[];await ftp.downloadTo(new Writable({write(b,e,cb){chunks.push(Buffer.from(b));cb();}}),p);const ini=Buffer.concat(chunks).toString('utf8');const keys=['AdminLogging','ServerGameLogEnabled','ServerGameLogIncludeTribeLogs','TribeLogDestroyedEnemyStructures'];const result={};for(const k of keys){const m=ini.split(/\r?\n/).find(l=>l.trim().toLowerCase().startsWith(k.toLowerCase()+'='));const v=m?.split('=')[1]?.trim();result[k]=/^(true|false|0|1)$/i.test(v||'')?v:'absent';}console.log('ARK logging INI '+map+' '+JSON.stringify(result));inspectedIni.add(map);return;}catch{}}console.warn('ARK logging INI not found '+map);}finally{ftp.close();}}
const rconChecked=new Set();
async function inspectRconLog(map){if(rconChecked.has(map))return;const prefix='RCON_'+map+'_';const server={host:process.env[prefix+'HOST'],port:Number(process.env[prefix+'PORT']),password:process.env[prefix+'PASSWORD']||process.env.RCON_PASSWORD};if(!server.host||!server.port||!server.password)return;const raw=await require('./inventory').request(server,'GetGameLog');if(typeof raw!=='string')return;console.log('ARK GetGameLog '+map+' bytes='+Buffer.byteLength(raw)+' adminIndicators='+raw.split(/\r?\n/).filter(l=>/admin command|admincmd|admincheat/i.test(l)).length+' disabled='+/not enabled|disabled|unknown command/i.test(raw));rconChecked.add(map);}
async function datedLogFiles(gs,file,map){const {Client}=require('basic-ftp');const f=gs.credentials?.ftp;if(!f?.hostname||!f?.username||!f?.password)return [];const ftp=new Client(20000);try{await ftp.access({host:f.hostname,port:Number(f.port||21),user:f.username,password:f.password,secure:process.env.NITRADO_FTP_TLS==='true'});const dir=file.slice(0,file.lastIndexOf('/'));for(const p of [...new Set([dir,dir.replace(/^\/+/,''),'/'+dir.replace(/^\/+/,''),'ShooterGame/Saved/Logs','/ShooterGame/Saved/Logs'])]){if(!p)continue;try{const list=await ftp.list(p);const logs=list.filter(x=>x.isFile&&/\.log$|\.txt$/i.test(x.name)&&/^\d{4}[-._]?\d{2}[-._]?\d{2}|gamelog|servergame/i.test(x.name)).sort((a,b)=>(b.modifiedAt?.getTime()||0)-(a.modifiedAt?.getTime()||0)||b.name.localeCompare(a.name)).slice(0,3);console.log('ARK dated log files '+map+' count='+logs.length);return logs.map(x=>p+'/'+x.name);}catch{}}return [];}finally{ftp.close();}}
async function requestedRestart(token){const ids=['20289430','20289553','20298043'];await db.query('CREATE TABLE IF NOT EXISTS ark_maintenance_once (key text PRIMARY KEY, created_at timestamptz DEFAULT now())');for(const id of ids){const data=await api(token,'/services/'+id+'/gameservers');const gs=data.gameserver;const map=String(gs?.settings?.config?.map||gs?.game_specific?.map||'');if(!/astraeos|ragnarok|dragontopia/i.test(map)){console.warn('ARK requested restart skipped unverified map '+id);continue;}if(gs.status!=='started'&&gs.status!=='running'){console.warn('ARK requested restart skipped status '+id);continue;}const row=await db.one('INSERT INTO ark_maintenance_once(key) VALUES($1) ON CONFLICT DO NOTHING RETURNING key',['user-restart-20261228:'+id]);if(!row)continue;try{const response=await fetch('https://api.nitrado.net/services/'+id+'/gameservers/restart',{method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(15000),redirect:'error'});console.log('ARK requested restart '+id+' HTTP '+response.status);}catch(e){console.warn('ARK requested restart uncertain '+id+' '+e.name);}}}
let feedBusy=false;const baselines=new Map();
async function structureFeed(client){if(feedBusy)return;feedBusy=true;try{const g='1413520544657313904';const row=await db.one('SELECT config FROM ark_guilds WHERE id=$1',[g]);const enc=row?.config?.nitrado_token_enc;const token=enc?vault.decrypt(enc):process.env.NITRADO_TOKEN;if(!token){console.warn('ARK structure feed: Nitrado token missing');return;}await requestedRestart(token).catch(e=>console.warn('ARK requested restart '+(e.code||e.name)));const channel=await client.channels.fetch('1520552620702302249');if(channel?.guildId!==g||!channel.isTextBased())return;const admin=await client.channels.fetch('1520552617573482556');const adminSafe=admin?.guildId===g&&admin.isTextBased()&&!admin.permissionsFor(admin.guild.roles.everyone)?.has(require('discord.js').PermissionFlagsBits.ViewChannel)&&!admin.guild.roles.cache.some(role=>!role.permissions.has(require('discord.js').PermissionFlagsBits.Administrator)&&!(role.managed&&role.tags?.botId===client.user.id)&&admin.permissionsFor(role)?.has(require('discord.js').PermissionFlagsBits.ViewChannel));console.log('ARK admin feed privacy '+(adminSafe?'ok':'blocked'));const list=await api(token,'/services');for(const svc of list.services||[]){try{const data=await api(token,'/services/'+encodeURIComponent(svc.id)+'/gameservers');const gs=data.gameserver;if(!gs)continue;const host=String(gs.ip||gs.hostname||'');const port=Number(gs.query_port||0);const map=['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].find(m=>{const h=process.env['RCON_'+m+'_HOST'];const p=Number(process.env['RCON_'+m+'_PORT']);return h&&host===h&&p&&p===Number(gs.rcon_port||gs.settings?.config?.RCONPort||0);})||['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].find(m=>new RegExp('\\b'+m+'\\b','i').test(String(gs.settings?.config?.map||gs.game_specific?.map||'')));if(!map){console.log('ARK structure feed unmatched service '+svc.id);continue;}const files=gs.game_specific?.log_files||[];const f=files.find(x=>/ShooterGame\.log$/i.test(typeof x==='string'?x:x.path||x.name||''));const file=typeof f==='string'?f:f?.path||f?.name;if(!file){console.log('ARK structure feed no ShooterGame.log '+map);continue;}await discoverWorldSave(gs,map,file).catch(e=>console.warn('ARK world save discovery failed '+map+' '+(e.code||e.name)));await inspectLoggingIni(gs,map,file).catch(e=>console.warn('ARK logging INI inspect '+map+' '+(e.code||e.name)));await inspectRconLog(map).catch(e=>console.warn('ARK GetGameLog failed '+map+' '+(e.code||e.name)));const dated=await datedLogFiles(gs,file,map).catch(()=>[]);const adminDedup=createAdminDeduper(db,String(svc.id));for(const activeFile of [...new Set([file,...dated])]){const tail=await readStructureFTP(gs,activeFile,map);const lines=tail.toString('utf8').split(/\r?\n/).slice(1,-1);const key=String(svc.id)+':'+activeFile;console.log('ARK admin log indicators '+map+' count='+lines.filter(l=>/admincmd|admincommand|admin command|adminlogging|enablecheats|servergamelog/i.test(l)).length);console.log('ARK build log indicators '+map+' count='+lines.filter(l=>s.parseArkActivity(l)?.event_type==='build').length);const previous=baselines.get(key);baselines.set(key,lines.at(-1));if(!previous)continue;const idx=lines.lastIndexOf(previous);if(idx<0){console.warn('ARK log baseline lost '+map);continue;}console.log('ARK new log lines '+map+' count='+(lines.length-idx-1));for(const line of lines.slice(idx+1)){const e=s.parseArkActivity(line);const cmd=line.match(/(?:AdminCmd|AdminCommand|Admin Command|AdminLogging)\s*[:=]\s*(.+)/i)||line.match(/\b(?:executed|issued|used|ran)\s+(?:an?\s+)?(?:admin|cheat)\s+command\s*[:=]?\s*(.+)/i)||line.match(/\b(?:Admin command executed|Command executed by admin)\s*[:=]\s*(.+)/i);const activation=line.match(/(?:Player\s+)?(.+?)\s+(?:has\s+)?(?:enabled|activated)\s+(?:admin commands|admin mode|cheats)\b/i);if(cmd||activation)console.log('ARK admin event detected '+map+' privacy='+adminSafe);if((cmd||activation)&&adminSafe){const value=cmd?cmd[1]:'Activation administrateur : '+activation[1];const safe=/password|enablecheats|serveradminpassword|token|secret/i.test(value)?'Commande sensible — contenu masqué':value.slice(0,1000);if(await adminDedup.claim(activeFile,line,activation?'activation':'command',value)){await admin.send({embeds:[{title:activation?'🔑 Activation administrateur':'⚙️ Commande administrateur',color:0x38bfc4,fields:[{name:'Carte',value:map},{name:'Événement',value:safe}],timestamp:new Date().toISOString()}],allowedMentions:{parse:[]}});console.log('ARK admin notification sent '+map);}else{console.log('ARK admin duplicate suppressed '+map);}}if(e?.event_type==='death'){
 const destinationId=require('./official-killfeed-artwork').channelId(map);
 const destination=destinationId?await client.channels.fetch(destinationId).catch(()=>null):null;
 if(destination?.guildId===g&&destination.isTextBased()&&await adminDedup.claim(activeFile,line,'killfeed',map)){
  const fields=[{name:'Victime',value:String(e.player_name||'Inconnue').slice(0,200)},{name:'Carte',value:map}];
  if(e.actor_name)fields.push({name:'Tueur / cause signalée',value:String(e.actor_name).slice(0,200)});
  else if(e.cause)fields.push({name:'Cause signalée',value:String(e.cause).slice(0,200)});
  if(e.weapon)fields.push({name:'Arme',value:String(e.weapon).slice(0,200)});
  await destination.send({embeds:[{title:'☠️ KILLFEED • '+map,color:0xb32630,fields,timestamp:new Date().toISOString(),footer:{text:'CMD EXTINCTION • Événement détecté dans les logs ARK'}}],allowedMentions:{parse:[]}});
  console.log('ARK killfeed published '+map+' channel='+destination.id);
 }
 continue;
}
if(e?.event_type!=='build')continue;console.log('ARK build event detected '+map);await channel.send({embeds:[{title:'🏗️ Structure placée',color:0x38bfc4,fields:[{name:'Joueur',value:e.player_name.slice(0,200)},{name:'Structure',value:e.object_name.slice(0,200)},{name:'Carte',value:map}],timestamp:new Date().toISOString()}],allowedMentions:{parse:[]}});}console.log('ARK structure feed read '+map);}}catch(e){console.warn('ARK structure feed service',svc.id,e.code||e.name);}}}catch(e){console.warn('ARK structure feed',e.code||e.name);}finally{feedBusy=false;}}
function startStructureFeed(client){const run=()=>structureFeed(client);const timer=setInterval(run,120000);timer.unref();run();}

const statusGuild='1413520544657313904',statusChannel='1587040792751505519',statusIds=['20289430','20289553','20298043'];
async function statusToken(){const row=await db.one('SELECT config FROM ark_guilds WHERE id=$1',[statusGuild]);return row?.config?.nitrado_token_enc?vault.decrypt(row.config.nitrado_token_enc):process.env.NITRADO_TOKEN;}
function statusMap(gs){return ['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].find(m=>new RegExp('\\b'+m+'\\b','i').test(String(gs.settings?.config?.map||gs.game_specific?.map||''))||(process.env['RCON_'+m+'_HOST']===String(gs.ip||gs.hostname||'')&&Number(process.env['RCON_'+m+'_PORT'])>0&&Number(process.env['RCON_'+m+'_PORT'])===Number(gs.rcon_port||gs.settings?.config?.RCONPort||0)));}
async function statusProbe(map){const p='RCON_'+map+'_';const server={host:process.env[p+'HOST'],port:Number(process.env[p+'PORT']),password:process.env[p+'PASSWORD']||process.env.RCON_PASSWORD};if(!server.host||!server.port||!server.password)return {};const t=Date.now();try{const raw=await require('./inventory').request(server,'ListPlayers');if(typeof raw!=='string')return {};const n=raw.split(/\r?\n/).filter(l=>/^\s*\d+\.\s+.+,\s*[0-9a-f]{32}\s*$/i.test(l)).length;return {ping:Date.now()-t,count:n||(/no players connected/i.test(raw)?0:undefined)};}catch{return {};}}
async function statusNetworkPing(gs,map){
const host=String(gs.ip||gs.hostname||'').split(':')[0],port=Number(process.env['QUERY_'+map+'_PORT']||gs.query_port||gs.query?.port||gs.settings?.config?.QueryPort||gs.game_specific?.query_port);
if(!require('node:net').isIP(host)||!Number.isInteger(port)||port<1||port>65535)return null;
return new Promise(resolve=>{const sock=require('node:dgram').createSocket('udp4');let done=false,challenge=false,t=0;const finish=v=>{if(done)return;done=true;clearTimeout(timer);try{sock.close();}catch{}resolve(v);};const timer=setTimeout(()=>finish(null),2500);const req=Buffer.concat([Buffer.from([255,255,255,255,0x54]),Buffer.from('Source Engine Query\\0'.replace('\\0',String.fromCharCode(0)))]);sock.on('error',()=>finish(null));sock.on('message',buf=>{if(buf.length<5||buf.readInt32LE(0)!==-1)return;if(buf[4]===0x41&&buf.length>=9&&!challenge){challenge=true;sock.send(Buffer.concat([req,buf.subarray(5,9)]),e=>{if(e)finish(null);});return;}if(buf[4]===0x49)finish(Math.max(1,Math.round(require('node:perf_hooks').performance.now()-t)));});sock.connect(port,host,()=>{t=require('node:perf_hooks').performance.now();sock.send(req,e=>{if(e)finish(null);});});});
}
async function statusResources(token,id,map){
try{const data=await api(token,'/services/'+id+'/gameservers/stats');const st=data?.stats||data?.gameserver||data||{};const latest=v=>{if(Array.isArray(v)){if(v.length===2&&v.every(x=>typeof x==='number')){const a=v[0],b=v[1];if(a>=1000000000&&a<=9999999999999)return latest(b);if(b>=1000000000&&b<=9999999999999)return latest(a);}for(let i=v.length-1;i>=0;i--){const n=latest(v[i]);if(n!==null)return n;}return null;}if(v&&typeof v==='object')return latest(v.value??v.y??v.usage);if(v==null||v==='')return null;const n=Number(v);return Number.isFinite(n)&&n>=0?n:null;};const ram=latest(st.memoryUsage),cpu=latest(st.cpuUsage);console.log('ARK STATS '+map+' fields='+Object.keys(st).join(',')+' ram='+ram+' cpu='+cpu);return {ram,cpu};}catch(e){console.warn('ARK STATS '+map+' '+(e.code||e.message));return {ram:null,cpu:null};}}
let statusBusy=false;const statusHistory=new Map();let statusPhoto=null;

async function restartSchedules(){
 const token=await statusToken();if(!token)throw Error('Nitrado token unavailable');
 const known={20289430:['ASTRAEOS',[20452285,20452288,20452291]],20289553:['DRAGONTOPIA',[20452294,20452297,20452303]],20298043:['RAGNAROK',[20413270,20452273,20452276]]};
 return Promise.all(Object.entries(known).map(async ([id,[map,ids]])=>{
 try{const data=await api(token,'/services/'+id+'/tasks');
 const times=(data.tasks||[]).filter(x=>ids.includes(Number(x.id))&&x.enabled!==false&&x.active!==false&&x.timezone==='Europe/Paris').map(x=>{
 const m=String(x.next_run).match(/^(\d{4})-(\d\d)-(\d\d)T(\d\d):(\d\d):(\d\d)$/);if(!m)return NaN;
 const target=Date.UTC(...[+m[1],+m[2]-1,+m[3],+m[4],+m[5],+m[6]]);
 const fmt=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hourCycle:'h23'});
 let t=target;for(let i=0;i<3;i++){const p=Object.fromEntries(fmt.formatToParts(new Date(t)).map(x=>[x.type,x.value]));t+=target-Date.UTC(+p.year,+p.month-1,+p.day,+p.hour,+p.minute,+p.second);}return t;
 }).filter(t=>Number.isFinite(t)&&t>Date.now()).sort((a,b)=>a-b);
 return {map,next:times[0]||null};
 }catch(e){console.warn('ARK restart schedule',map,e.code||e.name);return {map,next:null};}
 }));
}

async function maintenanceFeed(client,rows){
 const ch=await client.channels.fetch('1497973998959591637');
 if(ch?.guildId!==statusGuild||!ch.isTextBased())return;
 for(const r of rows.filter(Boolean)){
 const state=String(r.state||'').toLowerCase();
 const maintenance=/maintenance|maintain|wartung/.test(state);
 if(!maintenance&&!r.online)continue;
 const key='ark_nitrado_maintenance:'+r.id;
 const prior=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);
 if(maintenance&&prior?.value!=='maintenance'){
 await ch.send({embeds:[{title:'🛠️ MAINTENANCE NITRADO — '+r.map,description:'Nitrado indique une maintenance sur ce serveur. Durée non communiquée.\nDétection : <t:'+Math.floor(Date.now()/1000)+':F>',color:0xe67e22}],allowedMentions:{parse:[]}});
 }else if(!maintenance&&prior?.value==='maintenance'){
 await ch.send({embeds:[{title:'✅ FIN DE MAINTENANCE — '+r.map,description:'Le serveur est de nouveau indiqué en ligne par Nitrado.',color:0x2ecc71}],allowedMentions:{parse:[]}});
 }
 const value=maintenance?'maintenance':'online';
 if(prior?.value!==value)await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,value]);
 }
}

async function refreshStatus(client){if(statusBusy)return;statusBusy=true;try{const ch=await client.channels.fetch(statusChannel);if(ch?.guildId!==statusGuild||!ch.isTextBased())return;const token=await statusToken();if(!token)return;const rows=await Promise.all(statusIds.map(async id=>{try{const gs=(await api(token,'/services/'+id+'/gameservers')).gameserver;const map=statusMap(gs);if(!map)return null;const online=/^(started|running)$/i.test(gs.status);const [probe,ping,resources]=online?await Promise.all([statusProbe(map),statusNetworkPing(gs,map),statusResources(token,id,map)]):[{},null,{}];return {id,map,state:gs.status,online,...probe,ping,...resources,max:gs.slots??gs.query?.maxplayers};}catch{return null;}}));await maintenanceFeed(client,rows).catch(e=>console.warn('ARK maintenance feed',e.code||e.name));const containers=[],files=[];try{await db.query('CREATE TABLE IF NOT EXISTS ark_artwork_archive (source_id text PRIMARY KEY, mime text NOT NULL, image bytea NOT NULL)');const mid='1587899622800498778';let entry=await db.one('SELECT mime,image FROM ark_artwork_archive WHERE source_id=$1',[mid]);if(!entry){const source=await ch.messages.fetch(mid);const url=source.attachments.find(a=>a.contentType?.startsWith('image/')||/\.(png|jpe?g|webp|gif)$/i.test(a.name||''))?.url||source.embeds.find(e=>e.image?.url)?.image?.url;if(url){const res=await fetch(url,{signal:AbortSignal.timeout(12000)});if(!res.ok)throw Error('HTTP '+res.status);const image=Buffer.from(await res.arrayBuffer());if(!image.length||image.length>12*1024*1024)throw Error('image size');const meta=await require('sharp')(image).metadata();await db.query('INSERT INTO ark_artwork_archive(source_id,mime,image) VALUES($1,$2,$3) ON CONFLICT DO NOTHING',[mid,'image/'+meta.format,image]);entry=await db.one('SELECT mime,image FROM ark_artwork_archive WHERE source_id=$1',[mid]);console.log('ARK ARTWORK ARCHIVED '+mid+' bytes='+entry.image.length);}}if(entry){const name='ark-logo.'+entry.mime.split('/')[1];files.push({attachment:entry.image,name});statusPhoto='attachment://'+name;}}catch(e){statusPhoto=null;console.warn('ARK ARTWORK '+(e.code||e.message));}
for(const map of ['ASTRAEOS','RAGNAROK','DRAGONTOPIA']){
const r=rows.find(x=>x?.map===map),color={ASTRAEOS:0xa855f7,RAGNAROK:0xef4444,DRAGONTOPIA:0x38bdf8}[map],hex='#'+color.toString(16).padStart(6,'0');
const history=statusHistory.get(map)||[];history.push({players:r?.count??null,ping:r?.ping??null,ram:r?.ram??null,cpu:r?.cpu??null});if(history.length>60)history.shift();statusHistory.set(map,history);
const heading={type:10,content:'## '+map+(map==='ASTRAEOS'?' — OMEGA':map==='RAGNAROK'?' — PRIMAL CHAOS':'')+'\n'+(!r?'⚪ Indisponible':r.online?'🟢 En ligne':'🟠 '+String(r.state||'Inconnu'))+'\n👥 **'+(r?.count??'—')+' / '+(r?.max??'—')+' joueurs** · 📶 Ping **'+(r?.ping==null?'—':r.ping+' ms')+'**\n🧠 RAM : **'+(r?.ram??'—')+'** · ⚙️ CPU : **'+(r?.cpu??'—')+'**'};
const blocks=[statusPhoto?{type:9,components:[heading],accessory:{type:11,media:{url:statusPhoto}}}:heading];
try{
let svg='<svg xmlns="http://www.w3.org/2000/svg" width="900" height="495"><rect width="900" height="495" rx="18" fill="#111820"/><g font-family="sans-serif" fill="#e5e7eb"><text x="30" y="40" font-size="24" font-weight="bold">CMD EXTINCTION | LIVE MONITOR</text><rect x="20" y="65" width="860" height="415" rx="12" fill="#1c2530"/><text x="40" y="97" font-size="24" fill="'+hex+'">'+map+'</text><text x="860" y="97" text-anchor="end" font-size="20">'+(r?.count??'—')+'/'+(r?.max??'—')+' joueurs | '+(r?.ping??'—')+' ms</text>';
for(const [j,field,label,max] of [[0,'players','JOUEURS',Math.max(1,r?.max||10)],[1,'ping','PING A2S (ms)',Math.max(1,...history.map(v=>v.ping||0))],[2,'ram','RAM (NITRADO)',Math.max(1,...history.map(v=>v.ram||0))],[3,'cpu','CPU (NITRADO)',Math.max(1,...history.map(v=>v.cpu||0))]]){
const x=45+(j%2)*430,top=150+Math.floor(j/2)*180,w=380,h=115;svg+='<text x="'+x+'" y="'+(top-12)+'" font-size="16">'+label+'</text>';
for(let k=0;k<=4;k++){const y=top+k*h/4;svg+='<path d="M'+x+' '+y+' h'+w+'" stroke="#43505d" stroke-dasharray="4 5"/>';}
let run=[];const flush=()=>{if(!run.length)return;const d=run.map((p,k)=>(k?'L':'M')+p.join(' ')).join(' ');svg+='<path d="'+d+' L'+run.at(-1)[0]+' '+(top+h)+' L'+run[0][0]+' '+(top+h)+' Z" fill="'+hex+'" opacity=".15"/><path d="'+d+'" stroke="'+hex+'" stroke-width="3" fill="none"/><circle cx="'+run.at(-1)[0]+'" cy="'+run.at(-1)[1]+'" r="4" fill="'+hex+'"/>';run=[];};
history.forEach((v,k)=>{if(Number.isFinite(v[field]))run.push([x+(60-history.length+k)*w/59,top+h-Math.min(1,v[field]/max)*h]);else flush();});flush();
svg+='<text x="'+x+'" y="'+(top+h+22)+'" font-size="12" fill="#94a3b8">60 min</text><text x="'+(x+w)+'" y="'+(top+h+22)+'" text-anchor="end" font-size="12" fill="#94a3b8">Maintenant</text>';
}
const name='ark-'+map.toLowerCase()+'.png';files.push({attachment:await require('sharp')(Buffer.from(svg+'</g></svg>')).png().toBuffer(),name});blocks.push({type:12,items:[{media:{url:'attachment://'+name}}]});
}catch(e){console.warn('ARK chart',e.message);}
if(r)blocks.push({type:1,components:[{type:2,style:4,label:'Redémarrer',emoji:{name:'🔄'},custom_id:'ark-status:ask:'+r.id,disabled:!r.online},{type:2,style:2,label:'Liste des mods',emoji:{name:'📋'},custom_id:'ark-status:mods:'+r.id}]});
containers.push({type:17,accent_color:color,components:blocks});}
const payload={flags:32768,components:[{type:10,content:'# CMD EXTINCTION • ARK\n-# État des serveurs • Actualisation 60 s'},...containers],files,attachments:[],allowedMentions:{parse:[]}};const key='ark_status_panel_'+statusChannel;const saved=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);let msg=saved?await ch.messages.fetch(saved.value).catch(()=>null):null;if(!msg){const recent=await ch.messages.fetch({limit:50});msg=recent.find(m=>m.author.id===client.user.id&&(m.embeds[0]?.title==='CMD EXTINCTION — ÉTAT DES SERVEURS'||m.components?.[0]?.components?.[0]?.content?.includes('CMD EXTINCTION')));}if(msg&&msg.author.id===client.user.id){if(msg.flags.has(32768))await msg.edit(payload);else{const old=msg;msg=await ch.send(payload);await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);await old.delete().catch(()=>{});}}else msg=await ch.send(payload);await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);console.log('ARK status panel updated maps='+rows.filter(Boolean).length);}catch(e){console.warn('ARK status panel',e.code||e.name);}finally{statusBusy=false;}}

let patchFeedBusy=false;
async function patchFeed(client){
 if(patchFeedBusy||!client.isReady())return;patchFeedBusy=true;
 try{
 const ch=await client.channels.fetch('1415370568017903659');if(ch.guildId!==statusGuild||!ch.isTextBased())return;
 const save=async(k,v)=>db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[k,v]);
 try{
 const res=await fetch('https://api.steampowered.com/ISteamNews/GetNewsForApp/v2/?appid=2399830&count=30&maxlength=500',{signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('Steam HTTP '+res.status);
 const items=(await res.json()).appnews?.newsitems||[];
 const official=items.filter(x=>x.feedname==='steam_community_announcements'&&/patch|changelog|release notes|version|hotfix/i.test(x.title||'')&&/^https:\/\//.test(x.url||''));
 const key='ark_patch_wildcard_seen',old=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]),seen=new Set(old?JSON.parse(old.value):[]);
 for(const x of official.reverse()){if(seen.has(String(x.gid)))continue;if(old)await ch.send({embeds:[{title:String(x.title).slice(0,250),url:x.url,description:'Patch notes officielles ARK: Survival Ascended — Studio Wildcard',color:0x39b9c9}],allowedMentions:{parse:[]}});seen.add(String(x.gid));await save(key,JSON.stringify([...seen].slice(-300)));}
 if(!old)await save(key,JSON.stringify([...seen]));
 console.log('ARK Wildcard patch feed checked announcements='+official.length);
 }catch(e){console.warn('ARK Wildcard patch feed',e.message);}
 const token=await statusToken();if(!token){console.warn('ARK patch feed: Nitrado token unavailable');return;}
 const mods=new Map();
 let mapsRead=0;
 for(const id of statusIds){
  try{
   const gs=(await api(token,'/services/'+id+'/gameservers')).gameserver;
   const map=statusMap(gs),raw=gs.settings?.config?.['active-mods'];
   const ids=Array.isArray(raw)?raw:typeof raw==='string'?raw.split(','):[];
   if(!map||!ids.length)continue;
   mapsRead++;
   for(const m of ids.map(x=>String(x).trim().replace(/-dev$/,''))){
    if(!/^\d+$/.test(m))continue;
    if(!mods.has(m))mods.set(m,new Set());mods.get(m).add(map);
   }
  }catch(e){console.warn('ARK mod list unavailable',id,e.name);}
 }
 const apiKey=process.env.CURSEFORGE_API_KEY;
 // CMD Hosting already owns the provider credential; request public metadata only.
 const base=apiKey?'https://api.curseforge.com/v1/mods/':'https://cmd-hosting-mods-api-production.up.railway.app/api/mods/curseforge/mod/';
 const headers=apiKey?{'x-api-key':apiKey,Accept:'application/json'}:{Accept:'application/json'};
 const source=apiKey?'official':'cmd-hosting';
 async function getMod(id){
  const res=await fetch(base+id,{headers,signal:AbortSignal.timeout(15000),redirect:'error'});
  const data=await res.json().catch(()=>null);
  if(!res.ok){const e=Error('HTTP '+res.status+(data?.error==='curseforge_access_denied'?' CurseForge access denied':data?.error==='curseforge_api_key_required'?' CurseForge key missing':''));e.providerUnavailable=[401,403,429,503].includes(res.status);throw e;}
  const m=data?.data;if(String(m?.id)!==id||typeof m.name!=='string')throw Error('Invalid mod metadata');
  return m;
 }
 let checked=0,failed=0,announced=0,blocked=false;
 const queue=[...mods];
 const initial=new Map();
 if(queue.length){
  try{const id=queue[0][0];initial.set(id,await getMod(id));}
  catch(e){if(e.providerUnavailable){console.warn('ARK mod patch feed source='+source+' unavailable: '+e.message);return;}}
 }
 const worker=async()=>{
  while(queue.length&&!blocked){
   const [id,maps]=queue.shift();
   try{
    const m=initial.get(id)||await getMod(id);
    const files=(m.latestFiles||[]).filter(x=>x.releaseType===1&&x.isAvailable!==false&&Number.isFinite(Date.parse(x.fileDate)));
    const serverFiles=files.filter(x=>/windows.?server|linux.?server/i.test(x.fileName||x.displayName||''));
    const file=(serverFiles.length?serverFiles:files).sort((a,b)=>Date.parse(b.fileDate)-Date.parse(a.fileDate)||Number(b.id)-Number(a.id))[0];
    if(!file){checked++;continue;}
    const key='ark_mod_patch:'+id,old=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);
    if(old&&Number(file.id)>Number(old.value)){
     let url;
     try{const u=new URL(m.links?.websiteUrl);if(u.protocol==='https:'&&['www.curseforge.com','curseforge.com'].includes(u.hostname)&&u.pathname.startsWith('/ark-survival-ascended/mods/'))url=u.origin+u.pathname.replace(/\/$/,'')+'/files/'+file.id;}catch{}
     await ch.send({embeds:[{title:('🧩 PATCH NOTES — '+m.name).slice(0,250),description:'**Cartes concernées :** '+[...maps].sort().join(', ')+'\n**Version publiée :** '+String(file.displayName||file.fileName).slice(0,300)+'\n**Date :** <t:'+Math.floor(Date.parse(file.fileDate)/1000)+':F>\n'+(url?'Consultez les corrections détaillées avec le lien officiel ci-dessus.':'Notes détaillées sur CurseForge.')+'\nPublication disponible ; installation sur Nitrado non confirmée.',...(url?{url}:{}),color:0xf28c28,footer:{text:'CMD EXTINCTION • CurseForge'}}],allowedMentions:{parse:[]}});
     announced++;
    }
    if(!old||Number(file.id)>Number(old.value))await save(key,String(file.id));
    checked++;
   }catch(e){failed++;if(e.providerUnavailable)blocked=true;console.warn('ARK mod patch feed',id,e.message);}
  }
 };
 await Promise.all(Array.from({length:Math.min(4,queue.length)},worker));
 console.log('ARK patch feed checked maps='+mapsRead+' mods='+mods.size+' checked='+checked+' failed='+failed+' announced='+announced+' source='+source+' remaining='+queue.length);
 }finally{patchFeedBusy=false;}
}

function startStatus(client){patchFeed(client).catch(e=>console.warn('ARK patch feed',e.name));const pt=setInterval(()=>patchFeed(client).catch(e=>console.warn('ARK patch feed',e.name)),300000);pt.unref();refreshStatus(client);const t=setInterval(()=>refreshStatus(client),60000);t.unref();}
const modNameCache=new Map();
async function modName(id){const key=id.replace(/-dev$/,'');const cached=modNameCache.get(key);if(cached&&cached.until>Date.now())return cached.name;let name;try{if(process.env.CURSEFORGE_API_KEY){const res=await fetch('https://api.curseforge.com/v1/mods/'+key,{headers:{'x-api-key':process.env.CURSEFORGE_API_KEY},signal:AbortSignal.timeout(6000)});if(res.ok){const j=await res.json();if(String(j.data?.id)===key)name=j.data.name;}}if(!name){try{const res=await fetch('https://api.curseforge.com/v1/mods/'+key+'/files',{signal:AbortSignal.timeout(5000)});console.log('ARK mod official metadata HTTP '+res.status);}catch{}}if(!name){try{const res=await fetch('https://api.curse.tools/v1/cf/mods/'+key,{signal:AbortSignal.timeout(8000)});console.log('ARK mod proxy '+key+' HTTP '+res.status);if(res.ok){const j=await res.json();console.log('ARK mod metadata '+key+' game='+String(j.data?.gameId)+' matched='+(String(j.data?.id)===key));if(String(j.data?.id)===key&&typeof j.data?.name==='string')name=j.data.name;}}catch{}}if(!name){const res=await fetch('https://www.curseforge.com/ark-survival-ascended/mods/'+key,{signal:AbortSignal.timeout(6000)});if(res.ok){const html=await res.text();const title=html.match(/<meta[^>]+property="og:title"[^>]+content="([^"]+)"/i)?.[1];const canonical=html.match(/<link[^>]+rel="canonical"[^>]+href="([^"]+)"/i)?.[1];if(title&&canonical&&/\/ark-survival-ascended\/mods\//.test(canonical)&&! /curseforge\s*$|not found/i.test(title.replace(/.* - /,''))){name=title.split(' - ARK:')[0];}}}}catch{}if(name){name=String(name).replace(/[\r\n]/g,' ').replace(/&amp;/g,'&').slice(0,100);modNameCache.set(key,{name,until:Date.now()+86400000});}return name||(key==='933099'?'Super Cryo Storage':'Nom non disponible');}
async function modDraft(i){const {PermissionFlagsBits:P,MessageFlags:F}=require('discord.js');if(!(i.isButton()||i.isModalSubmit())||!i.customId.startsWith('ark-mod:'))return false;if(i.guildId!==statusGuild||i.channelId!==statusChannel||!i.memberPermissions?.has(P.Administrator)){await i.reply({content:'Accès administrateur requis.',flags:F.Ephemeral});return true;}const [,action,id]=i.customId.split(':');if(!statusIds.includes(id))return true;if(i.isButton()){await i.showModal({custom_id:'ark-mod:draft-'+action+':'+id,title:action==='add'?'Ajouter un mod':action==='remove'?'Retirer un mod':'Ordre de chargement',components:[{type:1,components:[{type:4,custom_id:'ids',label:action==='order'?'Liste complète des ID séparés par virgules':'ID CurseForge',style:action==='order'?2:1,required:true,max_length:1500}]}]});return true;}await i.deferReply({flags:F.Ephemeral});try{const gs=(await api(await statusToken(),'/services/'+id+'/gameservers')).gameserver;const map=statusMap(gs);const raw=gs.settings?.config?.['active-mods'];if(!map||typeof raw!=='string'||!/^\d+(?:-dev)?(?:\s*,\s*\d+(?:-dev)?)*$/.test(raw))throw Error('configuration');const before=raw.split(',').map(x=>x.trim());const input=i.fields.getTextInputValue('ids').trim().split(',').map(x=>x.trim());if(input.some(x=>!/^\d{5,12}$/.test(x))||new Set(input).size!==input.length)throw Error('identifiants');let after;if(action==='draft-add'){if(input.length!==1||before.includes(input[0]))throw Error('duplicate');after=[...before,...input];}else if(action==='draft-remove'){if(input.length!==1||!before.includes(input[0])||input[0]==='933099')throw Error('protected or absent');after=before.filter(x=>x!==input[0]);}else if(action==='draft-order'){if(input.length!==before.length||input.some(x=>!before.includes(x)))throw Error('order');after=input;}else throw Error('action');await db.query('CREATE TABLE IF NOT EXISTS ark_mod_drafts (service_id text PRIMARY KEY, actor text NOT NULL, before_ids jsonb NOT NULL, after_ids jsonb NOT NULL, created_at timestamptz DEFAULT now())');await db.query('INSERT INTO ark_mod_drafts(service_id,actor,before_ids,after_ids) VALUES($1,$2,$3::jsonb,$4::jsonb) ON CONFLICT(service_id) DO UPDATE SET actor=EXCLUDED.actor,before_ids=EXCLUDED.before_ids,after_ids=EXCLUDED.after_ids,created_at=now()',[id,i.user.id,JSON.stringify(before),JSON.stringify(after)]);await i.editReply('**'+map+' — Modification préparée**\nAvant : '+before.length+' mods • Après : '+after.length+' mods.\nConfiguration originale sauvegardée en base. Aucune modification Nitrado appliquée : écriture API non validée.');}catch(e){await i.editReply('Modification refusée : ID, ordre ou configuration invalide. SCS est protégé.');}return true;}
async function handleStatus(i){if(await modDraft(i))return true;if(!i.isButton()||!i.customId.startsWith('ark-status:'))return false;const {PermissionFlagsBits:P,MessageFlags:F}=require('discord.js');if(i.guildId!==statusGuild||i.channelId!==statusChannel||!i.memberPermissions?.has(P.Administrator)){await i.reply({content:'Réservé aux administrateurs.',flags:F.Ephemeral});return true;}const [,action,id]=i.customId.split(':');if(!statusIds.includes(id))return true;if(action==='mods'){await i.deferReply({flags:F.Ephemeral});try{const gs=(await api(await statusToken(),'/services/'+id+'/gameservers')).gameserver;const map=statusMap(gs);if(!map)throw Error('map');const candidates=[];for(const [section,obj] of Object.entries(gs.settings||{})){if(!obj||typeof obj!=='object')continue;for(const [key,value] of Object.entries(obj)){if(!/mod/i.test(key))continue;const str=Array.isArray(value)?value.join(','):typeof value==='string'?value.trim():'';if(/^\d+(?:-dev)?(?:\s*,\s*\d+(?:-dev)?)*$/.test(str))candidates.push({section,key,ids:str.split(',').map(x=>x.trim())});}}console.log('ARK mod settings '+map+' candidates='+JSON.stringify(candidates.map(x=>({section:x.section,key:x.key,count:x.ids.length}))));const exact=candidates.filter(x=>/^(activemods|active-mods|active_mods|modids|mod_ids|mods|modidlist)$/i.test(x.key));const chosen=exact.length===1?exact[0]:null;await i.editReply({content:chosen?'**'+map+' — '+chosen.ids.length+' mods configurés**\n'+(await Promise.all(chosen.ids.map(async(v,n)=>(n+1)+'. '+await modName(v)+' — '+v))).join('\n').slice(0,1700)+'\n\nModification directe en attente de validation de l’API Nitrado.':'Liste des mods non identifiée de manière certaine dans les paramètres Nitrado.',components:[{type:1,components:[{type:2,style:3,label:'Préparer ajout',custom_id:'ark-mod:add:'+id},{type:2,style:4,label:'Préparer retrait',custom_id:'ark-mod:remove:'+id},{type:2,style:2,label:'Préparer ordre',custom_id:'ark-mod:order:'+id}]}],allowedMentions:{parse:[]}});}catch(e){await i.editReply('Impossible de lire les mods actuellement.');}return true;}if(action==='ask'){await i.reply({content:'Confirmer le redémarrage ? Les joueurs seront déconnectés.',flags:F.Ephemeral,components:[{type:1,components:[{type:2,style:4,label:'Confirmer',custom_id:'ark-status:confirm:'+id}]}]});return true;}if(action!=='confirm')return true;await i.deferUpdate();try{const token=await statusToken();const gs=(await api(token,'/services/'+id+'/gameservers')).gameserver;const map=statusMap(gs);if(!map||!/^(started|running)$/i.test(gs.status))throw Error('server unavailable');const key='ark_status_restart_'+id;const claim=await db.one("INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value WHERE ark_system.value::bigint < $3 RETURNING key",[key,String(Date.now()),Date.now()-300000]);if(!claim){await i.editReply({content:'Redémarrage déjà demandé récemment.',components:[]});return true;}const res=await fetch('https://api.nitrado.net/services/'+id+'/gameservers/restart',{method:'POST',headers:{Authorization:'Bearer '+token,Accept:'application/json'},signal:AbortSignal.timeout(15000),redirect:'error'});await i.editReply({content:res.ok?'Demande de redémarrage acceptée : '+map:'Nitrado a refusé la demande (HTTP '+res.status+').',components:[]});console.log('ARK status restart '+map+' actor='+i.user.id+' HTTP '+res.status);}catch(e){await i.editReply({content:'Redémarrage non confirmé. Vérifie Nitrado avant de réessayer.',components:[]});}return true;}


// Lecture seule du GameUserSettings.ini : aucun changement de paramètres ni redémarrage.
async function readNativeQuestConfigs(){
 const token=await statusToken();if(!token)throw Error('nitrado_token_missing');
 return Promise.all(statusIds.map(async id=>{
  let map;
  try{
   const gs=(await api(token,'/services/'+id+'/gameservers')).gameserver;
   map=statusMap(gs)||['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].find(m=>new RegExp('(^|[^a-z])'+m+'([^a-z]|$)','i').test(String(gs?.settings?.config?.map||gs?.game_specific?.map||'')));
   if(!map)return {error:'unverified_map'};
   const files=gs.game_specific?.log_files||[];
   const log=files.map(x=>typeof x==='string'?x:x.path||x.name||'').find(x=>/ShooterGame\.log$/i.test(x));
   const root=log?.replace(/\/Saved\/Logs\/.*$/i,'/Saved/Config/WindowsServer/GameUserSettings.ini');
   const p=[root,root?.replace('WindowsServer','LinuxServer'),'/ShooterGame/Saved/Config/WindowsServer/GameUserSettings.ini','ShooterGame/Saved/Config/WindowsServer/GameUserSettings.ini','/ShooterGame/Saved/Config/LinuxServer/GameUserSettings.ini','ShooterGame/Saved/Config/LinuxServer/GameUserSettings.ini'];
   const candidates=[...new Set(p.filter(x=>x&&/GameUserSettings\.ini$/i.test(x)))];
   const f=gs.credentials?.ftp;
   if(!f?.hostname||!f?.username||!f?.password)return {map,error:'ftp_credentials_missing'};
   const {Client}=require('basic-ftp'),{Writable}=require('node:stream');
   const ftp=new Client(20000);
   try{
    await ftp.access({host:f.hostname,port:Number(f.port||21),user:f.username,password:f.password,secure:process.env.NITRADO_FTP_TLS==='true'});
    let readable=null;
    for(const path of candidates){
     try{
      const size=await ftp.size(path);if(size<1||size>2000000)continue;
      let total=0;const chunks=[];
      await ftp.downloadTo(new Writable({write(b,e,cb){total+=b.length;if(total>2000000)return cb(Error('ini_size'));chunks.push(Buffer.from(b));cb();}}),path);
      const bytes=Buffer.concat(chunks),ini=bytes[0]===255&&bytes[1]===254?bytes.toString('utf16le'):bytes.toString('utf8');
      if(readable===null)readable=ini;
      if(/^\s*\[SerenityQuestSystem\]\s*$/im.test(ini))return {map,ini};
     }catch{}
    }
    return readable!==null?{map,ini:readable}:{map,error:'ini_not_found'};
   }finally{ftp.close();}
  }catch(e){return {map,error:e.code||e.name};}
 }));
}
module.exports={readNativeQuestConfigs,restartSchedules,services,poll,start,startStructureFeed,startStatus,handleStatus,stop:()=>clearInterval(timer)};
