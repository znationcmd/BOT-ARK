'use strict';
const GUILD='1413520544657313904', CHANNEL='1520214979838476460';
const MAPS={ASTRAEOS:{label:'Astraeos — Omega',color:0xa855f7},RAGNAROK:{label:'Ragnarok — Primal Chaos',color:0xef4444},DRAGONTOPIA:{label:'Dragontopia',color:0x38bdf8}};
const THREAD='Quêtes ARK — CMD EXTINCTION';
const art=require('./quest-card-art');
const fs=require('node:fs/promises'),os=require('node:os'),path=require('node:path'),crypto=require('node:crypto');
const cacheDir=path.join(os.tmpdir(),'ark-quest-art-v4');
const inFlight=new Map(),warmDone=new Set();let warmQueue=[],warmTimer=null,warmRunning=false,warmSignature='';
function sheetKey(map,group){return crypto.createHash('sha256').update(JSON.stringify([map,group])).digest('hex');}
async function cachedSheet(map,group){
 const key=sheetKey(map,group),file=path.join(cacheDir,key+'.webp');
 try{const b=await fs.readFile(file);if(b.length>100)return b;}catch{}
 if(inFlight.has(key))return inFlight.get(key);
 const promise=(async()=>{const bytes=await art.renderSheet(map,group);await fs.mkdir(cacheDir,{recursive:true});
  // Atomic cache write, never serve an incomplete image.
  const temp=file+'.'+process.pid+'.tmp';await fs.writeFile(temp,bytes);await fs.rename(temp,file);return bytes;
 })();
 inFlight.set(key,promise);
 try{return await promise;}finally{inFlight.delete(key);}
}
function scheduleWarm(){
 const signature=JSON.stringify([...memory].map(([m,data])=>[m,data.catalog]));
 const digest=crypto.createHash('sha256').update(signature).digest('hex');
 if(warmSignature!==digest){
  warmSignature=digest;warmQueue=[];
  // Prime the first pages of every map first, then the remaining pages.
  const max=Math.max(0,...[...memory.values()].map(data=>Math.ceil(data.catalog.length/PAGE_SIZE)));
  for(let page=1;page<=max;page++)for(const [map,data] of memory){
   const rows=data.catalog.slice((page-1)*PAGE_SIZE,page*PAGE_SIZE);
   for(let n=0;n<rows.length;n+=3){
    const group=rows.slice(n,n+3),key=sheetKey(map,group);
    if(!warmDone.has(key))warmQueue.push({map,group,key});
   }
  }
  console.log('ARK NATIVE QUEST cache scheduled sheets='+warmQueue.length);
 }
 armWarm();
}
function armWarm(){
 if(warmTimer||warmRunning||!warmQueue.length)return;
 warmTimer=setTimeout(async()=>{
  warmTimer=null;if(renderLocks.size){armWarm();return;}
  const item=warmQueue.shift();if(!item)return;
  warmRunning=true;
  try{await cachedSheet(item.map,item.group);warmDone.add(item.key);}
  catch(e){console.warn('ARK quest cache render '+(e.code||e.name));}
  finally{warmRunning=false;if(!warmQueue.length)console.log('ARK NATIVE QUEST cache ready sheets='+warmDone.size);armWarm();}
 },250);warmTimer.unref();
}

const PAGE_SIZE=15;
const safe=(v,n=250)=>String(v||'').replace(/[\x00-\x1f\x7f]/g,' ').replace(/[@]/g,'＠').replace(/([\\*_~\x60|<>])/g,'\\$1').trim().slice(0,n);
const yes=v=>/^(1|true|yes)$/i.test(String(v||'').trim());
const objectiveNames={kill:'Éliminer',tame:'Apprivoiser',harvest:'Récolter',collect:'Livrer',breed:'Remettre des œufs fécondés',level:'Atteindre le niveau',quests:'Terminer des quêtes',osd:'Défendre des OSD',node:'Protéger des veines',craft:'Fabriquer / obtenir',reach:'Atteindre un lieu'};
function className(value){return String(value||'').split(',').map(p=>p.split('/').pop().split('.').pop().replace(/_C$/i,'').replace(/_Character_BP$/i,'').replace(/^PrimalItem(?:Resource|Armor|Consumable|Structure|Weapon)?_?/i,'').replace(/_/g,' ')).join(', ');}
function objectives(fields){const f=fields;let items;
 if(f.goals)items=f.goals.split(';').map(s=>{const a=s.indexOf(':'),b=s.lastIndexOf(':');return [s.slice(0,a),s.slice(a+1,b),s.slice(b+1)];});
 else items=[[f.obj,f.target,f.count]];
 const names=String(f.targetname||'').split(';');
 return items.filter(a=>a[0]).slice(0,8).map(([obj,target,count],i)=>{
  const k=String(obj).toLowerCase(),label=objectiveNames[k]||obj;
  // Respecte les objectifs d'exploration qui masquent les coordonnées.
  const tar=k==='reach'?(String(target||'').split(',').slice(3).join(',').trim()||'Lieu à trouver')+(yes(f.marker)?' ('+String(target||'').split(',').slice(0,2).join(', ')+')':''):names[i]||className(target)||'';
  return safe(label+' : '+(count?count+' × ':'')+tar,300);
 });
}
function rewards(f){
 if(yes(f.hidereward))return 'Récompenses masquées par le mod';
 if(f.rewardtext)return safe(f.rewardtext.replace(/;/g,' · '),500);
 return (f.reward||'').split(';').filter(Boolean).map(r=>{
  const [type,target,amount]=r.split(':');
  if(type.toLowerCase()==='xp')return safe(target+' XP',90);
  return safe((amount?amount+' × ':'')+className(target||type),120);
 }).join(' · ').slice(0,500)||'À consulter en jeu';
}
function parseIni(text){
 let section=false,found=false,locked=false,rows=[];
 for(const raw of String(text).replace(/^\uFEFF/,'').split(/\r?\n/)){
  const line=raw.trim(),head=line.match(/^\[([^\]]+)\]$/);
  if(head){section=head[1].trim().toLowerCase()==='serenityquestsystem';found||=section;continue;}
  if(!section||/^[;#]/.test(line))continue;
  if(/^LockedQuests\s*=\s*Hide\s*$/i.test(line))locked=true;
  const m=line.match(/^Quest(\d{1,3})\s*=\s*(.+)$/i);if(!m||Number(m[1])<1||Number(m[1])>300)continue;
  const f=Object.create(null);
  for(const kv of m[2].split('|')){const i=kv.indexOf('=');if(i>0)f[kv.slice(0,i).trim().toLowerCase()]=kv.slice(i+1).trim();}
  if(f.id&&f.title)rows.push(f);
 }
 const unique=new Map();
 for(const f of rows){unique.set(f.id,f);}
 // Never expose inactive/hidden quests, hidden chain chapters or CompletionMessage.
 const catalog=[...unique.values()].map((f,index)=>{
  const hidden=yes(f.hidden),inactive=/^inactive$/i.test(f.status||''),lockedChapter=locked&&!!f.requires;
  const masked=hidden;
  return {ordinal:index+1,seed:require('node:crypto').createHash('sha256').update(f.id).digest('hex').slice(0,12),
   title:masked?'Quête secrète':safe(f.title,140),
   description:masked?'':safe(f.desc,500),category:masked?'Mystère':safe(f.cat||'Quête',70),
   type:masked?'Mystère':/^daily$/i.test(f.type)?'Quotidienne':/^weekly$/i.test(f.type)?'Hebdomadaire':'Normale',
   objectives:masked?[]:objectives(f),reward:masked?'Masquée jusqu’au déblocage':rewards(f),
   board:masked?'':safe(f.board,80),tribe:!masked&&/^tribe$/i.test(f.scope||''),
   auto:!masked&&yes(f.autoaccept),requires:!masked&&!!f.requires,level:!masked&&/^\d+$/.test(f.playerlevel||'')?Number(f.playerlevel):null,
   objective:masked?'secret':String(f.obj||f.goals?.split(':')[0]||'quest').toLowerCase(),
   status:hidden?'Secrète':inactive?'Désactivée':f.requires?'Prérequis de progression':'Disponible selon le journal',
   masked,public:!hidden&&!inactive&&!lockedChapter};
 });
 return {found,total:unique.size,quests:catalog.filter(q=>q.public),catalog};
}

const V2=32768, PREFIX='ark-native-quests:';
function gallery(name){return {type:12,items:[{media:{url:'attachment://'+name}}]};}
function action(map,opened){return {type:1,components:[{type:2,style:opened?2:1,custom_id:PREFIX+map+(opened?':close':''),label:opened?'Fermer les quêtes':'Voir les quêtes',emoji:{name:'📜'}}]};}
function panel(map,expanded=[]){
 const item=MAPS[map],name=map.toLowerCase()+'.webp';
 const blocks=[{type:10,content:'## '+item.label},gallery(name),action(map,expanded.length>0),...expanded];
 return {flags:V2,components:[{type:17,accent_color:item.color,components:blocks}],files:[{attachment:art.bannerPath(map),name}],allowedMentions:{parse:[]}};
}
const marker=map=>'CMD ARK · Quêtes Nitrado · '+map;
function matchesControl(items,map){
 return (items||[]).some(c=>{
  const id=c.customId||c.custom_id||c.data?.custom_id;
  return id===PREFIX+map||id===PREFIX+map+':close'||matchesControl(c.components||c.data?.components,map);
 });
}
function ownPanel(message,map,client){
 return message?.author?.id===client?.user?.id&&(message.embeds?.some(e=>e.footer?.text===marker(map))||matchesControl(message.components,map));
}
const memory=new Map(),renderLocks=new Set(),panelIds=new Map();let busy=false,threadId=null,initialized=false;
function editPayload(payload){return {...payload,content:null,embeds:[],attachments:[]};}
async function resolveThread(client){
 const ch=await client.channels.fetch(CHANNEL);
 if(!ch||ch.guildId!==GUILD)throw Error('wrong_channel');
 if(ch.isThread?.())return ch;
 if(![0,15].includes(ch.type))throw Error('unsupported_channel');
 const active=await ch.threads.fetchActive();
 let thread=active.threads.find(t=>t.name===THREAD&&t.ownerId===client.user.id);
 if(!thread){const archived=await ch.threads.fetchArchived({limit:100}).catch(()=>null);thread=archived?.threads.find(t=>t.name===THREAD&&t.ownerId===client.user.id);}
 if(thread)return thread;
 if(ch.type===15){
  const wanted=ch.availableTags?.find(t=>/qu[eê]te|quest/i.test(t.name)&&!t.moderated);
  const options={name:THREAD,autoArchiveDuration:1440,message:panel('ASTRAEOS')};
  if(wanted)options.appliedTags=[wanted.id];
  return ch.threads.create(options);
 }
 return ch.threads.create({name:THREAD,autoArchiveDuration:1440,type:11,reason:'Catalogue des quêtes ARK demandé'});
}
async function ensure(client){
 const t=await resolveThread(client);threadId=t.id;
 if(t.locked)throw Error('locked_thread');
 if(t.archived)await t.setArchived(false);
 const messages=await t.messages.fetch({limit:100});
 const starter=await t.fetchStarterMessage?.().catch(()=>null);
 const known=[...messages.values(),starter].filter(Boolean);
 for(const map of Object.keys(MAPS)){
  let found=known.find(m=>ownPanel(m,map,client));
  if(!found){const first=await t.messages.fetch({after:t.id,limit:100}).catch(()=>null);found=first&&[...first.values()].find(m=>ownPanel(m,map,client));}
  if(!found)found=await t.send(panel(map));
  else if(!found.flags?.has(V2)||!found.attachments?.some(a=>a.name===map.toLowerCase()+'.webp'))found=await found.edit(editPayload(panel(map)));
  panelIds.set(map,found.id);
 }
 initialized=true;console.log('ARK NATIVE QUEST FORUM ready thread='+t.id+' maps=3');
}
async function refresh(read){
 const results=await read();
 for(const r of results){
  if(!r.map||!Object.hasOwn(MAPS,r.map))continue;
  if(r.ini==null){console.warn('ARK NATIVE QUEST read unavailable '+r.map+' '+(r.error||'read_failed'));continue;}
  const parsed=parseIni(r.ini);
  if(!parsed.found){memory.delete(r.map);console.warn('ARK NATIVE QUEST Serenity section absent '+r.map);continue;}
  memory.set(r.map,{...parsed,at:Date.now()});console.log('ARK NATIVE QUEST loaded '+r.map+' public='+parsed.quests.length+' configured='+parsed.total);
 }
}
function start(client,read){
 const run=async()=>{if(busy)return;busy=true;try{
  if(!initialized)await ensure(client).catch(e=>console.warn('ARK NATIVE QUEST forum '+(e.code||e.message)));
  await refresh(read);scheduleWarm();
 }catch(e){console.warn('ARK NATIVE QUEST refresh '+(e.code||e.name));}finally{busy=false;}};
 const t=setInterval(run,300000);t.unref();run();
}
function questLines(q){
 return ['**'+q.title+'** — '+q.type+' · '+q.category,q.description,...q.objectives.map(o=>'• '+o),'Récompenses : '+q.reward,
 q.board?'Tableau de quête : '+q.board:'',q.tribe?'Quête de tribu':'',q.auto?'Activation automatique en jeu':'',q.requires?'Prérequis de progression en jeu':'',q.level?'Niveau joueur requis : '+q.level:''].filter(Boolean).join('\n');
}
function pageOf(data,page){
 const pages=Math.max(1,Math.ceil(data.catalog.length/PAGE_SIZE));
 const n=Math.max(1,Math.min(pages,Number.isSafeInteger(page)?page:1));
 return {page:n,pages,rows:data.catalog.slice((n-1)*PAGE_SIZE,n*PAGE_SIZE)};
}
function pagesControl(map,page,pages){return [{type:1,components:[
 {type:2,style:2,label:'Précédent',emoji:{name:'◀️'},custom_id:'ark-native-quests:'+map+':'+Math.max(1,page-1)+':prev',disabled:page===1},
 {type:2,style:2,label:'Page '+page+'/'+pages,custom_id:'ark-native-quests:'+map+':page',disabled:true},
 {type:2,style:2,label:'Suivant',emoji:{name:'▶️'},custom_id:'ark-native-quests:'+map+':'+Math.min(pages,page+1)+':next',disabled:page===pages}
]}];}
async function pagePayload(map,data,requested){
 const {page,pages,rows}=pageOf(data,requested);
 const status='**'+data.catalog.length+' quêtes configurées · Page '+page+'/'+pages+'** · '+rows[0].ordinal+' à '+rows.at(-1).ordinal+'.'+
 (Date.now()-data.at>600000?'\n⚠️ Dernière lecture non récente.':'')+'\n-# Acceptation et progression gérées en jeu (F3 ou L3 + R3).';
 const expanded=[{type:10,content:status},...pagesControl(map,page,pages)],payload=panel(map,expanded);
 const children=payload.components[0].components;
 try{
  for(let n=0;n<rows.length;n+=3){
   const group=rows.slice(n,n+3),name='quetes-'+map.toLowerCase()+'-'+page+'-'+(n/3+1)+'.webp';
   payload.files.push({attachment:await cachedSheet(map,group),name});children.push(gallery(name));
  }
 }catch(e){
  console.warn('ARK quest artwork fallback '+(e.code||e.name));
  children.splice(5);payload.files.splice(1);
  children.push({type:10,content:'Les images sont temporairement indisponibles. Consulte les détails ci-dessous.'});
 }
 const name='details-page-'+page+'.txt';
 payload.files.push({attachment:Buffer.from(rows.map(q=>'#'+q.ordinal+' '+q.status+'\n'+questLines(q)).join('\n\n----------------\n\n'),'utf8'),name});
 children.push({type:13,file:{url:'attachment://'+name}});
 return {payload:editPayload(payload),page,pages};
}
function loadingPanel(map,page,pages){
 const payload=panel(map,[{type:10,content:'⌛ Chargement de la page '+page+'/'+pages+'…'}]);
 // Keep the existing banner attachment, temporarily disable the one visible button.
 payload.components[0].components[2].components[0].disabled=true;
 return {components:payload.components,allowedMentions:{parse:[]}};
}
async function handle(i){
 if(!i.isButton()||!i.customId.startsWith(PREFIX))return false;
 const [,map,requested]=i.customId.split(':');
 const permitted=i.guildId===GUILD&&Object.hasOwn(MAPS,map)&&(i.channelId===threadId||i.channelId===CHANNEL||i.channel?.parentId===CHANNEL);
 if(!permitted){await i.reply({content:'Ce bouton est réservé au fil des quêtes ARK.',flags:64});return true;}
 const isCurrent=ownPanel(i.message,map,i.client)&&!i.message.flags?.has(64)&&(!panelIds.has(map)||panelIds.get(map)===i.message.id);
 if(!isCurrent){await i.deferUpdate().catch(()=>{});return true;}
 const key=i.message.id;
 // Deduplicate presses before any asynchronous work. Acknowledge duplicate presses silently.
 if(renderLocks.has(key)){await i.deferUpdate().catch(()=>{});return true;}
 renderLocks.add(key);
 try{
  await i.deferUpdate();
  if(requested==='close'){await i.message.edit(editPayload(panel(map)));console.log('ARK NATIVE QUEST closed '+map);return true;}
  const data=memory.get(map);
  if(!data?.catalog?.length){
   const unavailable=panel(map,[{type:10,content:'Catalogue en cours de synchronisation. Réessaie dans quelques instants.'}]);
   // Leave the opening button enabled.
   unavailable.components[0].components[2]=action(map,false);
   await i.message.edit(editPayload(unavailable));return true;
  }
  const n=pageOf(data,requested?Number(requested):1);
  const started=Date.now();
  // Update in place and lock navigation at once; no ephemeral messages.
  await i.message.edit(loadingPanel(map,n.page,n.pages));
  const {payload,page,pages}=await pagePayload(map,data,n.page);
  await i.message.edit(payload);
  console.log('ARK NATIVE QUEST inline '+map+' page='+page+'/'+pages+' ms='+(Date.now()-started)+' message='+key);
 }catch(e){
  console.warn('ARK NATIVE QUEST inline error '+map+' '+(e.code||e.name)+' '+String(e.message||'').slice(0,200));
  // Restore a usable, collapsed panel in the original place; never send loading spam.
  const recovered=panel(map,[{type:10,content:'Page temporairement indisponible. Réessaie en ouvrant les quêtes.'}]);
  recovered.components[0].components[2]=action(map,false);
  await i.message.edit(editPayload(recovered)).catch(()=>{});
 }finally{renderLocks.delete(key);armWarm();}
 return true;
}
module.exports={parseIni,panel,start,handle,pageOf,pagesControl,pagePayload,refresh,ownPanel,cachedSheet,loadingPanel};
