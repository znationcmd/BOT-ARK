'use strict';
const {randomUUID}=require('node:crypto'),{fail}=require('./errors');
const MAPS={ASTRAEOS:'Astraeos',RAGNAROK:'Ragnarok',DRAGONTOPIA:'Dragontopia',SVARTALFHEIM:'Svartalfheim'};
const MODES=['pve','pvp','pvpve','rp-medieval','rp-realms'];
const MODULES={identity:'Identité',jobs:'Métiers',economy:'Banque & salaires',realms:'Royaumes & diplomatie',territories:'Territoires',creatures:'Registre des dinosaures',contracts:'Contrats & quêtes',justice:'Justice RP',commerce:'Commerce RP',events:'Événements',neuria:'NEURIA · animation RP'};
const JOBS={Survivant:0,Forgeron:120,Éleveur:120,Fermier:100,Marchand:120,Chasseur:130,Bâtisseur:140,Guerrier:150,Garde:150,Explorateur:120};
const KINDS={realm:'realms',membership:'realms',alliance:'realms',war:'realms',territory:'territories',creature:'creatures',contract:'contracts',case:'justice',offer:'commerce',event:'events'};
const LABELS={realm:'Royaume / tribu RP',membership:'Adhésion',alliance:'Alliance',war:'Déclaration de guerre RP',territory:'Territoire',creature:'Créature',contract:'Contrat / quête',case:'Plainte',offer:'Offre commerciale',event:'Événement'};
const defaults=()=>({enabled:false,mode:'pve',currency:'crédits RP',startingBalance:0,taxRate:0,laws:'',modules:Object.fromEntries(Object.keys(MODULES).map(k=>[k,true])),jobs:{...JOBS}});
const fresh=()=>({characters:{},records:[],ledger:[],journal:[],treasury:0});
function key(value){const str=String(value||'').trim().toUpperCase();if(!/^[A-Z0-9][A-Z0-9_-]{0,47}$/.test(str))fail('Identifiant de carte invalide',400);return str;}
function txt(value,max,required=false){const str=String(value??'').trim();if(str.length>max||required&&!str)fail('Texte invalide ou trop long',400);return str;}
function money(value,{zero=false}={}){const n=Number(value);if(!Number.isSafeInteger(n)||n<(zero?0:1)||n>1000000000)fail('Montant RP invalide',400);return n;}
function userid(value){const s=String(value||'');if(!/^\d{15,22}$/.test(s))fail('Identifiant Discord invalide',400);return s;}
function settings(input={},prior=defaults()){
 if(typeof input.enabled!=='boolean'||!MODES.includes(input.mode))fail('Configuration RP invalide',400);
 const config={enabled:input.enabled,mode:input.mode,currency:txt(input.currency??prior.currency,24,true),startingBalance:money(input.startingBalance??prior.startingBalance,{zero:true}),taxRate:money(input.taxRate??prior.taxRate??0,{zero:true}),laws:txt(input.laws??prior.laws??'',3000),modules:{...prior.modules},jobs:{...prior.jobs}};
 if(config.taxRate>50)fail('Taxe RP limitée à 50 %',400);
 if(input.modules!==undefined){if(!input.modules||typeof input.modules!=='object'||Array.isArray(input.modules))fail('Modules invalides',400);for(const k of Object.keys(MODULES))if(typeof input.modules[k]==='boolean')config.modules[k]=input.modules[k];}
 if(input.jobs!==undefined){if(!input.jobs||typeof input.jobs!=='object'||Array.isArray(input.jobs)||Object.keys(input.jobs).length>40)fail('Métiers invalides',400);config.jobs=Object.create(null);for(const [name,wage] of Object.entries(input.jobs)){const n=txt(name,48,true);if(['__proto__','constructor','prototype'].includes(n))fail('Métier invalide',400);config.jobs[n]=money(wage,{zero:true});}if(!Object.hasOwn(config.jobs,'Survivant'))config.jobs.Survivant=0;}
 return config;
}
function moduleOn(config,mod){if(!config.enabled)fail('Le RP est désactivé sur cette carte',409);if(!config.modules[mod])fail('Ce module RP est désactivé sur cette carte',409);}
function requireStaff(staff){if(!staff)fail('Action réservée au staff RP',403);}
function journal(state,actor,action,details,now){state.journal.push({id:randomUUID(),actor,action,details,at:now});}
function ledger(state,user,delta,reason,reference,now){const p=state.characters[user];if(!p)fail('Personnage RP introuvable',404);const balance=p.balance+delta;if(!Number.isSafeInteger(balance)||balance<0||balance>1000000000)fail('Solde RP insuffisant ou limite atteinte',409);p.balance=balance;state.ledger.push({id:randomUUID(),user,amount:delta,reason,reference,at:now});}
function record(state,id){const r=state.records.find(x=>x.id===String(id));if(!r)fail('Dossier RP introuvable',404);return r;}
function profile(state,actor){const p=state.characters[actor];if(!p)fail('Crée d’abord ton identité RP sur cette carte',409);return p;}
function activeRealm(state,id){const r=record(state,id);if(r.kind!=='realm'||r.status!=='active')fail('Royaume non validé',409);return r;}
function apply(state,config,actor,staff,input,now=new Date().toISOString()){
 const action=String(input.action||'');if(!config.enabled)fail('Le RP est désactivé sur cette carte',409);
 const actorId=actor==='owner'&&staff?'owner':userid(actor);
 let result;
 if(action==='identity'){
  moduleOn(config,'identity');userid(actorId);const name=txt(input.name,60,true),origin=txt(input.origin,100),bio=txt(input.bio,500);
  if(Object.entries(state.characters).some(([id,p])=>id!==actorId&&p.name.toLowerCase()===name.toLowerCase()))fail('Ce nom RP est déjà utilisé sur cette carte',409);
  const old=state.characters[actorId];
  if(!old&&Object.keys(state.characters).length>=2000)fail('Capacité RP de cette carte atteinte',409);
  const p={...(old||{balance:0,job:'Survivant',realm:null,realmRank:null,reputation:0,salaryDay:null,createdAt:now}),name,origin,bio,updatedAt:now};
  state.characters[actorId]=p;
  if(!old&&config.modules.economy&&config.startingBalance)ledger(state,actorId,config.startingBalance,'capital initial',null,now);
  result={profile:p};
 }else if(action==='job'){
  moduleOn(config,'jobs');const p=profile(state,actorId),job=txt(input.job,48,true);
  if(!Object.hasOwn(config.jobs,job))fail('Métier non configuré sur cette carte',400);p.job=job;result={profile:p};
 }else if(action==='salary'){
  moduleOn(config,'jobs');moduleOn(config,'economy');const p=profile(state,actorId),day=now.slice(0,10),wage=config.jobs[p.job]||0;
  if(!wage)fail('Ce métier ne reçoit pas de salaire',409);if(p.salaryDay===day)fail('Salaire déjà versé aujourd’hui',409);
  ledger(state,actorId,wage,'salaire '+p.job,day,now);p.salaryDay=day;result={amount:wage,balance:p.balance};
 }else if(action==='pay'||action==='grant'){
  moduleOn(config,'economy');const to=userid(input.to),amount=money(input.amount);
  if(!state.characters[to])fail('Personnage destinataire introuvable sur cette carte',404);if(action==='grant')requireStaff(staff);else{profile(state,actorId);if(to===actorId)fail('Choisis un autre personnage',400);ledger(state,actorId,-amount,'paiement',to,now);}
  ledger(state,to,amount,action==='grant'?'crédit du staff':'paiement reçu',actorId,now);result={balance:state.characters[action==='pay'?actorId:to].balance,amount};
 }else if(action==='create'){
  const kind=String(input.kind||'');if(!Object.hasOwn(KINDS,kind))fail('Type de dossier invalide',400);moduleOn(config,KINDS[kind]);
  if(state.records.length>=5000)fail('Capacité des dossiers RP atteinte',409);
  if(['contract','event'].includes(kind))requireStaff(staff);else profile(state,actorId);
  let title=txt(input.title,120,true),details=txt(input.details,1500,true),amount=0,target=null,at=null;
  if(['contract','offer'].includes(kind)){moduleOn(config,'economy');amount=money(input.amount,{zero:kind==='contract'});}
  if(kind==='realm'&&state.records.some(x=>x.kind==='realm'&&['pending','active'].includes(x.status)&&x.title.toLowerCase()===title.toLowerCase()))fail('Ce nom de royaume est déjà réservé',409);
  if(['membership','alliance','war'].includes(kind)){target=activeRealm(state,input.target).id;const p=profile(state,actorId);
   if(kind==='membership'&&p.realm)fail('Tu appartiens déjà à un royaume RP',409);
   if(kind!=='membership'){const own=activeRealm(state,p.realm);if(own.owner!==actorId||own.id===target)fail('Seul le chef de royaume peut ouvrir ce dossier diplomatique',403);}
  }
  if(kind==='event'){at=String(input.at||'');if(!/^\d{4}-\d{2}-\d{2}T/.test(at)||!Number.isFinite(Date.parse(at))||Date.parse(at)<Date.parse(now))fail('Date de l’événement invalide',400);at=new Date(at).toISOString();}
  const r={id:randomUUID(),kind,title,details,amount,target,at,owner:actorId,assignee:null,status:['contract','event','offer'].includes(kind)?'active':'pending',createdAt:now,updatedAt:now};
  state.records.push(r);result={record:r};
 }else if(action==='accept'){
  const r=record(state,input.id);moduleOn(config,'contracts');profile(state,actorId);
  if(r.kind!=='contract'||r.status!=='active')fail('Contrat indisponible',409);r.assignee=actorId;r.status='assigned';r.updatedAt=now;result={record:r};
 }else if(action==='proof'){
  const r=record(state,input.id);moduleOn(config,'contracts');
  if(r.kind!=='contract'||r.status!=='assigned'||r.assignee!==actorId)fail('Contrat non attribué à ce joueur',403);
  r.proof=txt(input.proof,1500,true);r.status='submitted';r.updatedAt=now;result={record:r};
 }else if(action==='buy'){
  const r=record(state,input.id);moduleOn(config,'commerce');moduleOn(config,'economy');profile(state,actorId);profile(state,r.owner);
  if(r.kind!=='offer'||r.status!=='active'||r.owner===actorId)fail('Offre indisponible',409);
  ledger(state,actorId,-r.amount,'achat RP (remise en jeu manuelle)',r.id,now);const tax=Math.floor(r.amount*(config.taxRate||0)/100);ledger(state,r.owner,r.amount-tax,'vente RP (remise en jeu manuelle)',r.id,now);state.treasury=(state.treasury||0)+tax;r.tax=tax;
  r.assignee=actorId;r.status='complete';r.updatedAt=now;result={record:r};
 }else if(action==='review'){
  requireStaff(staff);const r=record(state,input.id);moduleOn(config,KINDS[r.kind]);const approve=input.approve===true;
  if(typeof input.approve!=='boolean'||!['pending','submitted'].includes(r.status))fail('Dossier déjà traité ou indisponible',409);
  r.reviewNote=txt(input.note,800);r.reviewedBy=actorId;
  if(r.kind==='contract'&&r.status==='submitted'){if(approve){moduleOn(config,'economy');if(r.amount)ledger(state,r.assignee,r.amount,'contrat validé',r.id,now);r.status='complete';}else{r.status='assigned';r.proof=null;}}
  else if(approve){
   if(r.kind==='membership'){const p=profile(state,r.owner);if(p.realm)fail('Le personnage appartient déjà à un royaume',409);p.realm=activeRealm(state,r.target).id;p.realmRank='Citoyen';r.status='complete';}
   else if(r.kind==='realm'){const p=profile(state,r.owner);if(p.realm)fail('Le personnage appartient déjà à un royaume',409);p.realm=r.id;p.realmRank='Chef';r.status='active';}
   else if(r.kind==='case'){r.status='complete';}
   else r.status='active';
  } else r.status='refused';
  r.updatedAt=now;result={record:r};
 }else if(action==='leave_realm'){
  moduleOn(config,'realms');const p=profile(state,actorId);if(!p.realm)fail('Tu ne fais partie d’aucun royaume',409);const r=activeRealm(state,p.realm);if(r.owner===actorId)fail('Le chef doit demander une dissolution au staff',409);p.realm=null;p.realmRank=null;result={profile:p};
 }else if(action==='appoint'){
  moduleOn(config,'realms');const target=userid(input.to),p=profile(state,target),rank=txt(input.rank,24,true);
  if(!['Citoyen','Conseiller','Garde','Intendant','Diplomate'].includes(rank)||!p.realm)fail('Rang ou royaume invalide',400);
  const realm=activeRealm(state,p.realm);if(realm.owner===target||!staff&&realm.owner!==actorId)fail('Seul le chef de ce royaume ou le staff peut attribuer ce rang',403);
  p.realmRank=rank;result={profile:p};
 }else if(action==='reputation'){
  requireStaff(staff);moduleOn(config,'identity');const target=userid(input.to),p=profile(state,target),delta=Number(input.delta);
  if(!Number.isInteger(delta)||!delta||Math.abs(delta)>100)fail('Variation de réputation RP invalide',400);
  const note=txt(input.note,400,true);p.reputation=Math.max(-1000,Math.min(1000,(p.reputation||0)+delta));journal(state,actorId,'réputation RP',{target,delta,note},now);result={profile:p};
 }else if(action==='fine'){
  requireStaff(staff);moduleOn(config,'justice');moduleOn(config,'economy');const r=record(state,input.id);
  if(r.kind!=='case'||r.status!=='complete'||r.fine)fail('Dossier RP non validé ou amende déjà enregistrée',409);
  const target=userid(input.to),amount=money(input.amount);profile(state,target);
  ledger(state,target,-amount,'amende RP',r.id,now);r.fine={target,amount,actor:actorId,at:now};result={record:r};
 }else if(action==='cancel'){
  const r=record(state,input.id);moduleOn(config,KINDS[r.kind]);if(!staff&&r.owner!==actorId)fail('Dossier non autorisé',403);
  if(!['active','pending'].includes(r.status)||r.kind==='realm'&&r.status==='active')fail('Dossier non annulable',409);
  r.status='cancelled';r.updatedAt=now;result={record:r};
 }else fail('Action RP inconnue',400);
 journal(state,actorId,action,{record:result.record?.id||null},now);
 // Preserve every completed transaction and case; do not silently truncate records.
 if(Buffer.byteLength(JSON.stringify(state),'utf8')>8*1024*1024)fail('Capacité de stockage RP atteinte ; contacte le staff',409);
 return result;
}
function visible(state,config,actor,staff){
 if(!config.enabled)return {actor,treasury:null,profile:null,records:[],directory:[],ledger:[],journal:[]};
 const records=state.records.filter(r=>config.modules[KINDS[r.kind]]&&(staff||r.owner===actor||r.assignee===actor||!['case','membership'].includes(r.kind)&&['active','complete','assigned','submitted'].includes(r.status))).map(r=>{
  if(staff||r.owner===actor||r.assignee===actor)return {...r};
  const {proof,reviewNote,reviewedBy,fine,...publicRecord}=r;return publicRecord;
 });
 return {actor,treasury:staff?(state.treasury||0):null,profile:state.characters[actor]||null,records:records.slice().reverse().slice(0,1000),directory:Object.entries(state.characters).map(([id,p])=>({id,name:p.name,job:p.job,realm:p.realm,realmRank:p.realmRank||null,reputation:p.reputation||0})),ledger:config.modules.economy?state.ledger.filter(x=>x.user===actor).slice(-100).reverse():[],journal:staff?state.journal.slice(-100).reverse():[]};
}
const SCHEMA=`CREATE TABLE IF NOT EXISTS ark_rp_worlds(
 guild_id TEXT NOT NULL REFERENCES ark_guilds(id), map_key TEXT NOT NULL, label TEXT NOT NULL,
 settings JSONB NOT NULL, state JSONB NOT NULL, updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
 PRIMARY KEY(guild_id,map_key));`;
function create(db){
 async function init(){await db.tx(async()=>{await db.query('SELECT pg_advisory_xact_lock(221100,20270102)');await db.query(SCHEMA);});}
 async function list(g,staff=false){
  const rows=await db.all('SELECT map_key,label,settings FROM ark_rp_worlds WHERE guild_id=$1 ORDER BY label',[g]);
  const worlds=rows.map(r=>({key:r.map_key,label:r.label,config:r.settings,configured:true}));
  if(staff)for(const [k,label] of Object.entries(MAPS))if(!worlds.some(w=>w.key===k))worlds.push({key:k,label,config:defaults(),configured:false});
  return {staff,worlds:staff?worlds:worlds.filter(w=>w.config.enabled),modules:MODULES,modes:MODES,kinds:LABELS};
 }
 async function configure(g,map,label,input,actor,staff){requireStaff(staff);const k=key(map);return db.tx(async()=>{
   await db.query('INSERT INTO ark_rp_worlds(guild_id,map_key,label,settings,state) VALUES($1,$2,$3,$4::jsonb,$5::jsonb) ON CONFLICT DO NOTHING',[g,k,txt(label||MAPS[k]||k,80,true),JSON.stringify(defaults()),JSON.stringify(fresh())]);
   const row=await db.one('SELECT * FROM ark_rp_worlds WHERE guild_id=$1 AND map_key=$2 FOR UPDATE',[g,k]);
   const config=settings(input,row.settings),name=txt(label||row.label,80,true);
   journal(row.state,actor,'configuration',{mode:config.mode,enabled:config.enabled},new Date().toISOString());
   await db.query('UPDATE ark_rp_worlds SET label=$3,settings=$4::jsonb,state=$5::jsonb,updated_at=NOW() WHERE guild_id=$1 AND map_key=$2',[g,k,name,JSON.stringify(config),JSON.stringify(row.state)]);
   return {key:k,label:name,config,configured:true};
  });
 }
 async function get(g,map,actor,staff=false){
  const k=key(map),row=await db.one('SELECT * FROM ark_rp_worlds WHERE guild_id=$1 AND map_key=$2',[g,k]);
  if(!row){if(staff&&MAPS[k])return {key:k,label:MAPS[k],config:defaults(),configured:false,...visible(fresh(),defaults(),actor,staff)};fail('Carte RP non configurée',404);}
  return {key:k,label:row.label,config:row.settings,configured:true,...visible(row.state,row.settings,actor,staff)};
 }
 async function act(g,map,actor,staff,input){const k=key(map);return db.tx(async()=>{
   const r=await db.one('SELECT * FROM ark_rp_worlds WHERE guild_id=$1 AND map_key=$2 FOR UPDATE',[g,k]);if(!r)fail('Carte RP non configurée',404);
   const result=apply(r.state,r.settings,actor,staff,input);
   await db.query('UPDATE ark_rp_worlds SET state=$3::jsonb,updated_at=NOW() WHERE guild_id=$1 AND map_key=$2',[g,k,JSON.stringify(r.state)]);
   return result;
  });
 }
 return {init,list,configure,get,act};
}
module.exports={create,defaults,fresh,apply,visible,settings,key,MAPS,MODES,MODULES,LABELS,KINDS,SCHEMA};
