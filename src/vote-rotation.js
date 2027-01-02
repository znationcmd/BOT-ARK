'use strict';
const fs=require('fs');
const path=require('path');
const crypto=require('crypto');
const CHANNEL='1587179845069181124';
const URL='https://top-serveurs.net/arksa/vote/ark-extinction-pve-cross-play';
const KEY='ark_vote_rotation:'+CHANNEL;
const PERIOD=2*60*60*1000;
const VERSION='vote-image-optional-v5';
const FALLBACK_IMAGE='https://media.discordapp.net/attachments/1587179845069181124/1587185804722045200/ark.webp?ex=6b340578&is=6b32b3f8&hm=792bed3905f39a41105ac3000f2b08a485f769ee491a7a3d704fe28edc670c56&format=webp&width=1280&height=853';
const SOURCE_ATTACHMENT='1587185804722045200';
const SOURCE_MESSAGE='1587188333535166674';
const TITLE='🦖 CMD EXTINCTION ARK — VOTE POUR LE SERVEUR';
let running=false;
function payload(imageBuffer){const p={embeds:[{title:TITLE,description:'🔥 Soutiens notre communauté ARK: Survival Ascended !\n\n⭐ Vote pour **CMD EXTINCTION ARK** sur Top-Serveurs. Chaque vote aide le serveur à gagner en visibilité.\n\n🎮 **Astraeos • Ragnarok • Dragontopia**\n💜 Merci à tous pour votre soutien !',color:0x9b40e8}],components:[{type:1,components:[{type:2,style:5,label:'🗳️ Voter sur Top-Serveurs',url:URL}]}],allowedMentions:{parse:[]}};if(imageBuffer){p.embeds[0].image={url:'attachment://ark-vote.webp'};p.files=[{attachment:imageBuffer,name:'ark-vote.webp'}];}return p;}
async function banner(ch,current){
 const dir=process.env.CMD_ASSETS_DIR||'/cmd-assets';
 const file=path.join(dir,'ark-vote.webp');
 try{if(fs.existsSync(file)){const bytes=fs.readFileSync(file);if(bytes.length>=1000&&bytes.length<=8*1024*1024)return bytes;}}catch(e){console.warn('ARK vote archive read',e.code||e.message);}
 const candidates=[];
 if(current)for(const attachment of current.attachments.values())candidates.push(attachment.url);
 const source=await ch.messages.fetch(SOURCE_MESSAGE).catch(()=>null);
 if(source){for(const attachment of source.attachments.values())candidates.push(attachment.url);for(const embed of source.embeds)candidates.push(embed.image?.url,embed.thumbnail?.url);}
 // Recover historical artwork even when the source message has been deleted.
 let before;
 for(let page=0;page<10;page++){
  const batch=await ch.messages.fetch({limit:100,...(before?{before}:{})}).catch(()=>null);
  if(!batch?.size)break;
  for(const message of batch.values())for(const attachment of message.attachments.values()){
   const name=String(attachment.name||'').toLowerCase();
   if(attachment.id===SOURCE_ATTACHMENT||name==='ark.webp'||name==='ark-vote.webp'||(isOurs(message,ch.client.user.id)&&/\\.(png|jpe?g|webp|gif)$/.test(name)))candidates.push(attachment.url);
  }
  before=batch.last()?.id;
  if(batch.size<100)break;
 }
 candidates.push(FALLBACK_IMAGE);
 for(const url of [...new Set(candidates.filter(Boolean))]){
  try{const response=await fetch(url,{signal:AbortSignal.timeout(12000)});if(!response.ok)continue;const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>=1000&&bytes.length<=8*1024*1024){try{fs.mkdirSync(dir,{recursive:true});const tmp=file+'.tmp';fs.writeFileSync(tmp,bytes);fs.renameSync(tmp,file);const verified=fs.readFileSync(file);if(!verified.equals(bytes))throw Error('ARK vote persistent verification failed');console.log('ARK vote image archived and verified',file,'sha256='+crypto.createHash('sha256').update(verified).digest('hex'));}catch(e){console.warn('ARK vote archive write',e.code||e.message);}return bytes;}}catch(e){console.warn('ARK vote image candidate failed',e.message);}
 }
 throw Error('ark_vote_image_unavailable_all_sources');
}
function isOurs(m,bot){return m?.author?.id===bot&&m.embeds?.[0]?.title===TITLE;}
const CMD_TITLE='🦖 CMD EXTINCTION ARK — VOTE SUR CMD TOP SERVEUR';
const CMD_KEY='ark_cmd_vote_rotation:'+CHANNEL;
async function cmdTick(ch,client,db,recent,current){
 const state=await db.one('SELECT value FROM ark_system WHERE key=$1',[CMD_KEY]);let saved={};try{saved=JSON.parse(state?.value||'{}')}catch{}
 const existing=recent.find(m=>m.author?.id===client.user.id&&m.embeds?.[0]?.title===CMD_TITLE);
 if(existing&&Date.now()-Number(saved.at||existing.createdTimestamp)<PERIOD)return;
 const p=payload(await banner(ch,current).catch(e=>{console.warn('ARK vote artwork missing; publishing text panel',e.message);return null;}));p.embeds[0].title=CMD_TITLE;p.embeds[0].description='🚀 **NOUVEAU SITE DE VOTE — EXCLUSIVITÉ CMD**\n\nDécouvrez **CMD TOP SERVEUR**, notre nouvelle plateforme de vote et de classement gaming !\n\n⭐ Soutiens CMD EXTINCTION ARK, vote toutes les 2 heures et partage ton avis.\n\n🎮 **Astraeos • Ragnarok • Dragontopia**\n💜 Merci à tous pour votre soutien !';p.components[0].components[0].label='🗳️ Voter sur CMD TOP SERVEUR';p.components[0].components[0].url='https://cmd-top-serveur-production.up.railway.app/jeu/vote/serveur/4e2a2bad-89a4-4b37-93be-9de6b8b20185';
 const posted=await ch.send(p);await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[CMD_KEY,JSON.stringify({id:posted.id,at:Date.now()})]);if(existing)await existing.delete().catch(()=>{});console.log('CMD TOP SERVEUR vote panel posted channel='+CHANNEL+' message='+posted.id);
}
async function notifyVotes(client,db){
 await db.query('ALTER TABLE shared_top_server_votes ADD COLUMN IF NOT EXISTS cmd_voter_id text, ADD COLUMN IF NOT EXISTS cmd_notified_at timestamptz, ADD COLUMN IF NOT EXISTS cmd_nickname text');
 const rows=await db.all("SELECT id,server_id,cmd_voter_id,cmd_nickname,created_at FROM shared_top_server_votes WHERE server_id IN ($1,$2) AND cmd_voter_id IS NOT NULL AND cmd_notified_at IS NULL ORDER BY created_at LIMIT 50",['4e2a2bad-89a4-4b37-93be-9de6b8b20185','0d72a228-7ad2-4fe9-9bb1-249076c5fcd9']);
 if(!rows.length)return;
 for(const v of rows){
 const webhook=v.server_id==='0d72a228-7ad2-4fe9-9bb1-249076c5fcd9'?process.env.CMD_TOP_DAYZ_VOTE_WEBHOOK_URL:process.env.CMD_TOP_VOTE_WEBHOOK_URL;
 if(!webhook)continue;
 let name='Un joueur';
 if(/^\d{17,20}$/.test(v.cmd_voter_id)){const user=await client.users.fetch(v.cmd_voter_id).catch(()=>null);name=user?.globalName||user?.username||'Un joueur';}
 else if(v.cmd_voter_id.startsWith('sphere:'))name='Membre CMD SPHERE';
 if(v.cmd_nickname)name=v.cmd_nickname;
 const response=await fetch(webhook+'?wait=true',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:name.slice(0,80),content:name.replace(/[@`*_~|<>]/g,'')+' vient de voter pour le serveur !',allowed_mentions:{parse:[]}})});
 if(!response.ok)throw Error('CMD vote webhook HTTP '+response.status);
 await db.query('UPDATE shared_top_server_votes SET cmd_notified_at=NOW() WHERE id=$1',[v.id]);
 console.log('CMD vote notification delivered '+v.id);
 }
}
async function tick(client,db){if(running||!client?.isReady())return;running=true;try{await notifyVotes(client,db).catch(e=>console.warn('CMD vote notification',e.message));const ch=await client.channels.fetch(CHANNEL);if(!ch?.messages||!ch.isTextBased())throw Error('vote_channel_unavailable');const state=await db.one('SELECT value FROM ark_system WHERE key=$1',[KEY]);let saved={};try{saved=JSON.parse(state?.value||'{}')}catch{}const recent=await ch.messages.fetch({limit:100});const ours=recent.filter(m=>isOurs(m,client.user.id));let current=ours.get(saved.id)||ours.first();await cmdTick(ch,client,db,recent,current).catch(e=>console.warn('CMD TOP SERVEUR vote panel',e.message));for(const m of ours.values())if(m.id!==current?.id)await m.delete().catch(e=>console.warn('ARK vote duplicate cleanup',e.code||e.message));if(current&&saved.version!==VERSION){await current.edit(payload(await banner(ch,current).catch(e=>{console.warn('ARK vote artwork missing; keeping text panel',e.message);return null;})));await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[KEY,JSON.stringify({id:current.id,at:Number(saved.at||current.createdTimestamp),version:VERSION})]);console.log('ARK vote panel updated image channel='+CHANNEL+' message='+current.id);return;}
if(current&&Date.now()-Number(saved.at||current.createdTimestamp)<PERIOD)return;const imageBytes=await banner(ch,current).catch(e=>{console.warn('ARK vote artwork missing; publishing text panel',e.message);return null;});const posted=await ch.send(payload(imageBytes));if(current)await current.delete().catch(e=>console.warn('ARK vote old message cleanup',e.code||e.message));await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[KEY,JSON.stringify({id:posted.id,at:Date.now(),version:VERSION})]);console.log('ARK vote panel posted channel='+CHANNEL+' message='+posted.id+' period=2h');}finally{running=false;}}
function start(client,db){tick(client,db).catch(e=>console.warn('ARK vote initial',e.code||e.message));const timer=setInterval(()=>tick(client,db).catch(e=>console.warn('ARK vote cycle',e.code||e.message)),60*1000);timer.unref?.();return()=>clearInterval(timer);}
module.exports={start,tick};
