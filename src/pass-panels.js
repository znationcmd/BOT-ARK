'use strict';
const path=require('node:path');
const fs=require('node:fs/promises');
const channels={battle:'1586739702730330192',season:'1586739803054022778'};
const maps={ASTRAEOS:'Astraeos — Omega',RAGNAROK:'Ragnarok — Primal Chaos',DRAGONTOPIA:'Dragontopia — Shiny / Runic'};
const themes={
 COMMON:{title:'🏆 SEASON PASS • EXTINCTION',color:0xD4AF37,days:90,file:'season.webp',label:'🏆 Mon Season Pass',description:'Un parcours commun aux trois cartes.'},
 ASTRAEOS:{title:'🔮 ASTRAEOS • OMEGA',color:0xA855F7,days:30,file:'astraeos.webp',label:maps.ASTRAEOS,description:'Pass de combat Omega.'},
 RAGNAROK:{title:'🔥 RAGNAROK • PRIMAL CHAOS',color:0xDC2626,days:30,file:'ragnarok.webp',label:maps.RAGNAROK,description:'Pass de combat Primal Chaos.'},
 DRAGONTOPIA:{title:'🐉 DRAGONTOPIA • SHINY / RUNIC',color:0x22D3EE,days:30,file:'dragontopia.webp',label:maps.DRAGONTOPIA,description:'Pass de combat Shiny / Runic.'}
};
async function panelPayload(track){
 const season=track==='season';
 const keys=season?['COMMON']:Object.keys(maps);
 const files=await Promise.all(keys.map(async key=>{
  const name=themes[key].file;
  return {name,attachment:await fs.readFile(path.join(__dirname,'pass-assets',name))};
 }));
 return {content:null,attachments:[],files,embeds:keys.map(key=>{
  const t=themes[key];
  return {color:t.color,title:t.title,description:t.description+'\n**100 niveaux • Cycle de '+t.days+' jours**',image:{url:'attachment://'+t.file},footer:{text:'BOT ARK • CMD EXTINCTION ARK'}};
 }),components:keys.map(key=>({type:1,components:[{type:2,style:season?1:2,label:themes[key].label,custom_id:'arkpass:'+track+':'+key}]})),allowedMentions:{parse:[]}};
}
const inFlight=new WeakMap();
function ensure(client){
 if(inFlight.has(client))return inFlight.get(client);
 const task=refresh(client).finally(()=>inFlight.delete(client));
 inFlight.set(client,task);
 return task;
}
async function findPanel(c,client,track){
 let before;
 while(true){
  const messages=await c.messages.fetch({limit:100,...(before?{before}:{})});
  const old=messages.find(m=>m.author.id===client.user.id&&m.components.some(row=>row.components.some(b=>b.customId?.startsWith('arkpass:'+track+':'))));
  if(old)return old;
  if(messages.size<100)return null;
  before=messages.last().id;
 }
}
async function refresh(client){
 for(const [track,id] of Object.entries(channels)){
  try{
   const c=await client.channels.fetch(id);
   if(!c?.guildId||!c.isTextBased()||!c.messages)continue;
   const guild=String(process.env.RCON_GUILD_ID||process.env.CMD_SEASON_GUILD_ID||'');
   if(guild&&c.guildId!==guild)continue;
   const payload=await panelPayload(track);
   const old=await findPanel(c,client,track);
   const message=old?await old.edit(payload):await c.send(payload);
   console.log('ARK pass panel '+track+' '+(old?'updated':'created')+' '+message.id+' ('+payload.files.length+' banners)');
  }catch(e){console.warn('ARK pass panel',track,e.code||e.name);}
 }
}
async function handle(i){if(!i.isButton()||!i.customId.startsWith('arkpass:'))return false;const [,track,map]=i.customId.split(':');if(!(track==='season'?map==='COMMON':track==='battle'&&Object.hasOwn(maps,map))||i.channelId!==channels[track]){await i.reply({flags:64,content:'Sélection invalide.'});return true;}if(track==='season'){await i.deferReply({flags:64});try{const s=require('./service');const p=await s.pass(i.guildId,i.user.id);if(!p.season){await i.editReply('🏆 Season Pass commun : aucune saison publiée actuellement.');return true;}const tier=Math.max(0,Math.min(100,Number(p.tier)||0));const step=Number(p.season.xp_per_tier)||1500;const progress=tier===100?step:Number(p.xp)%step;const filled=Math.floor(10*progress/step);const rewards=p.rewards.filter(r=>Number(r.tier)<=100);const nearby=rewards.filter(r=>Math.abs(Number(r.tier)-tier)<=2).slice(0,8);const rows=nearby.map(r=>(r.claim_status==='delivered'?'✅':r.claim_status?'📬':r.unlocked?'🎁':'🔒')+' **NIV. '+r.tier+'** — '+r.title);await i.editReply({embeds:[{color:0xD4AF37,title:'🏆 '+p.season.name,description:'**NIVEAU '+tier+' / 100**\n'+ '█'.repeat(filled)+'░'.repeat(10-filled)+'  '+progress+' / '+step+' XP',fields:[{name:'XP totale',value:String(p.xp),inline:true},{name:'Récompenses disponibles',value:String(rewards.filter(r=>r.unlocked&&!r.claim_status).length),inline:true},{name:'🎁 Récompenses proches',value:rows.join('\n').slice(0,1024)||'Catalogue non configuré.'}],footer:{text:'Livraison en jeu : catalogue à valider'}}],components:[{type:1,components:[{type:2,style:5,label:'CMD EXTINCTION ARK',url:'https://cmd-ark-portail-production.up.railway.app/'}]}],allowedMentions:{parse:[]}});return true;}catch(e){console.warn('ARK common pass read',e.code||e.name);await i.editReply('Impossible de lire la progression actuellement.');return true;}}await i.deferReply({flags:64});try{const p=await require('./map-pass').state(i.guildId,i.user.id,map);await i.editReply({embeds:[{color:({ASTRAEOS:0xA855F7,RAGNAROK:0xDC2626,DRAGONTOPIA:0x38BDF8})[map],title:'⚔️ '+maps[map],description:'**Cycle '+p.id+'**',fields:[{name:'Niveau',value:String(p.level)+' / '+p.levels,inline:true},{name:'XP totale',value:String(p.xpTotal),inline:true},{name:'Prochain niveau',value:p.level>=p.levels?'Maximum atteint':String(p.xpTotal%p.xp)+' / '+p.xp+' XP'},{name:'Progression',value:'█'.repeat(Math.max(0,Math.min(10,Math.floor(10*p.level/Math.max(1,p.levels)))))+'░'.repeat(10-Math.max(0,Math.min(10,Math.floor(10*p.level/Math.max(1,p.levels)))))},{name:'Fin du cycle',value:'<t:'+Math.floor(p.end/1000)+':F>'}],footer:{text:'Collecte XP et livraison : raccordement à valider'}}]});}catch(e){console.warn('ARK map pass read',e.code||e.name);await i.editReply('Progression temporairement indisponible.');}return true;}
module.exports={ensure,handle};
