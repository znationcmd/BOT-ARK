const test=require('node:test');
const assert=require('node:assert/strict');
const {config,claimStatus,sync}=require('../src/coffre-season.js');
test('Season bridge handles only manual ARK claims, idempotent retries and confirmed delivery',async()=>{
 const guild='123456789012345678',user='223456789012345678',env={CMD_COFFRE_SEASON_GUILD_ID:guild,CMD_PORTAL_API_KEY:'k'.repeat(40),CMD_COFFRE_SEASON_KEY:'s'.repeat(40)};
 assert.equal(claimStatus(guild,user,{kind:'manual'},env),'coffre_pending');
 assert.equal(claimStatus(guild,user,{kind:'role'},env),'pending');
 assert.equal(claimStatus('323456789012345678',user,{kind:'manual'},env),'pending');
 assert.equal(claimStatus(guild,'owner',{kind:'manual'},env),'pending');
 let status='pending_catalog',updates=[];
 const db={all:async(sql,params)=>{assert.match(sql,/coffre_pending/);assert.deepEqual(params,[guild]);return [{id:1,reward_id:2,user_id:user,title:'10 pierres'}]},query:async(sql,params)=>{updates.push(sql);assert.deepEqual(params,[guild,1])}};
 const fetcher=async(url,opt)=>{assert.match(url,/season-import$/);assert.equal(opt.headers['X-Coffre-Season-Key'],env.CMD_COFFRE_SEASON_KEY);assert.deepEqual(JSON.parse(opt.body),{guildId:guild,discordId:user,rewardId:2,claimId:1,title:'10 pierres'});return {ok:true,json:async()=>({ok:true,status})}};
 await sync(db,config(env),fetcher);assert.match(updates.at(-1),/coffre_queued/);assert.doesNotMatch(updates.at(-1),/SET status='delivered'/);
 status='verification_required';await sync(db,config(env),fetcher);assert.doesNotMatch(updates.at(-1),/SET status='delivered'/);
 status='delivered';await sync(db,config(env),fetcher);assert.match(updates.at(-1),/SET status='delivered'/);
 const n=updates.length;await sync(db,config(env),async()=>({ok:false}));assert.equal(updates.length,n);
});
