'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
const vm=require('node:vm');
const source=fs.readFileSync(path.join(__dirname,'../src/birthday-panel.js'),'utf8');
const modules=fs.readFileSync(path.join(__dirname,'../src/modules.js'),'utf8');
function load(){
 const m={exports:{}};
 vm.runInNewContext(source,{module:m,require:id=>id==='discord.js'?{}:require(id),console:{log(){},warn(){},error(){}},Date,Intl,setInterval,clearInterval});
 return m.exports;
}
const a='111111111111111111',b='222222222222222222',c='333333333333333333',d='444444444444444444';
function fixture(panel,simple,full,failUser){
 const ledger=new Map(),sent=[];
 const db={
  async query(sql,args=[]){
   if(sql.startsWith('INSERT INTO ark_system')){
    if(ledger.has(args[0]))return {rows:[]}; ledger.set(args[0],args[1]);return {rows:[{key:args[0]}]};
   }
   if(sql.startsWith('UPDATE ark_system'))ledger.set(args[0],args[1]);
   if(sql.startsWith('UPDATE ark_birthdays')){const row=full.find(x=>x.user_id===args[1]);if(row)row.last_announced_year=args[2]}
   return {rows:[]};
  },
  async all(sql){return sql.includes('ark_module_records')?simple:sql.includes('ark_birthday_preferences')?[]:full},
  async tx(fn){const snapshot=new Map(ledger);try{return await fn()}catch(e){ledger.clear();for(const [k,v] of snapshot)ledger.set(k,v);throw e}}
 };
 let failed=false;
 const ch={guildId:panel.GUILD,async send(payload){
  const user=payload.allowedMentions.users[0];
  if(user===failUser&&!failed){failed=true;throw Error('Discord unavailable')}
  sent.push(payload);return {id:String(sent.length)};
 }};
 const client={isReady:()=>true,channels:{fetch:async id=>{assert.equal(id,panel.CHANNEL);return ch}}};
 return {db,client,sent,ledger};
}
test('Paris calendar catches 30 and 31 December and crosses New Year correctly',()=>{
 const p=load();
 const dates=p.dueDates(new Date('2026-12-31T21:00:00Z'));
 assert.equal(dates[0].day,30);assert.equal(dates[1].day,31);
 const rollover=p.dueDates(new Date('2026-12-31T23:15:00Z'));
 assert.equal(rollover[0].year,2026);assert.equal(rollover[0].day,31);
 assert.equal(rollover[1].year,2027);assert.equal(rollover[1].day,1);
 assert.equal(p.validDayMonth(31,2),false);assert.equal(p.validDayMonth(29,2),true);
});
test('Both commands are merged; newest date wins; annual history is preserved',()=>{
 const p=load();
 const list=p.collectRegistrations([
  {user_id:a,data:{day:30,month:12,lastYear:2025},created_at:'2025-01-01'},
  {user_id:a,data:{day:31,month:12},created_at:'2026-12-01'}
 ],[{user_id:a,birth_date:'30/12/2000',age_at_registration:25,registered_at:'2025-12-01',last_announced_year:2024}]);
 assert.equal(list.length,1);assert.equal(list[0].day,31);
 assert.equal(list[0].years.has(2025),true);assert.equal(list[0].years.has(2024),true);
});
test('Yesterday and today recover automatically, not twice; age and DOB remain private',async()=>{
 const p=load();
 const f=fixture(p,[
  {user_id:a,data:{day:30,month:12},created_at:'2026-01-01'},
  {user_id:b,data:{day:31,month:12},created_at:'2026-01-01'},
  {user_id:d,data:{day:31,month:12,lastYear:2026},created_at:'2026-01-01'}
 ],[{user_id:b,birth_date:'31/12/2000',age_at_registration:25,registered_at:'2026-01-02'}]);
 const now=new Date('2026-12-31T21:00:00Z');
 let result=await p.announceToday(f.client,f.db,now);
 assert.equal(result.due,3);assert.equal(result.sent,2);assert.equal(result.already,1);
 assert.match(f.sent[0].content,/EN RETARD/);assert.match(f.sent[1].content,/JOYEUX ANNIVERSAIRE/);
 assert.doesNotMatch(f.sent[1].content,/2000|25 ans|31\/12/);
 assert.equal(f.sent[0].allowedMentions.users[0],a);assert.equal(f.sent[1].allowedMentions.users[0],b);
 result=await p.announceToday(f.client,f.db,now);
 assert.equal(result.sent,0);assert.equal(f.sent.length,2);
});
test('failed Discord post rolls back, remaining birthdays are sent and failure retries',async()=>{
 const p=load();
 const f=fixture(p,[{user_id:a,data:{day:31,month:12}},{user_id:c,data:{day:31,month:12}}],[],a);
 const now=new Date('2026-12-31T21:00:00Z');
 let result=await p.announceToday(f.client,f.db,now);
 assert.equal(result.failed,1);assert.equal(result.sent,1);
 result=await p.announceToday(f.client,f.db,now);
 assert.equal(result.failed,0);assert.equal(result.sent,1);assert.equal(f.sent.length,2);
});
test('the legacy module delegates CMD Extinction ARK to the unified scheduler',()=>{
 assert.match(modules,/if\(row\.guild_id===birthdayPanel\.GUILD\)continue/);
 assert.match(modules,/birthdayPanel\.listCommand\(\)/);
 assert.match(source,/if\(i\.commandName==='anniversaire'\)return handleManagement\(i,db\)/);
});

test('Upcoming list sorts across New Year, caps at ten, skips disabled registrations and never displays age without opt-in',()=>{
 const p=load();
 const users=Array.from({length:12},(_,i)=>({userId:String(111111111111111111n+BigInt(i)),day:i+1,month:1,enabled:true,birthYear:2000,showAge:i===0}));
 users.push({userId:'999999999999999999',day:31,month:12,enabled:false,birthYear:2000,showAge:true});
 const rows=p.upcoming(users,new Date('2026-12-31T21:00:00Z'));
 assert.equal(rows.length,10);assert.equal(rows[0].year,2027);assert.equal(rows[0].day,1);
 assert.equal(rows[0].age,27);assert.equal(rows[1].age,null);
 const payload=p.listPayload(rows);
 assert.match(payload.embeds[0].description,/1 janvier 2027/);
 assert.match(payload.embeds[0].description,/27 ans/);
 assert.doesNotMatch(payload.embeds[0].description,/2000/);
 assert.equal(payload.allowedMentions.parse.length,0);
});
test('Leap day occurs in the next actual leap year, not March 1',()=>{
 const p=load();const list=p.upcoming([{userId:a,day:29,month:2}],new Date('2027-01-01T10:00:00Z'));
 assert.equal(list[0].year,2028);assert.equal(list[0].day,29);
});
test('Listing is a real public slash subcommand; management is ephemeral and preferences affect publishing',()=>{
 for(const option of ['liste','definir','activer','desactiver','retirer'])assert.ok(source.includes(".setName('"+option+"')"));
 assert.match(source,/deferReply\(action==='liste'\?\{\}:\{flags:MessageFlags.Ephemeral\}\)/);
 assert.match(source,/filter\(row=>row.enabled\)/);
 assert.match(source,/show_age===true/);
});
