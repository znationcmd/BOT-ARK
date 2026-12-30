export const programsLive=String.raw`(()=>{
'use strict';
const byId=id=>document.getElementById(id);
const mk=(tag,text)=>{const e=document.createElement(tag);if(text!==undefined)e.textContent=text;return e};
let snapshot=null,busy=false,livePass=null,passBusy=false;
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
async function passApi(body){const r=await fetch('/api/pass-live',body?{method:'POST',headers:{'Content-Type':'application/json'},credentials:'same-origin',body:JSON.stringify(body),cache:'no-store'}:{credentials:'same-origin',cache:'no-store'});const d=await r.json();if(!r.ok||!d.ok)throw Error(d.error||'Pass indisponibles');return d;}
async function passClaim(track,tier){if(passBusy)return;passBusy=true;pass();try{const d=await passApi({track:track.id,cycle:track.cycle,tier:tier.tier,id:tier.id});notice('cmd-pass-status',d.status==='coffre_pending'?'Récompense réservée, synchronisation vers le coffre en cours.':'Récompense ajoutée au Coffre Extinction.');livePass=await passApi();}catch(e){notice('cmd-pass-status',e.message)}finally{passBusy=false;pass()}}
function pass(){
 const d=livePass;if(!d)return;notice('cmd-pass-xp','Pass actifs · BOT ARK');const progress=byId('cmd-pass-progress');if(progress)progress.hidden=true;notice('cmd-pass-next','100 niveaux par pass · récompenses du coffre Extinction');
 const root=byId('cmd-pass-rewards');if(!root)return;
 const offsets=new Map([...root.querySelectorAll('.pass-row')].map(e=>[e.id,e.scrollLeft]));root.replaceChildren();
 const themes={ASTRAEOS:['astraeos','#a855f7'],RAGNAROK:['ragnarok','#dc2626'],DRAGONTOPIA:['dragontopia','#22d3ee'],COMMON:['season','#d4af37']};
 if(!d.authenticated){const login=mk('a','Connecter mon Discord pour récupérer mes récompenses');login.href='/mon-compte';login.className='button';root.append(login)}
 for(const track of d.tracks){
  const section=mk('section');section.className='pass-row-section';const theme=themes[track.id];if(theme){const img=mk('img');img.src='/pass-assets/'+theme[0]+'.webp';img.alt=track.name;img.loading='lazy';img.style.cssText='display:block;width:100%;height:auto;border-radius:12px;border:1px solid '+theme[1];section.append(img);}
  section.append(mk('h3',track.name));
  const until=track.endsAt?new Date(track.endsAt).toLocaleDateString('fr-FR'):'—';
  section.append(mk('p',(track.active?'ACTIF':'NON ACTIF')+' · '+track.levels+' niveaux · '+(track.id==='COMMON'?'90':'30')+' jours · Fin : '+until+(track.map?' · Livraison sur '+track.map:' · Coffre commun')));
  if(track.level!=null){section.append(mk('p','Niveau '+track.level+' / '+track.levels+' · '+track.xp+' XP'));const bar=mk('progress');bar.max=track.levels;bar.value=track.level;bar.style.width='100%';section.append(bar);}
  if(!track.tiers.length)section.append(mk('p','Aucune récompense publiée actuellement.'));
  const row=mk('ol');row.className='pass-track pass-row';row.id='pass-row-'+track.id;row.setAttribute('dir','ltr');row.tabIndex=0;row.setAttribute('aria-label',track.name);
  for(const t of track.tiers){
   const c=mk('li');c.className='pass-tier';c.dataset.state=t.claimed?'claimed':t.available?'ready':'locked';
   const label=mk('span','Niveau '+String(t.tier).padStart(2,'0')+' · '+t.xp+' XP');label.className='category';
   const title=mk('h4',t.title),button=mk('button',t.claimed?'Réservé au coffre':t.available?'Ajouter au coffre':d.authenticated?'Verrouillé':'Connexion requise');button.className='ghost';button.type='button';button.disabled=passBusy||t.claimed||!t.available;button.onclick=()=>passClaim(track,t);
   c.append(label,title,button);row.append(c);
  }section.append(row);root.append(section);row.scrollLeft=offsets.get(row.id)||0;
 }
}
function render(){if(snapshot){advent();notice('vault-count',String(snapshot.availableCount))}pass()}
function openCoffre(e){e?.preventDefault();e?.stopImmediatePropagation();location.href='/coffre'}
for(const id of ['open-vault','advent-open-vault'])if(byId(id))byId(id).addEventListener('click',openCoffre,true);
const missions=document.querySelector('.pass-missions');
if(missions){missions.replaceChildren();let a=mk('a','Cadeau de l’Avent reçu · 15 XP sur sa carte');a.href='#avent';missions.append(a,mk('span','Vote vérifié · 25 XP'),mk('span','Événement vérifié · 50 XP'))}
const passRoot=byId('cmd-pass-rewards');
if(passRoot){const a=mk('a','🎁 Mon coffre — calendrier, Battle Pass et Season Pass');a.href='/coffre';a.className='button';passRoot.before(a)}
async function refresh(){if(busy||passBusy)return;try{livePass=await passApi();pass()}catch(e){notice('cmd-pass-xp','Pass indisponibles');linkBox('cmd-pass-rewards',e.message);notice('cmd-pass-next','Connecteur BOT ARK temporairement indisponible.')}
 try{snapshot=await api('programs');render()}catch(e){notice('vault-count','—');linkBox('advent-days',e.message);notice('advent-intro','Récompenses réelles après liaison ARK.');const b=byId('today-action');if(b){b.textContent='Connecter mon compte';b.onclick=()=>location.href='/mon-compte'}}}
refresh();document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh()});
})();`;
