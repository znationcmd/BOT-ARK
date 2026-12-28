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
const founder=()=>String(process.env.CMD_FOUNDER_DISCORD_IDS||'').split(/[\s,;]+/).find(Boolean);
async function reward(winner,qty,id){const key=process.env.CMD_PORTAL_API_KEY||'',admin=founder();if(key.length<32||!admin)throw Error('coffre_api_or_founder_missing');const res=await fetch('https://cmd-ark-shop-backend-production.up.railway.app/api/portal/coffre/create',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({discordId:admin,title:'🧩 Énigme Extinction #'+id,audience:'one',targetDiscordId:winner,rewards:[{id:'stone',quantity:qty}]}),signal:AbortSignal.timeout(20000),redirect:'error'});const data=await res.json().catch(()=>({}));if(!res.ok||!data.ok)throw Error('coffre_reward_failed_'+(data.error||res.status));return data;}
async function tick(client,db){if(!client?.isReady())return;await db.tx(async()=>{await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[KEY,'{}']);const row=await db.one('SELECT value FROM ark_system WHERE key=$1 FOR UPDATE',[KEY]);let state={};try{state=JSON.parse(row.value)}catch{}if(Date.now()-Number(state.at||0)<PERIOD)return;const channel=await client.channels.fetch(CHANNEL);if(!channel?.send)throw Error('riddle_channel_unavailable');const index=Number.isInteger(state.index)?(state.index+1)%RIDDLES.length:0;const msg=await channel.send({content:'🧩 **ÉNIGME CMD EXTINCTION ARK**\n\n'+RIDDLES[index][0]+'\n\n🏆 **Premier joueur à donner la bonne réponse : une récompense surprise dans son Coffre Extinction !**\n✍️ Réponds directement dans ce salon. Une seule victoire par énigme.\n⏰ Nouvelle énigme dans 2 heures.',allowedMentions:{parse:[]}});await db.query('UPDATE ark_system SET value=$2 WHERE key=$1',[KEY,JSON.stringify({at:Date.now(),index,messageId:msg.id,claimed:false})]);console.log('ARK riddle posted channel='+CHANNEL+' message='+msg.id+' index='+index);});}
async function answer(m,db){if(m.channelId!==CHANNEL||m.author.bot)return;try{await db.tx(async()=>{const row=await db.one('SELECT value FROM ark_system WHERE key=$1 FOR UPDATE',[KEY]);if(!row)return;const state=JSON.parse(row.value);if(state.claimed||!Number.isInteger(state.index)||Date.now()-Number(state.at||0)>PERIOD)return;if(normalize(m.content)!==normalize(RIDDLES[state.index][1]))return;const qty=[25,50,75,100,150][Math.floor(Math.random()*5)];await reward(m.author.id,qty,state.messageId);state.claimed=true;state.winner=m.author.id;state.quantity=qty;await db.query('UPDATE ark_system SET value=$2 WHERE key=$1',[KEY,JSON.stringify(state)]);await m.reply({content:'🎉 Bravo ! Tu as résolu l’énigme ! 🎁 **'+qty+' pierres** viennent d’être ajoutées à ton Coffre Extinction. Ouvre /coffre pour récupérer ton cadeau sur ta carte.',allowedMentions:{parse:[]}});console.log('ARK riddle reward granted user='+m.author.id+' message='+state.messageId);});}catch(e){console.warn('ARK riddle reward',e.code||e.message);await m.reply({content:'⚠️ Bonne réponse, mais la récompense n’a pas pu être confirmée par le coffre. Réessaie plus tard ou contacte un administrateur.',allowedMentions:{parse:[]}}).catch(()=>{});}}
function start(client,db){tick(client,db).catch(e=>console.warn('ARK riddle initial',e.code||e.message));const timer=setInterval(()=>tick(client,db).catch(e=>console.warn('ARK riddle cycle',e.code||e.message)),60000);timer.unref?.();return()=>clearInterval(timer);}
module.exports={start,answer,tick};
