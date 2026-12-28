'use strict';
const CHANNEL='1480599167771349218',KEY='ark_riddle_2h:'+CHANNEL,PERIOD=7200000;
const RIDDLES=[
['Plus je sèche, plus je deviens mouillée. Qui suis-je ?','serviette'],
['Je possède des dents mais je ne mords jamais. Qui suis-je ?','peigne'],
['Je suis plein de trous, pourtant je retiens l’eau. Qui suis-je ?','eponge'],
['Je monte et je descends sans jamais bouger. Qui suis-je ?','escalier'],
['On me casse avant de m’utiliser. Qui suis-je ?','oeuf'],
['Je grandis quand on me retire quelque chose. Qui suis-je ?','trou'],
['Je n’ai pas de bouche, mais je réponds quand on m’appelle. Qui suis-je ?','echo'],
['Je suis toujours devant toi mais tu ne peux jamais me voir. Qui suis-je ?','avenir'],
['Je peux remplir une pièce sans prendre de place. Qui suis-je ?','lumiere'],
['Plus on en prend, plus on en laisse derrière soi. Que sont-ils ?','pas'],
['Je voyage autour du monde en restant dans un coin. Qui suis-je ?','timbre'],
['Je peux être brisé sans jamais être touché. Qui suis-je ?','promesse'],
['Je suis à toi, mais les autres m’utilisent plus que toi. Qui suis-je ?','prenom'],
['J’ai un cou mais pas de tête. Qui suis-je ?','bouteille'],
['Je cours sans jambes et je murmure sans bouche. Qui suis-je ?','riviere'],
['Quel mois compte 28 jours ?','tous'],
['Je suis noir quand tu m’achètes, rouge quand tu m’utilises et gris quand tu me jettes. Qui suis-je ?','charbon'],
['Je commence la nuit et termine le matin. Qui suis-je ?','n'],
['Je n’ai qu’un œil et pourtant je ne vois rien. Qui suis-je ?','aiguille'],
['Je disparais dès que tu prononces mon nom. Qui suis-je ?','silence']
];
const normalize=s=>String(s||'').normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]/g,'').replace(/^(un|une|le|la|les|des|du|de|l)/,'');
const accepted=(input,expected)=>{const a=normalize(input),b=normalize(expected);if(a===b)return true;if(b==='serviette')return /^(?:une?|la|le|ma|ta|sa)?(?:serviette)(?:de(?:toilette|bain))?$/.test(a);return false;};
const PRIZES=[
 {id:'metal',quantity:500},{id:'crystal',quantity:300},{id:'paste',quantity:250},
 {id:'polymer',quantity:200},{id:'element',quantity:30},{id:'wood',quantity:1500},
 {id:'hide',quantity:800},{id:'fiber',quantity:1200},{id:'narcotic',quantity:100},
 {id:'tranq',quantity:100},{id:'heal',quantity:15},{id:'kibble',quantity:15},
 {id:'scsCryo',quantity:5},{id:'argent',quantity:1},{id:'rex',quantity:1},
 {id:'crossbow',quantity:1},{id:'rifle',quantity:1},{id:'foundation',quantity:20},
 {id:'cake',quantity:10},{id:'coins',quantity:500}
];
const founder=()=>String(process.env.CMD_FOUNDER_DISCORD_IDS||'').split(/[\s,;]+/).find(Boolean);
async function reward(winner,prize,id){const key=process.env.CMD_PORTAL_API_KEY||'',admin=founder();if(key.length<32||!admin)throw Error('coffre_api_or_founder_missing');const res=await fetch('https://cmd-ark-shop-backend-production.up.railway.app/api/portal/coffre/create',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({discordId:admin,title:'🧩 Énigme Extinction #'+id,audience:'one',targetDiscordId:winner,rewards:[prize]}),signal:AbortSignal.timeout(20000),redirect:'error'});const data=await res.json().catch(()=>({}));if(!res.ok||!data.ok)throw Error('coffre_reward_failed_'+(data.error||res.status));return data;}
async function tick(client,db){if(!client?.isReady())return;await db.tx(async()=>{await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[KEY,'{}']);const row=await db.one('SELECT value FROM ark_system WHERE key=$1 FOR UPDATE',[KEY]);let state={};try{state=JSON.parse(row.value)}catch{}if(Date.now()-Number(state.at||0)<PERIOD&&!state.claimed)return;const channel=await client.channels.fetch(CHANNEL);if(!channel?.send)throw Error('riddle_channel_unavailable');const index=Number.isInteger(state.index)?(state.index+1)%RIDDLES.length:0;const msg=await channel.send({content:'🧩 **ÉNIGME CMD EXTINCTION ARK**\n\n'+RIDDLES[index][0]+'\n\n🏆 **Premier joueur à donner la bonne réponse : une récompense surprise dans son Coffre Extinction !**\n✍️ Réponds directement dans ce salon.\n⏰ Cette énigme est valable 2 heures, ou jusqu’à la première bonne réponse.',allowedMentions:{parse:[]}});const previous=state.messageId;await db.query('UPDATE ark_system SET value=$2 WHERE key=$1',[KEY,JSON.stringify({at:Date.now(),index,messageId:msg.id,claimed:false})]);if(previous&&previous!==msg.id){const old=await channel.messages.fetch(previous).catch(()=>null);if(old?.author.id===client.user.id)await old.delete().catch(e=>console.warn('ARK riddle cleanup',e.code||e.message));}console.log('ARK riddle posted channel='+CHANNEL+' message='+msg.id+' index='+index);});}
async function answer(m,db){if(m.channelId!==CHANNEL||m.author.bot)return;let won=false;try{await db.tx(async()=>{const row=await db.one('SELECT value FROM ark_system WHERE key=$1 FOR UPDATE',[KEY]);if(!row)return;const state=JSON.parse(row.value);if(state.claimed||!Number.isInteger(state.index)||Date.now()-Number(state.at||0)>PERIOD)return;if(m.createdTimestamp<Number(state.at||0)||!accepted(m.content,RIDDLES[state.index][1]))return;const prize=PRIZES[Math.floor(Math.random()*PRIZES.length)];await reward(m.author.id,prize,state.messageId);state.claimed=true;state.winner=m.author.id;state.prize=prize;await db.query('UPDATE ark_system SET value=$2 WHERE key=$1',[KEY,JSON.stringify(state)]);won=true;console.log('ARK riddle reward granted user='+m.author.id+' message='+state.messageId);});if(won){await m.reply({content:'🎉 Bravo ! Tu as résolu l’énigme ! 🎁 Ta récompense surprise a été ajoutée à ton Coffre Extinction. Ouvre /coffre pour la récupérer sur ta carte.\n🧩 Une nouvelle énigme arrive immédiatement !',allowedMentions:{parse:[]}}).catch(()=>{});await tick(m.client,db);}}catch(e){console.warn('ARK riddle reward',e.code||e.message);await m.reply({content:'⚠️ La récompense n’a pas pu être confirmée par le coffre. Contacte un administrateur si nécessaire.',allowedMentions:{parse:[]}}).catch(()=>{});}}
function start(client,db){tick(client,db).catch(e=>console.warn('ARK riddle initial',e.code||e.message));const timer=setInterval(()=>tick(client,db).catch(e=>console.warn('ARK riddle cycle',e.code||e.message)),60000);timer.unref?.();return()=>clearInterval(timer);}
module.exports={start,answer,tick};
