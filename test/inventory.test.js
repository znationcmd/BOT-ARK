const test=require('node:test'),assert=require('node:assert/strict');
const {tick,destination}=require('../src/inventory');
const eos='a'.repeat(32),row={id:1,reward_id:9,game_id:eos};
const path='/Game/PrimalEarth/CoreBlueprints/Resources/PrimalItemResource_Stone.PrimalItemResource_Stone';
const rules={guild:'123',since:'2026-12-01',items:{9:{path,quantity:5}},players:{[eos]:{ASTRAEOS:'123',DRAGONTOPIA:'456'}}};
const online='0. Survivor, '+eos, offline='No Players Connected';
test('choix de carte et destinataire',()=>{
 for(const [a,d,id] of [[online,offline,'123'],[offline,online,'456'],[online,online,null],[offline,offline,null]]) {
   const result=destination(row,rules,{ASTRAEOS:a,DRAGONTOPIA:d});
   assert.equal(result?.command,id?'GiveItemToPlayer '+id+' "Blueprint\''+path+'\'" 5 0 0':undefined);
 }
});
test('refuse les commandes injectées',()=>{
 const bad=structuredClone(rules);
 bad.items[9].path+=';SaveWorld';
 assert.equal(destination(row,bad,{ASTRAEOS:online,DRAGONTOPIA:offline}),undefined);
});
test('pas de doublon après une réponse perdue',async()=>{
 let locked=false,count=0;
 const db={all:async()=>[row],one:async()=>locked?null:(locked=true)};
 const call=async(server,cmd)=>{
   if(cmd==='ListPlayers') return server===1?online:offline;
   count++;throw Error('timeout');
 };
 const run=()=>tick(db,{ASTRAEOS:1,DRAGONTOPIA:2},rules,call);
 await assert.rejects(run);await run();assert.equal(count,1);
});