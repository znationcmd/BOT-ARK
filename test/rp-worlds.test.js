'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const {create,defaults,fresh,apply,visible}=require('../src/rp-worlds');
const a='100000000000000001',b='100000000000000002',c='100000000000000003',admin='100000000000000009';
const guildA='200000000000000001',guildB='200000000000000002';
const time='2027-01-02T10:00:00.000Z';
const cfg=()=>({...defaults(),enabled:true,mode:'rp-medieval',startingBalance:500,taxRate:10});
const run=(s,k,u,action,data={},staff=false,now=time)=>apply(s,k,u,staff,{action,...data},now);
function createPlayer(s,k,u,name){return run(s,k,u,'identity',{name,origin:'RP',bio:'Survivant'})}
function rec(s,k,u,kind,data={},staff=false){return run(s,k,u,'create',{kind,title:kind,details:'Description et preuve RP',...data},staff).record;}
test('disabled by default; disabling a submodule rejects writes, not just hiding controls',()=>{
 const s=fresh(),k=defaults();assert.throws(()=>createPlayer(s,k,a,'Ragnar'),/désactivé/);k.enabled=true;k.modules.jobs=false;createPlayer(s,k,a,'Ragnar');assert.throws(()=>run(s,k,a,'job',{job:'Forgeron'}),/module RP est désactivé/);assert.equal(s.characters[a].job,'Survivant');
});
test('independent fictional profile, salary once per UTC day, and bank transfer',()=>{
 const s=fresh(),k=cfg();createPlayer(s,k,a,'Ragnar');createPlayer(s,k,b,'Freya');
 run(s,k,a,'job',{job:'Forgeron'});assert.equal(run(s,k,a,'salary').balance,620);
 assert.throws(()=>run(s,k,a,'salary'),/déjà versé/);run(s,k,a,'pay',{to:b,amount:50});assert.equal(s.characters[a].balance,570);assert.equal(s.characters[b].balance,550);
 assert.throws(()=>run(s,k,a,'pay',{to:c,amount:1}),/introuvable/);assert.throws(()=>run(s,k,a,'grant',{to:b,amount:50}),/réservée/);
 assert.equal(visible(s,k,b,false).ledger.every(e=>e.user===b),true);
});
test('realm requires staff validation, membership is map-local and government permissions are enforced',()=>{
 const s=fresh(),k=cfg();createPlayer(s,k,a,'Ragnar');createPlayer(s,k,b,'Freya');createPlayer(s,k,c,'Ulf');
 const realm=rec(s,k,a,'realm',{title:'Le Royaume du Nord'});assert.equal(realm.status,'pending');
 assert.throws(()=>run(s,k,a,'review',{id:realm.id,approve:true}),/réservée/);
 run(s,k,admin,'review',{id:realm.id,approve:true},true);assert.equal(s.characters[a].realmRank,'Chef');
 const membership=rec(s,k,b,'membership',{target:realm.id});run(s,k,admin,'review',{id:membership.id,approve:true},true);assert.equal(s.characters[b].realm,realm.id);
 assert.throws(()=>run(s,k,c,'appoint',{to:b,rank:'Garde'}),/chef/);
 run(s,k,a,'appoint',{to:b,rank:'Garde'});assert.equal(s.characters[b].realmRank,'Garde');
});
test('contract proof is private; only staff can award once after validation',()=>{
 const s=fresh(),k=cfg();createPlayer(s,k,a,'Ragnar');createPlayer(s,k,b,'Freya');
 assert.throws(()=>rec(s,k,a,'contract',{amount:200}),/réservée/);
 const task=rec(s,k,admin,'contract',{amount:200},true);run(s,k,a,'accept',{id:task.id});
 assert.throws(()=>run(s,k,b,'accept',{id:task.id}),/indisponible/);
 run(s,k,a,'proof',{id:task.id,proof:'preuve privée'});assert.equal(visible(s,k,b,false).records.find(r=>r.id===task.id).proof,undefined);
 assert.throws(()=>run(s,k,a,'review',{id:task.id,approve:true}),/réservée/);
 run(s,k,admin,'review',{id:task.id,approve:true},true);assert.equal(s.characters[a].balance,700);
 assert.throws(()=>run(s,k,admin,'review',{id:task.id,approve:true},true),/déjà traité/);
 assert.equal(s.characters[a].balance,700);
});
test('commerce charges real RP credits and optional tax without selling twice',()=>{
 const s=fresh(),k=cfg();createPlayer(s,k,a,'Ragnar');createPlayer(s,k,b,'Freya');
 const offer=rec(s,k,a,'offer',{amount:100});run(s,k,b,'buy',{id:offer.id});assert.equal(s.characters[b].balance,400);assert.equal(s.characters[a].balance,590);assert.equal(s.treasury,10);
 assert.throws(()=>run(s,k,b,'buy',{id:offer.id}),/indisponible/);
});
test('private RP justice, staff fine once, registry validation, and event publishing',()=>{
 const s=fresh(),k=cfg();createPlayer(s,k,a,'Ragnar');createPlayer(s,k,b,'Freya');
 const complaint=rec(s,k,a,'case');assert.equal(visible(s,k,b,false).records.length,0);assert.equal(visible(s,k,admin,true).records.length,1);
 run(s,k,admin,'review',{id:complaint.id,approve:true,note:'Décision RP'},true);run(s,k,admin,'fine',{id:complaint.id,to:b,amount:30},true);assert.equal(s.characters[b].balance,470);
 assert.throws(()=>run(s,k,admin,'fine',{id:complaint.id,to:b,amount:30},true),/déjà enregistrée/);
 for(const kind of ['territory','creature']){const r=rec(s,k,a,kind);run(s,k,admin,'review',{id:r.id,approve:true},true);assert.equal(r.status,'active');}
 assert.throws(()=>rec(s,k,a,'event',{at:'2027-01-03T10:00:00Z'}),/réservée/);const e=rec(s,k,admin,'event',{at:'2027-01-03T10:00:00Z'},true);assert.equal(e.status,'active');
});
function memoryDb(){
 const rows=new Map(),id=(g,k)=>g+':'+k,clone=x=>x===undefined?undefined:structuredClone(x);
 let chain=Promise.resolve();
 return {rows,tx(fn){const run=chain.then(async()=>{const backup=clone(rows);try{return await fn()}catch(e){rows.clear();for(const [k,v]of backup)rows.set(k,v);throw e}});chain=run.catch(()=>{});return run;},
 async query(q,v=[]){if(q.startsWith('CREATE')||q.startsWith('SELECT pg_'))return {rows:[]};let [g,k,label,settings,state]=v;if(q.startsWith('INSERT')){if(!rows.has(id(g,k)))rows.set(id(g,k),{guild_id:g,map_key:k,label,settings:JSON.parse(settings),state:JSON.parse(state)});}
 else if(q.includes('SET label=')){Object.assign(rows.get(id(g,k)),{label,settings:JSON.parse(settings),state:JSON.parse(state)});}
 else if(q.includes('SET state='))rows.get(id(g,k)).state=JSON.parse(label);else throw Error(q);return{rows:[]}},
 async one(q,[g,k]){return clone(rows.get(id(g,k)));},async all(q,[g]){return clone([...rows.values()].filter(r=>r.guild_id===g));}};
}
test('persistence adapter isolates guild and map, serializes writes, and retains data after disable/re-enable',async()=>{
 const rp=create(memoryDb());await rp.init();
 await assert.rejects(rp.configure(guildA,'ASTRAEOS','Astraeos',cfg(),a,false),/réservée/);
 await rp.configure(guildA,'ASTRAEOS','Astraeos',cfg(),admin,true);await rp.configure(guildA,'RAGNAROK','Ragnarok',cfg(),admin,true);await rp.configure(guildB,'ASTRAEOS','Other',cfg(),admin,true);
 await rp.act(guildA,'ASTRAEOS',a,false,{action:'identity',name:'Ragnar'});await rp.act(guildA,'ASTRAEOS',b,false,{action:'identity',name:'Freya'});
 await Promise.all([rp.act(guildA,'ASTRAEOS',a,false,{action:'pay',to:b,amount:100}),rp.act(guildA,'ASTRAEOS',a,false,{action:'pay',to:b,amount:50})]);
 assert.equal((await rp.get(guildA,'ASTRAEOS',a)).profile.balance,350);
 assert.equal((await rp.get(guildA,'RAGNAROK',a)).profile,null);assert.equal((await rp.get(guildB,'ASTRAEOS',a)).profile,null);
 await rp.configure(guildA,'ASTRAEOS','Astraeos',{...cfg(),enabled:false},admin,true);await assert.rejects(rp.act(guildA,'ASTRAEOS',a,false,{action:'salary'}),/désactivé/);assert.equal((await rp.list(guildA,false)).worlds.length,1);
 await rp.configure(guildA,'ASTRAEOS','Astraeos',cfg(),admin,true);assert.equal((await rp.get(guildA,'ASTRAEOS',a)).profile.balance,350);
});
test('dashboard renders disabled and enabled RP worlds with the same isolation settings and action links',async()=>{
 const fs=require('node:fs'),vm=require('node:vm');
 const js=fs.readFileSync(require('node:path').join(__dirname,'../public/app.js'),'utf8');
 const block=js.slice(js.indexOf('let rpMap='),js.indexOf('async function lotteryView()'));
 const settings=cfg(),map={key:'ASTRAEOS',label:'Astraeos',config:settings};
 const domain=require('../src/rp-worlds'),s=fresh();createPlayer(s,settings,a,'Ragnar');
 let disabled=false;
 const context={demo:false,selectedGuild:guildA,me:{user:a},num:n=>String(n),date:d=>String(d),esc:x=>String(x??'').replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/"/g,'&quot;'),head:()=>'<h1>RP</h1>',api:async url=>{
  if(url==='/api/rp/worlds')return{staff:true,worlds:[{...map,config:{...settings,enabled:!disabled}}],modules:domain.MODULES,kinds:domain.LABELS};
  if(url==='/api/economy')return{balance:1000};
  return {...map,config:{...settings,enabled:!disabled},...domain.visible(s,{...settings,enabled:!disabled},a,true)};
 }};
 vm.createContext(context);vm.runInContext(block,context);
 let html=await vm.runInContext('rpView()',context);assert.match(html,/EXTINCTION RP/);assert.match(html,/Astraeos/);assert.match(html,/rp-world-identity/);assert.match(html,/rp-world-salary/);assert.match(html,/Contrats &amp; quêtes/);
 disabled=true;html=await vm.runInContext('rpView()',context);assert.match(html,/RP DÉSACTIVÉ/);assert.doesNotMatch(html,/rp-world-salary/);assert.match(html,/Portefeuille général/);
});
test('new Discord RP command preserves legacy profile and configurer without duplicate global registration',()=>{
 const fs=require('node:fs'),path=require('node:path');
 const bot=fs.readFileSync(path.join(__dirname,'../src/bot.js'),'utf8'),discord=fs.readFileSync(path.join(__dirname,'../src/rp-discord.js'),'utf8');
 assert.match(bot,/discordTools\.commands\(\)\.filter\(c=>c\.toJSON\(\)\.name!=='rp'\)/);
 for(const name of ['profil','configurer','fiche','mondes','identite','payer','registre'])assert.ok(discord.includes("sub('"+name+"'"));
 assert.match(discord,/\['profil','configurer'\]\.includes\(i\.options\.getSubcommand\(false\)\)/);
});
