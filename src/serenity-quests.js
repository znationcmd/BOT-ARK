'use strict';
const GUILD='1413520544657313904', CHANNEL='1520214979838476460';
const MAPS={ASTRAEOS:{label:'Astraeos — Omega',color:0xa855f7},RAGNAROK:{label:'Ragnarok — Primal Chaos',color:0xef4444},DRAGONTOPIA:{label:'Dragontopia',color:0x38bdf8}};
const THREAD='Quêtes ARK — CMD EXTINCTION';
const art=require('./quest-card-art');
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
  const masked=hidden||lockedChapter;
  return {ordinal:index+1,seed:require('node:crypto').createHash('sha256').update(f.id).digest('hex').slice(0,12),
   title:masked?(hidden?'Quête secrète':'Chapitre à débloquer'):safe(f.title,140),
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

function panel(map){const item=MAPS[map];return {
 embeds:[{title:item.label,description:'Catalogue des quêtes · 15 par page. Les quêtes secrètes ou verrouillées restent masquées jusqu’au déblocage en jeu.',color:item.color,image:{url:'attachment://'+map.toLowerCase()+'.webp'},footer:{text:'CMD ARK · Quêtes Nitrado · '+map}}],
 files:[{attachment:art.bannerPath(map),name:map.toLowerCase()+'.webp'}],
 components:[{type:1,components:[{type:2,style:1,custom_id:'ark-native-quests:'+map,label:'Voir les quêtes',emoji:{name:'📜'}}]}],allowedMentions:{parse:[]}
};}
const marker=map=>'CMD ARK · Quêtes Nitrado · '+map;
function ownPanel(message,map,client){return message?.author?.id===client.user.id&&message.embeds?.some(e=>e.footer?.text===marker(map));}
const memory=new Map();let busy=false,threadId=null,initialized=false;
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
  if(!found)await t.send(panel(map));
  else if(!found.attachments?.some(a=>a.name===map.toLowerCase()+'.webp')||found.embeds?.[0]?.description!==panel(map).embeds[0].description)await found.edit({...panel(map),attachments:[]});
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
  await refresh(read);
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
async function handle(i){
 if(!i.isButton()||!i.customId.startsWith('ark-native-quests:'))return false;
 const [,map,requested]=i.customId.split(':');
 if(i.guildId!==GUILD||!Object.hasOwn(MAPS,map)||!(i.channelId===threadId||i.channelId===CHANNEL||i.channel?.parentId===CHANNEL)){await i.reply({content:'Ce bouton est réservé au fil des quêtes ARK.',flags:64});return true;}
 if(requested)await i.deferUpdate();else await i.deferReply({flags:64});
 const data=memory.get(map);
 if(!data){await i.editReply({content:'Le catalogue de cette carte n’a pas encore été lu dans les fichiers Nitrado. Réessaie dans quelques minutes.',embeds:[],components:[],attachments:[]});return true;}
 if(!data.catalog.length){await i.editReply({content:'Aucune quête trouvée dans la configuration Serenity de '+MAPS[map].label+'.',embeds:[],components:[],attachments:[]});return true;}
 const {page,pages,rows}=pageOf(data,requested?Number(requested):1);
 const status='**'+MAPS[map].label+'** — '+data.catalog.length+' quêtes configurées · **Page '+page+'/'+pages+'** · '+rows[0].ordinal+' à '+rows.at(-1).ordinal+'.'+
 (Date.now()-data.at>600000?'\n⚠️ Dernière lecture non récente.':'')+'\nLes états individuels, rotations et acceptations restent gérés en jeu (F3 ou L3 + R3).';
 try{
  const files=[],embeds=[];
  for(let n=0;n<rows.length;n+=3){
   const group=rows.slice(n,n+3),name='quetes-'+map.toLowerCase()+'-'+page+'-'+(n/3+1)+'.webp';
   files.push({attachment:await art.renderSheet(map,group),name});
   embeds.push({color:MAPS[map].color,image:{url:'attachment://'+name}});
  }
  files.push({attachment:Buffer.from(rows.map(q=>'#'+q.ordinal+' '+q.status+'\n'+questLines(q)).join('\n\n----------------\n\n'),'utf8'),name:'details-page-'+page+'.txt'});
  await i.editReply({content:status,embeds,files,attachments:[],components:pagesControl(map,page,pages),allowedMentions:{parse:[]}});
 }catch(e){console.warn('ARK quest artwork fallback '+(e.code||e.name));await i.editReply({content:status+'\nLes images ne sont pas disponibles pour le moment.',files:[{attachment:Buffer.from(rows.map(q=>'#'+q.ordinal+' '+questLines(q)).join('\n\n'),'utf8'),name:'details-page-'+page+'.txt'}],embeds:[],attachments:[],components:pagesControl(map,page,pages),allowedMentions:{parse:[]}});}
 return true;
}
module.exports={parseIni,panel,start,handle,pageOf,pagesControl};
