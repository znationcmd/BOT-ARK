module.exports=()=>`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BOT ARK — Salons automatiques</title><style>:root{color-scheme:dark}body{font:16px system-ui;background:#10121c;color:#f5f5ff;max-width:620px;margin:35px auto;padding:0 20px}h1{color:#bb8cff}label{display:block;margin:15px 0 5px}select,input,button{box-sizing:border-box;width:100%;padding:12px;border-radius:8px;border:1px solid #6b617f;background:#252235;color:white}button{background:#6936a2;margin-top:24px;cursor:pointer}small{color:#bdb9c9}#status{margin-top:16px}</style></head><body><h1>🦖 BOT ARK — Installation automatique</h1><p>Choisis les salons de ton Discord. Chaque communauté garde ses propres réglages.</p><form id="form"><div id="fields"></div><label for="image">🖼️ Image de redémarrage (ID du message Discord contenant l'image)</label><input id="image" placeholder="Laisser vide pour conserver l'image officielle" inputmode="numeric"><small>Le bot doit avoir accès au message contenant l'image.</small><button>Enregistrer</button></form><p id="status" role="status"></p><script>
const fields={welcome:'🟢 Bienvenue',leave:'🔴 Départ',logs:'📋 Logs',killfeed:'⚔️ Killfeed',build:'🏗️ Constructions',alerts:'🚨 Alertes',restart:'🔄 Redémarrages'};
const status=document.getElementById('status'),container=document.getElementById('fields');
async function load(){
 const response=await fetch('/api/event-channels');if(!response.ok)throw Error('Connecte-toi au tableau de bord et sélectionne ton Discord.');
 const data=await response.json(),channels=(Array.isArray(data.channels)?data.channels:[]).filter(c=>c.type===0||c.type===5);
 for(const [key,title] of Object.entries(fields)){
  const label=document.createElement('label');label.htmlFor=key;label.textContent=title;
  const select=document.createElement('select');select.id=key;select.add(new Option('— Désactivé / valeur actuelle —',''));
  for(const channel of channels)select.add(new Option('# '+channel.name,channel.id));
  select.value=data.selected?.[key]||'';container.append(label,select);
 }
 document.getElementById('image').value=data.restartImageMessageId||'';
}
load().catch(e=>status.textContent='❌ '+e.message);
document.getElementById('form').addEventListener('submit',async e=>{
 e.preventDefault();status.textContent='Enregistrement…';
 const body=Object.fromEntries(Object.keys(fields).map(k=>[k,document.getElementById(k).value]));
 body.restartImageMessageId=document.getElementById('image').value.trim();
 try{const response=await fetch('/api/event-channels',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});const result=await response.json();if(!response.ok)throw Error(result.error||'Échec');status.textContent='✅ Réglages enregistrés.'}catch(err){status.textContent='❌ '+err.message}
});
</script></body></html>`;