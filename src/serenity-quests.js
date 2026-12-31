'use strict';
const GUILD='1413520544657313904', CHANNEL='1520214979838476460';
const MAPS={ASTRAEOS:{label:'Astraeos — Omega',color:0xa855f7},RAGNAROK:{label:'Ragnarok — Primal Chaos',color:0xef4444},DRAGONTOPIA:{label:'Dragontopia',color:0x38bdf8}};
const THREAD='Quêtes ARK — CMD EXTINCTION';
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
 const publicRows=[...unique.values()].filter(f=>!yes(f.hidden)&&!/^inactive$/i.test(f.status||'')&&!(locked&&f.requires)).map(f=>({
  title:safe(f.title,140),description:safe(f.desc,500),category:safe(f.cat||'Quête',70),
  type:/^daily$/i.test(f.type)?'Quotidienne':/^weekly$/i.test(f.type)?'Hebdomadaire':'Normale',
  objectives:objectives(f),reward:rewards(f),board:safe(f.board,80),tribe:/^tribe$/i.test(f.scope||''),
  auto:yes(f.autoaccept),requires:!!f.requires,level:/^\d+$/.test(f.playerlevel||'')?Number(f.playerlevel):null
 }));
 return {found,total:unique.size,quests:publicRows};
}
function panel(map){const item=MAPS[map];return {
 embeds:[{title:item.label,description:'Consulte les quêtes configurées dans Serenity Quest System sur cette carte. L’activation et les récompenses restent gérées dans ARK.',color:item.color,footer:{text:'CMD ARK · Quêtes Nitrado · '+map}}],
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
async function handle(i){
 if(!i.isButton()||!i.customId.startsWith('ark-native-quests:'))return false;
 const map=i.customId.split(':')[1];
 if(i.guildId!==GUILD||!Object.hasOwn(MAPS,map)||!(i.channelId===threadId||i.channelId===CHANNEL||i.channel?.parentId===CHANNEL)){await i.reply({content:'Ce bouton est réservé au fil des quêtes ARK.',flags:64});return true;}
 await i.deferReply({flags:64});
 const data=memory.get(map);
 if(!data){await i.editReply('Le catalogue de cette carte n’a pas encore été lu dans les fichiers Nitrado. Réessaie dans quelques minutes.');return true;}
 if(!data.quests.length){await i.editReply('Aucune quête publique trouvée dans la configuration Serenity de '+MAPS[map].label+'. Les quêtes secrètes ou désactivées ne sont pas publiées.');return true;}
 const all=data.quests.map(questLines);
 const blocks=[];let current='';
 for(const part of all){if(current.length+part.length+2>3600){blocks.push(current);current='';}current+=(current?'\n\n':'')+part.slice(0,3400);}if(current)blocks.push(current);
 const status='**'+MAPS[map].label+'** — '+data.quests.length+' quêtes publiques configurées. Les rotations et prérequis réels sont vérifiés en jeu.'+(Date.now()-data.at>600000?'\n⚠️ Dernière lecture non récente.':'')+'\nOuvre le journal ARK (F3 ou L3 + R3) pour accepter la quête.';
 const payload={content:status,embeds:[{description:blocks[0],color:MAPS[map].color}],allowedMentions:{parse:[]}};
 if(blocks.length>1)payload.files=[{attachment:Buffer.from(all.join('\n\n----------------\n\n'),'utf8'),name:'quetes-'+map.toLowerCase()+'.txt'}];
 await i.editReply(payload);return true;
}
module.exports={parseIni,panel,start,handle};
