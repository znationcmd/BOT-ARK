'use strict';
const {SlashCommandBuilder,MessageFlags}=require('discord.js');
const {createHash,randomUUID}=require('node:crypto');
const GUILD='1413520544657313904',CHANNEL='1415118957295304714';
const IMAGE='https://cdn.discordapp.com/attachments/1415118957295304714/1585253223671795722/IMG_2349.png?ex=6b33951d&is=6b32439d&hm=c78bd6e45aaceb46c10ec37da8741871f460e9a184be213d476b56bb60c283b6';

const TITLE='🎂 ANNIVERSAIRES — CMD EXTINCTION ARK';
const command=()=>new SlashCommandBuilder().setName('anniverssaire').setDescription('Enregistrer ton anniversaire et ton âge pour le cadeau')
 .addStringOption(o=>o.setName('date').setDescription('Date de naissance au format JJ/MM/AAAA (privée)').setRequired(true).setMaxLength(10))
 .addIntegerOption(o=>o.setName('age').setDescription('Ton âge actuel en années').setRequired(true).setMinValue(1).setMaxValue(120)).toJSON();
function listCommand(){
 return new SlashCommandBuilder().setName('anniversaire').setDescription('Gérer les anniversaires du serveur')
  .addSubcommand(x=>x.setName('liste').setDescription('Voir les 10 prochains anniversaires'))
  .addSubcommand(x=>x.setName('definir').setDescription('Enregistrer ou modifier ton anniversaire')
   .addIntegerOption(o=>o.setName('jour').setDescription('Jour de naissance').setRequired(true).setMinValue(1).setMaxValue(31))
   .addIntegerOption(o=>o.setName('mois').setDescription('Mois de naissance').setRequired(true).setMinValue(1).setMaxValue(12))
   .addIntegerOption(o=>o.setName('annee').setDescription('Année de naissance (facultative, privée)').setMinValue(1900).setMaxValue(9999))
   .addBooleanOption(o=>o.setName('afficher_age').setDescription('Autoriser l’affichage public de ton âge dans la liste')))
  .addSubcommand(x=>x.setName('activer').setDescription('Réactiver tes annonces et ta présence dans la liste'))
  .addSubcommand(x=>x.setName('desactiver').setDescription('Masquer ton anniversaire et suspendre les annonces'))
  .addSubcommand(x=>x.setName('retirer').setDescription('Supprimer ton anniversaire enregistré sur ce serveur'));
}
function panel(){return {embeds:[{title:TITLE,color:0x75d6ff,description:'**Hey explorateurs du Jurassique 🦖**\n\n• **/anniversaire definir** — enregistrer ta date.\n• **/anniversaire liste** — voir les 10 prochains anniversaires.\n• **/anniversaire activer**, **desactiver** ou **retirer** — gérer ton inscription.\n• Si tu souhaites aussi demander ton cadeau anniversaire, utilise **/anniverssaire** avec ta date complète et ton âge (enregistrés en privé).\n\n🎂 BOT ARK te souhaitera automatiquement ton anniversaire dans ce salon et préviendra la communauté et le staff, sans refaire de commande.\n\n**Important :** le staff vérifie l’éligibilité au cadeau. La date complète reste privée ; l’âge n’est affiché dans la liste que si tu l’autorises.',image:{url:IMAGE},footer:{text:'CMD EXTINCTION ARK • Cadeaux validés par le staff'}}],allowedMentions:{parse:[]}};}
function parisToday(now=new Date()){
 const parts=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Paris',day:'2-digit',month:'2-digit',year:'numeric'}).formatToParts(now);
 const v=Object.fromEntries(parts.map(p=>[p.type,p.value]));
 return {day:Number(v.day),month:Number(v.month),year:Number(v.year)};
}
function validDayMonth(day,month){
 if(!Number.isInteger(day)||!Number.isInteger(month)||day<1||month<1||month>12)return false;
 const dt=new Date(Date.UTC(2000,month-1,day));return dt.getUTCDate()===day&&dt.getUTCMonth()===month-1;
}
function dateOk(date,age){
 const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(date);if(!m)return false;
 const d=+m[1],mo=+m[2],y=+m[3],dt=new Date(Date.UTC(y,mo-1,d));
 if(dt.getUTCDate()!==d||dt.getUTCMonth()!==mo-1||dt.getUTCFullYear()!==y)return false;
 const today=parisToday();const yrs=today.year-y-(mo>today.month||mo===today.month&&d>today.day?1:0);
 return yrs===age&&age>=1&&age<=120;
}
function dueDates(now=new Date()){
 const today=parisToday(now),prev=new Date(Date.UTC(today.year,today.month-1,today.day)-86400000);
 return [{day:prev.getUTCDate(),month:prev.getUTCMonth()+1,year:prev.getUTCFullYear(),late:true},{...today,late:false}];
}
const schema=new WeakMap();
function ensureSchema(db){
 if(!schema.has(db)){
  const task=(async()=>{
   await db.query('CREATE TABLE IF NOT EXISTS ark_birthdays (guild_id TEXT NOT NULL,user_id TEXT NOT NULL,birth_date TEXT NOT NULL,age_at_registration INTEGER NOT NULL,registered_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),last_claim_year INTEGER,PRIMARY KEY(guild_id,user_id))');
   await db.query('ALTER TABLE ark_birthdays ADD COLUMN IF NOT EXISTS last_announced_year INTEGER');
   await db.query('CREATE TABLE IF NOT EXISTS ark_birthday_preferences (guild_id TEXT NOT NULL,user_id TEXT NOT NULL,enabled BOOLEAN NOT NULL DEFAULT TRUE,show_age BOOLEAN NOT NULL DEFAULT FALSE,updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),PRIMARY KEY(guild_id,user_id))');
  })().catch(e=>{schema.delete(db);throw e});
  schema.set(db,task);
 }
 return schema.get(db);
}
// Both legacy commands remain valid. Latest registration wins; previous markers
// are retained across both stores to prevent a duplicate public greeting.
function collectRegistrations(simple,full){
 const people=new Map();
 function add(userId,day,month,registeredAt,source,years,eligible,birthYear=null){
  userId=String(userId||'');if(!/^\d{15,25}$/.test(userId)||!validDayMonth(day,month))return;
  const time=Date.parse(registeredAt)||0;
  let row=people.get(userId);
  if(!row){row={userId,day,month,time,eligible:!!eligible,birthYear,years:new Set(),source};people.set(userId,row)}
  else if(time>row.time||time===row.time&&source==='full'&&row.source!=='full'){
   const sameDate=row.day===day&&row.month===month;
   row.day=day;row.month=month;row.time=time;row.eligible=!!eligible||sameDate&&row.eligible;row.birthYear=birthYear||(sameDate?row.birthYear:null);row.source=source;
  }else if(row.day===day&&row.month===month&&eligible){row.eligible=true;if(birthYear)row.birthYear=birthYear;}
  for(const year of years){if(Number.isInteger(Number(year))&&Number(year)>1900)row.years.add(Number(year))}
 }
 // Old rows may contain duplicate registrations; keep annual publication history.
 for(const row of simple)add(row.user_id,Number(row.data?.day),Number(row.data?.month),row.created_at,'simple',[row.data?.lastYear],false);
 for(const row of full){
  const m=/^(\d{2})\/(\d{2})\/(\d{4})$/.exec(row.birth_date||'');
  if(m)add(row.user_id,+m[1],+m[2],row.registered_at,'full',[row.last_announced_year,row.last_claim_year],Number(row.age_at_registration)>0,+m[3]);
 }
 return [...people.values()];
}
async function registrations(db,guildId){
 await ensureSchema(db);
 const [simple,full,prefs]=await Promise.all([
  db.all("SELECT user_id,data,created_at FROM ark_module_records WHERE guild_id=$1 AND module_key='birthdays' ORDER BY created_at DESC,id DESC",[guildId]),
  db.all('SELECT user_id,birth_date,age_at_registration,registered_at,last_announced_year,last_claim_year FROM ark_birthdays WHERE guild_id=$1',[guildId]),
  db.all('SELECT user_id,enabled,show_age FROM ark_birthday_preferences WHERE guild_id=$1',[guildId])
 ]);
 const map=new Map(prefs.map(p=>[String(p.user_id),p]));
 return collectRegistrations(simple,full).map(row=>({...row,enabled:map.get(row.userId)?.enabled!==false,showAge:map.get(row.userId)?.show_age===true}));
}
function upcoming(rows,now=new Date(),limit=10){
 const today=parisToday(now),start=Date.UTC(today.year,today.month-1,today.day);
 const result=[];
 for(const row of rows){
  if(row.enabled===false||!validDayMonth(row.day,row.month))continue;
  let next=null;
  for(let year=today.year;year<=today.year+8;year++){
   const timestamp=Date.UTC(year,row.month-1,row.day),date=new Date(timestamp);
   if(date.getUTCDate()===row.day&&date.getUTCMonth()===row.month-1&&timestamp>=start){next={year,timestamp};break}
  }
  if(!next)continue;
  const age=row.showAge===true&&Number.isInteger(row.birthYear)?next.year-row.birthYear:null;
  result.push({...row,...next,days:Math.round((next.timestamp-start)/86400000),age:age!==null&&age>=0&&age<=125?age:null});
 }
 return result.sort((a,b)=>a.timestamp-b.timestamp||a.userId.localeCompare(b.userId)).slice(0,limit);
}
const dateLabel=new Intl.DateTimeFormat('fr-FR',{day:'numeric',month:'long',year:'numeric',timeZone:'UTC'});
function delayLabel(days){if(days===0)return "aujourd’hui";if(days===1)return "demain";return 'dans '+days+' jours'}
function listPayload(entries){
 const lines=entries.map((row,index)=>'**'+(index+1)+'.** <@'+row.userId+'> — '+dateLabel.format(new Date(row.timestamp))+(row.age===null?'':' · **'+row.age+' ans**')+' · '+delayLabel(row.days)+' 🎉');
 return {embeds:[{title:'🎂 Les prochains anniversaires',color:0x75d6ff,
 description:lines.length?'Les '+lines.length+' prochains anniversaires enregistrés sur le serveur :\n\n'+lines.join('\n\n'):'Aucun anniversaire actif enregistré pour le moment.',
 footer:{text:'CMD EXTINCTION ARK · /anniversaire definir • activer • desactiver • retirer'}}],allowedMentions:{parse:[]}};
}
async function setPreference(db,guildId,userId,enabled,showAge=null){
 await db.query('INSERT INTO ark_birthday_preferences(guild_id,user_id,enabled,show_age) VALUES($1,$2,$3,COALESCE($4::boolean,FALSE)) ON CONFLICT(guild_id,user_id) DO UPDATE SET enabled=EXCLUDED.enabled,show_age=COALESCE($4::boolean,ark_birthday_preferences.show_age),updated_at=NOW()',[guildId,userId,enabled,showAge]);
}
async function handleManagement(i,db){
 if(!i.guildId){await i.reply({content:'Utilise cette commande dans un serveur.',flags:MessageFlags.Ephemeral});return true}
 const action=i.options.getSubcommand(false)||'definir',guildId=i.guildId,userId=i.user.id;
 await i.deferReply(action==='liste'?{}:{flags:MessageFlags.Ephemeral});
 try{
  await ensureSchema(db);
  if(action==='liste'){
   const candidates=upcoming(await registrations(db,guildId),new Date(),1000),entries=[];
   // Only skip people confirmed to have left; other API errors do not hide a valid registration.
   for(const row of candidates){
    if(i.guild?.members?.fetch){try{await i.guild.members.fetch(row.userId)}catch(e){if(Number(e.code)===10007)continue}}
    entries.push(row);if(entries.length===10)break;
   }
   await i.editReply(listPayload(entries));return true;
  }
  if(action==='retirer'){
   await db.tx(async()=>{
    await db.query("DELETE FROM ark_module_records WHERE guild_id=$1 AND user_id=$2 AND module_key='birthdays'",[guildId,userId]);
    await db.query('DELETE FROM ark_birthdays WHERE guild_id=$1 AND user_id=$2',[guildId,userId]);
    await db.query('DELETE FROM ark_birthday_preferences WHERE guild_id=$1 AND user_id=$2',[guildId,userId]);
   });
   await i.editReply('✅ Ton anniversaire a été retiré de ce serveur. Les annonces et la liste ne l’afficheront plus.');return true;
  }
  if(action==='activer'||action==='desactiver'){
   const row=(await registrations(db,guildId)).find(x=>x.userId===userId);
   if(!row){await i.editReply('Enregistre d’abord ton anniversaire avec /anniversaire definir.');return true}
   const enabled=action==='activer';
   await setPreference(db,guildId,userId,enabled);
   await i.editReply(enabled?'✅ Ton anniversaire est actif et apparaît dans la liste.':'✅ Ton anniversaire est masqué et les annonces sont désactivées.');
   if(enabled&&guildId===GUILD)void announceToday(i.client,db);
   return true;
  }
  if(action!=='definir'){await i.editReply('Commande inconnue.');return true}
  const day=i.options.getInteger('jour',true),month=i.options.getInteger('mois',true),year=i.options.getInteger('annee'),showAge=i.options.getBoolean('afficher_age');
  if(!validDayMonth(day,month)){await i.editReply('❌ Jour ou mois invalide.');return true}
  const today=parisToday(),date=String(day).padStart(2,'0')+'/'+String(month).padStart(2,'0');
  if(year!==null){
   const age=today.year-year-(month>today.month||month===today.month&&day>today.day?1:0);
   if(!dateOk(date+'/'+year,age)){await i.editReply('❌ Année de naissance invalide.');return true}
  }else if(showAge===true){
   const old=(await registrations(db,guildId)).find(x=>x.userId===userId);
   if(!old||old.day!==day||old.month!==month||!old.birthYear){await i.editReply('Pour afficher ton âge, ajoute ton année de naissance (qui restera privée).');return true}
  }
  await db.tx(async()=>{
   await db.query("INSERT INTO ark_module_records(id,guild_id,module_key,user_id,data) VALUES($1,$2,'birthdays',$3,$4)",[randomUUID(),guildId,userId,{day,month}]);
   if(year!==null){
    const age=today.year-year-(month>today.month||month===today.month&&day>today.day?1:0);
    await db.query('INSERT INTO ark_birthdays(guild_id,user_id,birth_date,age_at_registration) VALUES($1,$2,$3,$4) ON CONFLICT(guild_id,user_id) DO UPDATE SET birth_date=EXCLUDED.birth_date,age_at_registration=EXCLUDED.age_at_registration,registered_at=NOW()',[guildId,userId,date+'/'+year,age]);
   }
   await setPreference(db,guildId,userId,true,showAge);
  });
  await i.editReply('🎂 Anniversaire enregistré : **'+date+'**. Tu es dans la liste et le bot te le souhaitera automatiquement.'+(showAge===true?' Ton âge sera affiché dans la liste.':showAge===false?' Ton âge restera privé.':''));
  if(guildId===GUILD)void announceToday(i.client,db);
  return true;
 }catch(e){console.warn('ARK birthday management',e.code||e.message);await i.editReply('❌ Impossible de traiter la demande. Réessaie plus tard.');return true}
}
const keyFor=(userId,year)=>'ark_birthday_announcement:'+GUILD+':'+userId+':'+year;
async function announceOne(ch,db,row,occ){
 const key=keyFor(row.userId,occ.year);
 // The unique key is reserved inside a transaction, shared by every replica.
 // An unsuccessful Discord send rolls back, so the next run can retry.
 return db.tx(async()=>{
   const result=await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING RETURNING key',[key,'pending']);
   if(!result.rows?.length)return 'already';
   if(row.years.has(occ.year)){
    await db.query('UPDATE ark_system SET value=$2 WHERE key=$1',[key,'legacy-confirmed']);
    return 'already';
   }
   const text=occ.late?'🎉🦖 **JOYEUX ANNIVERSAIRE EN RETARD !** 🎂':'🎉🦖 **JOYEUX ANNIVERSAIRE !** 🎂';
   const message=await ch.send({content:text+'\n\nToute la communauté **CMD EXTINCTION ARK** souhaite un excellent anniversaire à <@'+row.userId+'> ! 🎁🌋'+(occ.late?'\nDésolé pour le retard !':'')+'\n\n**Staff :** '+(row.eligible?'pensez à vérifier et remettre son cadeau anniversaire exclusif.':'pensez à vérifier son éligibilité au cadeau anniversaire.')+'\nBon anniversaire, survivant !',allowedMentions:{parse:[],users:[row.userId]},nonce:createHash('sha256').update(key).digest('hex').slice(0,24),enforceNonce:true});
   await db.query('UPDATE ark_system SET value=$2 WHERE key=$1',[key,String(message.id)]);
   await db.query('UPDATE ark_birthdays SET last_announced_year=$3 WHERE guild_id=$1 AND user_id=$2 AND (last_announced_year IS NULL OR last_announced_year<$3)',[GUILD,row.userId,occ.year]);
   return 'sent';
 });
}
let timer=null,checking=false;
async function announceToday(client,db,now=new Date()){
 if(checking||!client?.isReady())return null;
 checking=true;
 const stats={registered:0,due:0,sent:0,already:0,failed:0};
 try{
  await ensureSchema(db);
  const ch=await client.channels.fetch(CHANNEL);
  if(!ch?.send||ch.guildId!==GUILD)throw Error('Salon anniversaires inaccessible');
  const rows=(await registrations(db,GUILD)).filter(row=>row.enabled);stats.registered=rows.length;
  for(const occ of dueDates(now)){
   for(const row of rows){
    if(row.day!==occ.day||row.month!==occ.month)continue;
    stats.due++;
    if(row.years.has(occ.year)){stats.already++;continue}
    try{const state=await announceOne(ch,db,row,occ);stats[state]++}
    catch(e){stats.failed++;console.warn('ARK birthday delivery retry',e.code||e.message)}
   }
  }
  console.log('ARK birthday check registered='+stats.registered+' due='+stats.due+' sent='+stats.sent+' already='+stats.already+' failed='+stats.failed);
  return stats;
 }catch(e){console.warn('ARK birthday announcements',e.code||e.message);return null}finally{checking=false}
}
async function handle(i,db){
 if(!i.isChatInputCommand?.())return false;
 if(i.commandName==='anniversaire')return handleManagement(i,db);
 if(i.commandName!=='anniverssaire')return false;
 await i.deferReply({flags:MessageFlags.Ephemeral});
 if(i.guildId!==GUILD||i.channelId!==CHANNEL){await i.editReply('Utilise cette commande dans <#'+CHANNEL+'>.');return true;}
 const date=i.options.getString('date'),age=i.options.getInteger('age');
 if(!dateOk(date,age)){await i.editReply('❌ Date ou âge incorrect. Utilise JJ/MM/AAAA et ton âge actuel exact.');return true;}
 try{
  await ensureSchema(db);
  const [dd,mm]=date.split('/').map(Number),today=parisToday(),isToday=dd===today.day&&mm===today.month;
  await db.query('INSERT INTO ark_birthdays(guild_id,user_id,birth_date,age_at_registration) VALUES($1,$2,$3,$4) ON CONFLICT(guild_id,user_id) DO UPDATE SET birth_date=EXCLUDED.birth_date,age_at_registration=EXCLUDED.age_at_registration,registered_at=NOW()',[GUILD,i.user.id,date,age]);
  await setPreference(db,GUILD,i.user.id,true,null);
  await i.editReply(isToday?'🎉 Bon anniversaire ! Tes informations sont enregistrées. BOT ARK annonce automatiquement ton anniversaire et prévient le staff pour le cadeau.':'✅ Anniversaire enregistré. BOT ARK te le souhaitera automatiquement le jour J. Tes informations complètes restent privées.');
  void announceToday(i.client,db);
 }catch(e){console.error('ARK birthday',e.code||e.message);await i.editReply('❌ Enregistrement indisponible. Réessaie plus tard.');}
 return true;
}
async function ensure(client,db){if(!client?.isReady())return;const ch=await client.channels.fetch(CHANNEL);if(!ch?.messages||ch.guildId!==GUILD)return;const key='ark_birthday_panel:'+GUILD+':'+CHANNEL;const old=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);let msg=old?.value?await ch.messages.fetch(old.value).catch(()=>null):null;if(!msg){const recent=await ch.messages.fetch({limit:50});msg=recent.find(m=>m.author.id===client.user.id&&m.embeds?.[0]?.title===TITLE)||null;}if(msg)await msg.edit(panel());else msg=await ch.send(panel());await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);console.log('ARK birthday panel ready channel='+CHANNEL+' message='+msg.id);}

function start(client,db){
 if(timer)clearInterval(timer);
 void announceToday(client,db);
 timer=setInterval(()=>void announceToday(client,db),5*60*1000);timer.unref?.();
 return ()=>{if(timer){clearInterval(timer);timer=null;}};
}
module.exports={GUILD,CHANNEL,command,listCommand,handle,ensure,start,announceToday,validDayMonth,parisToday,dueDates,collectRegistrations,registrations,upcoming,listPayload,ensureSchema};
