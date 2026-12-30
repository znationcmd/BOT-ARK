'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const {ensure}=require('../src/pass-panels');
const channels=['1586739702730330192','1586739803054022778'];
test('existing public panels are edited with four local banners and stable buttons',async()=>{
 const payloads=[]; let sends=0;
 const client={user:{id:'bot'},channels:{fetch:async id=>{
  const track=id===channels[0]?'battle':'season';
  const existing={author:{id:'bot'},components:[{components:[{customId:'arkpass:'+track+':'+(track==='battle'?'ASTRAEOS':'COMMON')}]}],edit:async p=>{payloads.push(p);return {id:track};}};
  return {guildId:process.env.RCON_GUILD_ID||process.env.CMD_SEASON_GUILD_ID||'guild',isTextBased:()=>true,messages:{fetch:async()=>({find:f=>f(existing)?existing:null,size:1})},send:async()=>{sends++;}};
 }}};
 await Promise.all([ensure(client),ensure(client)]);
 assert.equal(sends,0); assert.equal(payloads.length,2);
 assert.deepEqual(payloads.map(p=>p.embeds.length),[3,1]);
 assert.deepEqual(payloads.flatMap(p=>p.components.map(r=>r.components[0].custom_id)),['arkpass:battle:ASTRAEOS','arkpass:battle:RAGNAROK','arkpass:battle:DRAGONTOPIA','arkpass:season:COMMON']);
 for(const [i,p] of payloads.entries()){
  assert.equal(p.files.length,p.embeds.length);
  assert.deepEqual(p.attachments,[]);
  for(let n=0;n<p.files.length;n++){assert.ok(p.files[n].attachment.length>1000);assert.equal(p.embeds[n].image.url,'attachment://'+p.files[n].name);assert.match(p.embeds[n].description,new RegExp('100 niveaux.*'+(i===0?30:90)+' jours'));}
 }
});
