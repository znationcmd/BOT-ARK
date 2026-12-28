'use strict';
const CHANNEL='1480599167771349218',KEY='ark_riddle_2h:'+CHANNEL,PERIOD=7200000;
const RIDDLES=[
 [
  "🏛️ ÉNIGME DES ANCIENS DIEUX",
  "📜 MESSAGE DÉCOUVERT DANS UN TEMPLE",
  "Je ne suis ni homme, ni dieu.\\nJe peux être ouvert, mais je n’ai aucune porte.\\nJe peux être fermé, mais je n’ai aucun verrou.\\nJe garde ce que les hommes cherchent,\\nmais je ne révèle mon secret qu’à celui qui me comprend.",
  "livre"
 ],
 [
  "⚔️ LE SERMENT DU GARDIEN",
  "📜 INSCRIPTION SUR UNE LAME ANTIQUE",
  "Je peux être donné sans être tenu dans une main.\\nJe peux être brisé sans bruit.\\nLes rois me prononcent, les traîtres m’oublient.\\nQui suis-je ?",
  "promesse"
 ],
 [
  "🌑 LE SANCTUAIRE DU SILENCE",
  "📜 PAROLES GRAVÉES DANS LA PIERRE",
  "Je règne lorsque les voix s’éteignent.\\nIl suffit de prononcer mon nom pour me faire disparaître.\\nQui suis-je ?",
  "silence"
 ],
 [
  "🔥 LA FLAMME DU TITAN",
  "📜 AVERTISSEMENT DU GRAND AUTEL",
  "Je dévore le bois sans avoir de dents.\\nJe grandis lorsque l’on me nourrit,\\nmais l’eau peut me faire mourir.\\nQui suis-je ?",
  "feu"
 ],
 [
  "🗝️ LA CHAMBRE DU SAVOIR",
  "📜 FRAGMENT D’UN PARCHEMIN PERDU",
  "J’ai des feuilles sans être un arbre.\\nJe raconte mille vies sans jamais parler.\\nOuvre-moi pour découvrir mon monde.\\nQui suis-je ?",
  "livre"
 ],
 [
  "⏳ L’ÉPREUVE DU TEMPS",
  "📜 PROPHÉTIE DES ANCIENS",
  "On peut me perdre, jamais me rattraper.\\nJe passe pour tous, même pour les dieux.\\nQui suis-je ?",
  "temps"
 ],
 [
  "🌊 LA VOIX DES PROFONDEURS",
  "📜 MESSAGE D’UN TEMPLE ENGLOUTI",
  "Je cours sans jambes.\\nJe murmure sans bouche.\\nJe creuse la roche sans épée.\\nQui suis-je ?",
  "riviere"
 ],
 [
  "👁️ L’ORACLE OUBLIÉ",
  "📜 DERNIÈRE QUESTION DE L’ORACLE",
  "Je suis toujours devant toi.\\nTu peux me préparer, mais jamais me voir à l’avance.\\nQui suis-je ?",
  "avenir"
 ],
 [
  "🪞 LE MIROIR DES ROIS",
  "📜 DEVINETTE DE LA SALLE DU TRÔNE",
  "Je te montre ton visage sans te connaître.\\nJe reproduis tes gestes sans jamais bouger.\\nQui suis-je ?",
  "miroir"
 ],
 [
  "🌘 LE SOUFFLE DE LA NUIT",
  "📜 INSCRIPTION DANS LA CRYPTE",
  "Je te suis à la lumière,\\nmais je disparais dans le noir.\\nJe change de taille sans jamais grandir.\\nQui suis-je ?",
  "ombre"
 ],
 [
  "💎 LE TRÉSOR DE L’EMPEREUR",
  "📜 ÉNIGME SUR UN COFFRE SCELLÉ",
  "Plus on m’enlève de matière, plus je deviens grand.\\nMême les guerriers peuvent tomber dans moi.\\nQui suis-je ?",
  "trou"
 ],
 [
  "🔔 LE CRI DE LA MONTAGNE",
  "📜 MESSAGE D’UN ERMITE",
  "Je n’ai ni bouche ni langue.\\nPourtant, je répète ce que tu cries.\\nQui suis-je ?",
  "echo"
 ]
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
 {id:'cake',quantity:10}
];
const founder=()=>String(process.env.CMD_FOUNDER_DISCORD_IDS||'').split(/[\s,;]+/).find(Boolean);
async function reward(winner,prize,id){const key=process.env.CMD_PORTAL_API_KEY||'',admin=founder();if(key.length<32||!admin)throw Error('coffre_api_or_founder_missing');const res=await fetch('https://cmd-ark-shop-backend-production.up.railway.app/api/portal/coffre/create',{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({discordId:admin,title:'🧩 Énigme Extinction #'+id,audience:'one',targetDiscordId:winner,rewards:[prize]}),signal:AbortSignal.timeout(20000),redirect:'error'});const data=await res.json().catch(()=>({}));if(!res.ok||!data.ok)throw Error('coffre_reward_failed_'+(data.error||res.status));return data;}
async function tick(client,db){if(!client?.isReady())return;await db.tx(async()=>{await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[KEY,'{}']);const row=await db.one('SELECT value FROM ark_system WHERE key=$1 FOR UPDATE',[KEY]);let state={};try{state=JSON.parse(row.value)}catch{}if(Date.now()-Number(state.at||0)<PERIOD&&!state.claimed)return;const channel=await client.channels.fetch(CHANNEL);if(!channel?.send)throw Error('riddle_channel_unavailable');const index=Number.isInteger(state.index)?(state.index+1)%RIDDLES.length:0;const puzzle=RIDDLES[index];const lines=puzzle[2].split('\\n').map(line=>'> '+line).join('\\n');const msg=await channel.send({content:'**'+puzzle[0]+'**\\n━━━━━━━━━━━━━━━━━━━━\\n\\n**'+puzzle[1]+'**\\n\\n'+lines+'\\n\\n**Qui suis-je ?**\\n\\n━━━━━━━━━━━━━━━━━━━━\\n🏆 **Premier à résoudre : récompense surprise dans le Coffre Extinction !**\\n⏰ 2 heures maximum, nouvelle énigme dès qu’une bonne réponse est validée.',allowedMentions:{parse:[]}});const previous=state.messageId;await db.query('UPDATE ark_system SET value=$2 WHERE key=$1',[KEY,JSON.stringify({at:Date.now(),index,messageId:msg.id,claimed:false})]);if(previous&&previous!==msg.id){const old=await channel.messages.fetch(previous).catch(()=>null);if(old?.author.id===client.user.id)await old.delete().catch(e=>console.warn('ARK riddle cleanup',e.code||e.message));}console.log('ARK riddle posted channel='+CHANNEL+' message='+msg.id+' index='+index);});}
async function answer(m,db){if(m.channelId!==CHANNEL||m.author.bot)return;let won=false;try{await db.tx(async()=>{const row=await db.one('SELECT value FROM ark_system WHERE key=$1 FOR UPDATE',[KEY]);if(!row)return;const state=JSON.parse(row.value);if(state.claimed||!Number.isInteger(state.index)||Date.now()-Number(state.at||0)>PERIOD)return;if(m.createdTimestamp<Number(state.at||0)||!accepted(m.content,RIDDLES[state.index][3]))return;const prize=PRIZES[Math.floor(Math.random()*PRIZES.length)];await reward(m.author.id,prize,state.messageId);state.claimed=true;state.winner=m.author.id;state.prize=prize;await db.query('UPDATE ark_system SET value=$2 WHERE key=$1',[KEY,JSON.stringify(state)]);won=true;console.log('ARK riddle reward granted user='+m.author.id+' message='+state.messageId);});if(won){await m.reply({content:'🎉 Bravo ! Tu as résolu l’énigme ! 🎁 Ta récompense surprise a été ajoutée à ton Coffre Extinction. Ouvre /coffre pour la récupérer sur ta carte.\n🧩 Une nouvelle énigme arrive immédiatement !',allowedMentions:{parse:[]}}).catch(()=>{});await tick(m.client,db);}}catch(e){console.warn('ARK riddle reward',e.code||e.message);await m.reply({content:'⚠️ La récompense n’a pas pu être confirmée par le coffre. Contacte un administrateur si nécessaire.',allowedMentions:{parse:[]}}).catch(()=>{});}}
function start(client,db){tick(client,db).catch(e=>console.warn('ARK riddle initial',e.code||e.message));const timer=setInterval(()=>tick(client,db).catch(e=>console.warn('ARK riddle cycle',e.code||e.message)),60000);timer.unref?.();return()=>clearInterval(timer);}
module.exports={start,answer,tick};
