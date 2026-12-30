'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ensure}=require('../src/pass-panels');
const channels=['1586739702730330192','1586739803054022778'];
test('migrates grouped battle panel to one image and one button per pass, then edits without duplicates',async()=>{
 const battleIds=['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].map(k=>'arkpass:battle:'+k);
 const seasonId='arkpass:season:COMMON';
 let sends=0,edits=0;
 const makeMessage=(id,buttonIds)=>({
  id,author:{id:'bot'},components:buttonIds.map(customId=>({components:[{customId}]})),
  async edit(p){edits++;this.payload=p;this.components=p.components.map(r=>({components:r.components.map(b=>({customId:b.custom_id}))}));return this;}
 });
 const battle=[makeMessage('legacy-battle',battleIds)],season=[makeMessage('legacy-season',[seasonId])];
 const client={user:{id:'bot'},channels:{fetch:async id=>{
  const messages=id===channels[0]?battle:season;
  return {guildId:process.env.RCON_GUILD_ID||process.env.CMD_SEASON_GUILD_ID||'guild',isTextBased:()=>true,
   messages:{fetch:async()=>new Map([...messages].reverse().map(m=>[m.id,m]))},
   send:async p=>{sends++;const m=makeMessage('new-'+sends,p.components.map(r=>r.components[0].custom_id));m.payload=p;messages.push(m);return m;}
  };
 }}};
 await Promise.all([ensure(client),ensure(client)]);
 assert.equal(sends,2);assert.equal(edits,2);assert.equal(battle.length,3);assert.equal(season.length,1);
 assert.equal(battle[0].id,'legacy-battle');assert.equal(season[0].id,'legacy-season');
 for(const [i,m] of [...battle,...season].entries()){
  const p=m.payload;
  assert.equal(p.embeds.length,1);assert.equal(p.files.length,1);assert.equal(p.components.length,1);assert.equal(p.components[0].components.length,1);
  assert.equal(p.components[0].components[0].custom_id,[...battleIds,seasonId][i]);
  assert.ok(p.files[0].attachment.length>1000);
  assert.equal(p.embeds[0].image.url,'attachment://'+p.files[0].name);
  assert.match(p.embeds[0].description,new RegExp('100 niveaux.*'+(i===3?90:30)+' jours'));
  assert.deepEqual(p.attachments,[]);
 }
 await ensure(client);
 assert.equal(sends,2);assert.equal(edits,6);assert.equal(battle.length,3);assert.equal(season.length,1);
});
