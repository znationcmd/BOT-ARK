export const programsLive=String.raw`(()=>{
'use strict';
const byId=id=>document.getElementById(id);
const mk=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
let snapshot=null,busy=false;
const icons=['⚒️','🧊','🦕','🧱','💎','🔷','🔭','🚀','🦖','🧪','🦖','📦','🔷','🦖','🍰','🦅','🎯','📦','💧','🦖','⚒️','🧊','🔷','🦕'];
function qty(rs){return rs.map(r=>r.quantity+' × '+r.name).join(' · ')}
function notice(el,msg){if(byId(el))byId(el).textContent=msg}
async function api(action,body={}){const r=await fetch('/api/coffre/'+action,{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',cache:'no-store',body:JSON.stringify(body)});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Récompenses indisponibles');return d}
function linkBox(id,msg){const root=byId(id);if(!root)return;root.replaceChildren(mk('p',msg));const a=mk('a','Connecter et vérifier mon personnage ARK');a.href='/mon-compte';a.className='button';root.append(a)}
async function claim(body,status){if(busy)return;busy=true;render();try{const data=await api('program-claim',body);snapshot=data.program;if(body.program==='advent'){const gift=byId('advent-gift');if(gift)gift.hidden=false;notice('advent-gift-name',snapshot.advent.find(x=>x.day===body.day)?.title||'Cadeau');}notice(status,'Récompense ajoutée à ton COFFRE EXTINCTION. Récupère-la quand tu es en jeu.');}catch(e){if(status==='advent-status'&&byId('advent-gift'))byId('advent-gift').hidden=false;notice(status,e.message)}finally{busy=false;render()}}
function advent(){
 const d=snapshot;if(!d)return;const root=byId('advent-days');if(!root)return;
 notice('advent-count',d.advent.filter(x=>x.claimed).length+' / 24');
 notice('advent-intro',d.active?'Les cases débloquées restent disponibles jusqu’à la fin décembre. Chaque cadeau reçu et confirmé donne 15 XP uniquement sur la carte de livraison.':'Ouverture du 1er au 31 décembre (heure de Paris).');
 const today=d.advent.find(x=>x.day===d.day);
 notice('today-label',today&&d.active&&!today.claimed?'Case du '+today.day+' décembre disponible':'Voir les 24 cadeaux');
 const btn=byId('today-action');if(btn){btn.textContent=today&&d.active&&!today.claimed?'Ouvrir mon cadeau':'Voir le calendrier';btn.onclick=()=>today&&d.active&&!today.claimed?claim({program:'advent',day:today.day},'advent-status'):byId('avent')?.scrollIntoView()}
 root.replaceChildren();
 for(const x of d.advent){
  const b=mk('button');b.type='button';b.className='advent-day';b.dataset.state=x.claimed?'claimed':x.available?'open':'locked';b.disabled=busy||!x.available&&!x.claimed;
  const title=mk('b',String(x.day)),parcel=mk('span',x.claimed?'✓':icons[x.day-1]);parcel.className='day-parcel';const label=mk('span',x.claimed?'Dans le coffre':x.available?x.title:'Verrouillée');
  b.setAttribute('aria-label',x.day+' décembre · '+x.title);
  b.append(title,parcel,label);
  b.onclick=()=>{if(x.claimed){const gift=byId('advent-gift');if(gift)gift.hidden=false;notice('advent-gift-name',x.title);notice('advent-status','Case déjà enregistrée. Consulte ton coffre.');return}claim({program:'advent',day:x.day},'advent-status')};root.append(b);
 }
}
function pass(){
 const d=snapshot;if(!d)return;notice('cmd-pass-xp','XP par carte');const progress=byId('cmd-pass-progress');if(progress)progress.hidden=true;notice('cmd-pass-next','Chaque carte possède sa propre progression.');
 const root=byId('cmd-pass-rewards');if(!root)return;
 const offsets=new Map([...root.querySelectorAll('.pass-row')].map(e=>[e.id,e.scrollLeft]));root.replaceChildren();
 for(const track of d.tracks){
  const section=mk('section');section.className='pass-row-section';section.append(mk('h3',track.name));
  if(!track.enabled)section.append(mk('p','Carte compatible non configurée — récompenses verrouillées.'));
  else if(track.map){section.append(mk('p',track.xp+' XP · Livraison uniquement sur '+track.map+'.'));const bar=mk('progress');bar.max=track.tiers.at(-1).xp;bar.value=track.xp;bar.style.width='100%';section.append(bar);}
  const row=mk('ol');row.className='pass-track pass-row';row.id='pass-row-'+track.id;row.setAttribute('dir','ltr');row.tabIndex=0;row.setAttribute('aria-label',track.name);
  for(const [i,t] of track.tiers.entries()){
   const c=mk('li');c.className='pass-tier';c.dataset.state=t.claimed?'claimed':t.available?'ready':'locked';
   const label=mk('span','Palier '+(i+1)+' · '+t.xp+' XP');label.className='category';
   const icon=mk('span','🎁');icon.className='pass-icon';const title=mk('h4',t.title),button=mk('button',t.claimed?'Dans le coffre':t.available?'Ajouter au coffre':'Verrouillé');button.className='ghost';button.type='button';button.disabled=busy||t.claimed||!t.available;button.onclick=()=>claim({program:'battle',track:track.id,xp:t.xp},'cmd-pass-status');
   c.append(label,icon,title,button);row.append(c);
  }section.append(row);root.append(section);row.scrollLeft=offsets.get(row.id)||0;
 }
}
function render(){if(!snapshot)return;advent();pass();notice('vault-count',String(snapshot.availableCount))}
function openCoffre(e){e?.preventDefault();e?.stopImmediatePropagation();location.href='/coffre'}
for(const id of ['open-vault','advent-open-vault'])if(byId(id))byId(id).addEventListener('click',openCoffre,true);
const missions=document.querySelector('.pass-missions');
if(missions){missions.replaceChildren();let a=mk('a','Cadeau de l’Avent reçu · 15 XP sur sa carte');a.href='#avent';missions.append(a,mk('span','Vote vérifié · 25 XP'),mk('span','Événement vérifié · 50 XP'))}
const passRoot=byId('cmd-pass-rewards');
if(passRoot){const a=mk('a','🎁 Mon coffre — calendrier, Battle Pass et Season Pass');a.href='/coffre';a.className='button';passRoot.before(a)}
async function refresh(){if(busy)return;try{snapshot=await api('programs');render()}catch(e){notice('cmd-pass-xp','— XP');notice('vault-count','—');linkBox('advent-days',e.message);linkBox('cmd-pass-rewards',e.message);notice('advent-intro','Récompenses réelles après liaison ARK.');notice('cmd-pass-next','Connecte ton personnage pour afficher ta progression.');const b=byId('today-action');if(b){b.textContent='Connecter mon compte';b.onclick=()=>location.href='/mon-compte'}}}
refresh();document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
})();`;
