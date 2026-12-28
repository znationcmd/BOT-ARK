'use strict';
const CHANNEL='1587179845069181124';
const URL='https://top-serveurs.net/arksa/vote/ark-extinction-pve-cross-play';
const KEY='ark_vote_rotation:'+CHANNEL;
const PERIOD=2*60*60*1000;
const TITLE='🦖 CMD EXTINCTION ARK — VOTE POUR LE SERVEUR';
let running=false;
function payload(){return {embeds:[{title:TITLE,description:'🔥 Soutiens notre communauté ARK: Survival Ascended !\n\n⭐ Vote pour **CMD EXTINCTION ARK** sur Top-Serveurs. Chaque vote aide le serveur à gagner en visibilité.\n\n🎮 **Astraeos • Ragnarok • Dragontopia**\n💜 Merci à tous pour votre soutien !',color:0x9b40e8}],components:[{type:1,components:[{type:2,style:5,label:'🗳️ Voter sur Top-Serveurs',url:URL}]}],allowedMentions:{parse:[]}};}
function isOurs(m,bot){return m?.author?.id===bot&&m.embeds?.[0]?.title===TITLE;}
async function tick(client,db){if(running||!client?.isReady())return;running=true;try{const ch=await client.channels.fetch(CHANNEL);if(!ch?.messages||!ch.isTextBased())throw Error('vote_channel_unavailable');const state=await db.one('SELECT value FROM ark_system WHERE key=$1',[KEY]);let saved={};try{saved=JSON.parse(state?.value||'{}')}catch{}const recent=await ch.messages.fetch({limit:100});const ours=recent.filter(m=>isOurs(m,client.user.id));let current=ours.get(saved.id)||ours.first();for(const m of ours.values())if(m.id!==current?.id)await m.delete().catch(e=>console.warn('ARK vote duplicate cleanup',e.code||e.message));if(current&&Date.now()-Number(saved.at||current.createdTimestamp)<PERIOD)return;if(current){await current.delete();current=null;}const posted=await ch.send(payload());await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[KEY,JSON.stringify({id:posted.id,at:Date.now()})]);console.log('ARK vote panel posted channel='+CHANNEL+' message='+posted.id+' period=2h');}finally{running=false;}}
function start(client,db){tick(client,db).catch(e=>console.warn('ARK vote initial',e.code||e.message));const timer=setInterval(()=>tick(client,db).catch(e=>console.warn('ARK vote cycle',e.code||e.message)),60*1000);timer.unref?.();return()=>clearInterval(timer);}
module.exports={start,tick};
