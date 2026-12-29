'use strict';
const {SlashCommandBuilder,MessageFlags}=require('discord.js');
const {randomInt}=require('node:crypto');
const db=require('./db');
const {CREATURES}=require('./extinction-duel');
const channel='1413832516321677443',key='extinction_giveaway_15d_v1';
const commands=()=>[new SlashCommandBuilder().setName('extinction-giveaway').setDescription('Consulter ou rejoindre la giveaway gratuit tous les 15 jours')];
const day=()=>Math.floor(Date.now()/(15*86400000));
const dinos=['Rex','Argentavis','Omega Rex (Astraeos)','Primal Chaos Rex (Ragnarok)','Runic Wyverne (Dragontopia)'];
const prize=s=>s.round%2===0?'3 cartes EXTINCTION DUEL':dinos[Math.floor(s.round/2)%dinos.length];

const customColors=s=>s.round%2===1&&!/primal|omega/i.test(prize(s));
async function state(){await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT DO NOTHING',[key,JSON.stringify({day:day(),round:0,players:[],results:[]})]);return JSON.parse((await db.one('SELECT value FROM ark_system WHERE key=$1 FOR UPDATE',[key])).value)}
const save=s=>db.query('UPDATE ark_system SET value=$2 WHERE key=$1',[key,JSON.stringify(s)]);
const sharp=require('sharp');
const artCache=new Map();
async function actualArt(s){
 const cards=s.round%2===0;
 if(cards){const row=await db.one('SELECT value FROM ark_system WHERE key=$1',['extinction_duel_v1:official-logo-png']);if(row){let raw=row.value;try{raw=JSON.parse(raw)}catch{};return sharp(Buffer.from(raw,'base64')).resize(900,900,{fit:'contain',background:'#08111a'}).png().toBuffer()}}
 const name=prize(s);
 if(!['Rex','Argentavis'].includes(name))return null;
 const api='https://ark.wiki.gg/api.php?action=query&titles='+encodeURIComponent(name)+'&prop=pageimages&piprop=original&format=json';
 const r=await fetch(api,{signal:AbortSignal.timeout(6000),headers:{'User-Agent':'CMD Extinction ARK giveaway/1.0'}});if(!r.ok)return null;
 const data=await r.json();const url=Object.values(data.query?.pages||{})[0]?.original?.source;
 if(!url||!/^https:\/\/[^/]*wiki\.gg\//.test(url))return null;
 const photo=await fetch(url,{signal:AbortSignal.timeout(6000)});if(!photo.ok)return null;
 const bytes=Buffer.from(await photo.arrayBuffer());if(bytes.length>10000000)return null;
 return sharp(bytes).resize(900,900,{fit:'contain',background:'#08111a'}).png().toBuffer();
}
async function banner(s){
 const lot=prize(s),cards=s.round%2===0;
 if(artCache.has(lot))return artCache.get(lot);try{const photo=await actualArt(s);if(photo){artCache.set(lot,photo);return photo}}catch(e){console.warn('Giveaway artwork unavailable',e.message)}
 const color=cards?'#e7c56a':'#39dfcf';
 const esc=t=>String(t).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;');
 const svg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="360"><defs><linearGradient id="bg"><stop stop-color="#08111a"/><stop offset="1" stop-color="#243b40"/></linearGradient></defs><rect width="1080" height="360" fill="url(#bg)"/><rect x="12" y="12" width="1056" height="336" rx="20" fill="none" stroke="'+color+'" stroke-width="4"/><path d="M30 80V30H90 M990 30H1050V80 M30 280V330H90 M990 330H1050V280" stroke="#f1dfab" stroke-width="7" fill="none"/><g font-family="DejaVu Sans,sans-serif" text-anchor="middle"><text x="690" y="77" font-size="24" fill="'+color+'" letter-spacing="3">CMD EXTINCTION ARK</text><text x="690" y="143" font-size="48" font-weight="bold" fill="#ffffff">GIVEAWAY</text><path d="M380 169H1000" stroke="'+color+'"/><text x="690" y="224" font-size="28" font-weight="bold" fill="'+color+'">'+esc(lot)+'</text><text x="690" y="285" font-size="23" fill="#dbe8eb">CONCOURS GRATUIT • 3 HEURES</text></g></svg>');
 const row=await db.one('SELECT value FROM ark_system WHERE key=$1',['extinction_duel_v1:official-logo-png']);
 let layers=[];
 if(row){try{let raw=row.value;try{raw=JSON.parse(raw)}catch{};const logo=await sharp(Buffer.from(raw,'base64')).resize(300,300,{fit:'contain',background:'#00000000'}).png().toBuffer();layers=[{input:logo,left:35,top:30}]}catch(e){console.warn('Giveaway logo',e.message)}}
 const png=await sharp(svg).composite(layers).png().toBuffer();artCache.set(lot,png);return png;
}
async function visual(s){const p=view(s);p.files=[{attachment:await banner(s),name:'giveaway.png'}];p.attachments=[];p.embeds=[];return p;}
function view(s){const end=Math.floor(s.endsAt/1000);return {content:null,flags:32768,components:[{type:17,accent_color:0xe9ad24,components:[{type:12,items:[{media:{url:'attachment://giveaway.png'}}]},{type:10,content:'# 🎁 '+prize(s)+(customColors(s)?'\nCouleurs au choix':'')},{type:10,content:'**1 gagnant** · fin <t:'+end+':R>\n\n'+s.players.length+' participants'},{type:1,components:[{type:2,style:3,custom_id:'extgiveaway:join:'+s.day,label:'Participer',emoji:{name:'🎉'}}]}]}],allowedMentions:{parse:[]}}}
async function tick(client){if(!client?.isReady())return;await db.tx(async()=>{const s=await state();if(!Number.isInteger(s.round))s.round=0;if(!s.threeHourMigration){if(s.round===0)s.endsAt=Date.now()+3*3600000;s.newYearSchedule=true;s.threeHourMigration=true;await save(s)}if(!s.newYearSchedule){if(s.round===0)s.endsAt=Date.parse('2026-12-31T23:00:00Z');s.newYearSchedule=true;await save(s)}if(!s.endsAt){s.endsAt=Date.now()+3*3600000;await save(s)}if(s.nextAt&&Date.now()<s.nextAt)return;if(Date.now()<s.endsAt&&s.message){const c=await client.channels.fetch(channel);const m=await c.messages.fetch(s.message).catch(()=>null);if(m){await m.edit(await visual(s));return}s.message=null;}const c=await client.channels.fetch(channel);if(!c?.isTextBased())return;if(Date.now()>=s.endsAt){const winner=s.players.length?s.players[randomInt(s.players.length)]:null;await db.query('SELECT pg_advisory_xact_lock(82736419)');if(winner&&s.round%2===0){const k='extinction_duel_v1:user:'+winner;const r=await db.one('SELECT value FROM ark_system WHERE key=$1',[k]);const p=r?JSON.parse(r.value):{cards:[0,2,5],lastBooster:0,wins:0,losses:0};p.cards.push(...Array.from({length:3},()=>randomInt(CREATURES.length)));await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[k,JSON.stringify(p)])}if(winner&&s.round%2===1){const admin=await client.channels.fetch('1587138755762856077');await admin.send({content:'🎁 Giveaway : <@'+winner+'> gagne **'+prize(s)+'**. '+(customColors(s)?'Demander au gagnant ses couleurs avant livraison. ':'Conserver les couleurs du mod. ')+'Livraison manuelle sur la carte compatible. Référence : '+s.day,allowedMentions:{parse:[]}})}
await c.send({content:winner?'🏆 <@'+winner+'> remporte **'+prize(s)+'** ! '+(s.round%2===0?'Cartes ajoutées à sa collection.':'Un administrateur organisera la livraison en jeu.'):'🎟️ Aucun participant au dernier tirage.',allowedMentions:{users:winner?[winner]:[]}});s.results=[...s.results,{day:s.day,winner}].slice(-30);if(s.message){try{const m=await c.messages.fetch(s.message);await m.edit({components:[{type:17,accent_color:0x777777,components:[{type:10,content:'## Concours terminé\n'+prize(s)+'\n'+(winner?'Gagnant : <@'+winner+'>':'Aucun participant')}]}]})}catch{}}s.nextAt=s.round===0?Date.parse('2026-12-31T23:00:00Z'):s.endsAt-3*3600000+15*86400000;s.day=day();s.endsAt=s.nextAt+3*3600000;s.round++;s.players=[];s.message=null;await save(s);if(Date.now()<s.nextAt)return}if(!s.message){const m=await c.send(await visual(s));s.message=m.id}await save(s)})}
async function handle(i){const cmd=i.isChatInputCommand()&&i.commandName==='extinction-giveaway',join=i.isButton()&&i.customId.startsWith('extgiveaway:join');const list=i.isButton()&&i.customId==='extgiveaway:players';if(!cmd&&!join&&!list)return false;if(i.channelId!==channel){await i.reply({content:'Utilise <#'+channel+'>.',flags:MessageFlags.Ephemeral});return true}await i.deferReply({flags:MessageFlags.Ephemeral});await db.tx(async()=>{const s=await state();if(!Number.isInteger(s.round))s.round=0;if(!s.threeHourMigration){if(s.round===0)s.endsAt=Date.now()+3*3600000;s.newYearSchedule=true;s.threeHourMigration=true;await save(s)}if(!s.newYearSchedule){if(s.round===0)s.endsAt=Date.parse('2026-12-31T23:00:00Z');s.newYearSchedule=true;await save(s)}if(!s.endsAt){s.endsAt=Date.now()+3*3600000;await save(s)}if(s.nextAt&&Date.now()<s.nextAt){await i.editReply('Prochain concours : <t:'+Math.floor(s.nextAt/1000)+':F>');return;}if(Date.now()>=s.endsAt){await i.editReply('Tirage en cours, réessaie dans une minute.');return}if(join&&i.customId!== 'extgiveaway:join:'+s.day&&i.customId!=='extgiveaway:join'){await i.editReply('Ce ticket est expiré.');return}if(list){await i.editReply({content:'👥 Participants ('+s.players.length+')\n'+(s.players.slice(0,50).map(id=>'<@'+id+'>').join('\n')||'Aucun participant')+(s.players.length>50?'\n…':'') ,allowedMentions:{parse:[]}});return}if(join&&!s.players.includes(i.user.id)){s.players.push(i.user.id);await save(s)}await i.editReply({content:join?'🎟️ Ton ticket est enregistré pour ce tirage.':'Participants : '+s.players.length+'\nUtilise le bouton du panneau public.'});if(s.message){try{const m=await i.channel.messages.fetch(s.message);await m.edit(await visual(s))}catch{}}});return true}
module.exports={commands,handle,tick};
