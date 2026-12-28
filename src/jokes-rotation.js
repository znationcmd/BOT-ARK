'use strict';
const CHANNEL='1425358267739275308';
const KEY='ark_jokes_2h:'+CHANNEL;
const PERIOD=2*60*60*1000;
const JOKES=[
"Pourquoi les plongeurs plongent-ils toujours en arrière ? Parce que sinon ils tombent dans le bateau ! 🤿",
"Que dit un escargot quand il croise une limace ? Oh, un nudiste ! 🐌",
"Pourquoi les poissons détestent-ils jouer au tennis ? Parce qu'ils ont peur du filet ! 🐟",
"Que fait une fraise sur un cheval ? Tagada tagada ! 🍓",
"Pourquoi les squelettes ne se battent-ils jamais ? Parce qu'ils n'ont pas le cran ! 💀",
"Qu'est-ce qu'un crocodile qui surveille une pharmacie ? Un Lacoste de garde ! 🐊",
"Pourquoi les canards sont-ils toujours à l'heure ? Parce qu'ils sont dans l'étang ! 🦆",
"Quel est le comble pour un électricien ? De ne pas être au courant ! ⚡",
"Pourquoi les fantômes sont-ils de mauvais menteurs ? Parce qu'on voit à travers eux ! 👻",
"Qu'est-ce qui est jaune et qui attend ? Jonathan ! 😂",
"Pourquoi les dinosaures ne peuvent-ils pas applaudir ? Parce qu'ils sont éteints ! 🦖",
"Que dit un citron qui braque une banque ? Plus un zeste ! 🍋",
"Pourquoi les arbres détestent-ils les contrôles ? Parce qu'ils ont peur des mauvaises notes ! 🌳",
"Comment appelle-t-on un chat tombé dans un pot de peinture le jour de Noël ? Un chat-peint de Noël ! 🐱",
"Quel est le sport préféré des insectes ? Le criquet ! 🦗",
"Pourquoi les ordinateurs ont-ils froid ? Parce qu'ils laissent Windows ouvert ! 💻",
"Que dit une imprimante dans l'eau ? J'ai papier ! 🖨️",
"Pourquoi le calendrier est-il stressé ? Parce que ses jours sont comptés ! 📅",
"Pourquoi les vaches ferment-elles les yeux pendant la traite ? Pour faire du lait concentré ! 🐄",
"Quel est le comble pour un jardinier ? Raconter des salades ! 🥬",
"Pourquoi les moutons aiment-ils les vacances ? Pour partir à la bêêêlle mer ! 🐑",
"Pourquoi les vampires n'aiment-ils pas les mathématiques ? Parce qu'ils détestent les pieux ! 🧛",
"Quel est le fruit préféré des militaires ? La grenade ! 🍎",
"Pourquoi le T-Rex n'arrive-t-il jamais à faire son lit ? Parce qu'il a les bras trop courts ! 🦖",
"Que dit un zéro à un huit ? Jolie ceinture ! 0️⃣",
"Pourquoi les poules n'ont-elles pas de seins ? Parce que les coqs n'ont pas de mains ! 🐔",
"Comment appelle-t-on un boomerang qui ne revient pas ? Un bâton ! 🪃",
"Pourquoi les mathématiciens évitent-ils la forêt ? Parce qu'il y a trop de racines ! 🌲",
"Quel est le comble pour un boulanger ? Avoir du pain sur la planche ! 🥖",
"Pourquoi les pirates ne prennent-ils jamais de douche avant de marcher sur la planche ? Parce qu'ils vont se laver à la mer ! 🏴‍☠️"
];
let running=false;
async function tick(client,db){if(running||!client?.isReady())return;running=true;try{const row=await db.one('SELECT value FROM ark_system WHERE key=$1',[KEY]);let state={};try{state=JSON.parse(row?.value||'{}')}catch{}const last=Number(state.at||0);if(Date.now()-last<PERIOD)return;const channel=await client.channels.fetch(CHANNEL);if(!channel?.isTextBased()||!channel.send)throw Error('jokes_channel_unavailable');let index=Number.isInteger(state.index)?(state.index+1)%JOKES.length:Math.floor(Math.random()*JOKES.length);const message=await channel.send({content:'😂 **LA BLAGUE DU BOT ARK**\n\n'+JOKES[index]+'\n\n🦖 *Rendez-vous dans 2 heures pour la prochaine !*',allowedMentions:{parse:[]}});await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[KEY,JSON.stringify({at:Date.now(),index,messageId:message.id})]);console.log('ARK joke posted channel='+CHANNEL+' message='+message.id+' index='+index);}finally{running=false;}}
function start(client,db){tick(client,db).catch(e=>console.warn('ARK joke initial',e.code||e.message));const timer=setInterval(()=>tick(client,db).catch(e=>console.warn('ARK joke cycle',e.code||e.message)),60*1000);timer.unref?.();return()=>clearInterval(timer);}
module.exports={start,tick};
