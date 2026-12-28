'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const w=require('./whitelist');
const native=require('./whitelist-native');
const eos='0123456789abcdef0123456789abcdef';
const env={RCON_GUILD_ID:w.GUILD,RCON_ASTRAEOS_HOST:'astraeos.test',RCON_ASTRAEOS_PORT:'27020',RCON_RAGNAROK_HOST:'ragnarok.test',RCON_RAGNAROK_PORT:'27021',RCON_DRAGONTOPIA_HOST:'dragontopia.test',RCON_DRAGONTOPIA_PORT:'27022',RCON_PASSWORD:'test-only'};
test('three distinct panels preserve their map art, color, and buttons',()=>{
 const panels=Object.keys(w.MAPS).map(map=>w.panel(map));
 assert.equal(new Set(panels.map(x=>x.embeds[0].color)).size,3);
 assert.equal(new Set(panels.map(x=>x.files[0].name)).size,3);
 for(const map of Object.keys(w.MAPS)){const p=w.panel(map);assert.equal(p.embeds[0].image.url,'attachment://'+p.files[0].name);assert.equal(p.components[0].components[0].custom_id,w.PREFIX+'apply:'+map);assert.ok(require('node:fs').existsSync(p.files[0].attachment));}
});
test('crossplay identity input and modal',()=>{
 assert.equal(w.normalizePlatform('PS5'),'PlayStation');assert.equal(w.normalizePlatform('Xbox'),'Xbox');assert.equal(w.normalizePlatform('steam'),'PC');
 assert.equal(w.normalizePlatform('__proto__'),undefined);assert.equal(w.validEOS(eos),true);assert.equal(w.validEOS(eos+';quit'),false);
 for(const map of Object.keys(w.MAPS)){
  const menu=w.selectPlatform(map);assert.equal(menu.flags,64);assert.equal(menu.components[0].components[0].type,3);
  assert.deepEqual(menu.components[0].components[0].options.map(x=>x.value),['PlayStation','Xbox','PC']);
  for(const platform of ['PlayStation','Xbox','PC']){const p=w.modal(map,platform);assert.equal(p.custom_id,w.PREFIX+'submit:'+map+':'+platform);assert.deepEqual(p.components.map(x=>x.components[0].custom_id),['player']);}
 }
 assert.throws(()=>w.modal('ASTRAEOS','unknown'));
});
test('approved request commands only its own server',async()=>{
 for(const map of Object.keys(w.MAPS)){
  let calls=[];const result=await w.nativeAdd({map,eos},env,async(server,cmd)=>{calls.push([server.host,cmd]);return 'Player successfully added to whitelist';},async()=>false);
  assert.equal(result.state,'approved');assert.deepEqual(calls,[[map.toLowerCase()+'.test','AllowPlayerToJoinNoCheck '+eos]]);
 }
});
test('invalid input cannot issue a command and empty RCON reply is not success',async()=>{
 let count=0;const call=async()=>{count++;return '';};
 await assert.rejects(w.nativeAdd({map:'RAGNAROK',eos:eos+'\nrestart'},env,call,async()=>false));
 assert.equal(count,0);
 assert.equal((await w.nativeAdd({map:'RAGNAROK',eos},env,call,async()=>false)).state,'unconfirmed');
 assert.equal((await w.nativeAdd({map:'RAGNAROK',eos},env,call,async()=>true)).state,'approved');
});
test('readback requires exact account ID and matching map',()=>{
 assert.equal(native.includesEOS(eos+'\nother',eos),true);assert.equal(native.includesEOS('prefix'+eos,eos),false);
 assert.equal(native.matchesMap({settings:{config:{map:'Astraeos_WP'}}},'RAGNAROK',env),false);
 assert.equal(native.matchesMap({settings:{config:{map:'ASTRAEOS'}}},'ASTRAEOS',env),true);
 assert.equal(native.matchesMap({ip:'dragontopia.test',rcon_port:27022},'DRAGONTOPIA',env),true);
});
test('review buttons disappear once resolved, no mentions ping',()=>{
 const row={id:'1',map:'ASTRAEOS',user_id:'123',eos,platform:'Xbox',player:'Example',link_verified:true,state:'pending',created_at:new Date()};
 assert.deepEqual(w.reviewPayload(row).components[0].components.map(x=>x.custom_id),[w.PREFIX+'approve:1',w.PREFIX+'refuse:1']);
 const p=w.reviewPayload({...row,state:'approved'});assert.equal(p.components.length,0);assert.deepEqual(p.allowedMentions,{parse:[]});
});
test('review channel fails closed for ordinary role visibility',()=>{
 const role=(id,admin)=>({id,permissions:{has:()=>admin}});
 const everyone=role('everyone',false),admin=role('admin',true),ordinary=role('member',false);
 const ch={id:w.REVIEW,guildId:w.GUILD,isTextBased:()=>true,guild:{roles:{everyone,cache:new Map([['e',everyone],['a',admin],['u',ordinary]])},members:{cache:new Map()}},permissionOverwrites:{cache:new Map()},permissionsFor:r=>({has:()=>r===admin})};
 assert.equal(w.isReviewPrivate(ch,'bot'),true);
 ch.permissionsFor=r=>({has:()=>r===ordinary||r===admin});assert.equal(w.isReviewPrivate(ch,'bot'),false);
});

test('unlinked applicants do not need EOS; staff can resolve before approval',()=>{
 const row={id:'2',map:'RAGNAROK',user_id:'123',eos:'',platform:'PlayStation',player:'Example',state:'pending',created_at:new Date()};
 const p=w.reviewPayload(row),buttons=p.components[0].components;
 assert.equal(buttons[0].disabled,true);assert.ok(buttons.some(b=>b.custom_id===w.PREFIX+'lookup:2'));assert.ok(buttons.some(b=>b.custom_id===w.PREFIX+'identity:2'));
 assert.ok(p.embeds[0].fields.every(f=>f.value));
 assert.equal(w.reviewPayload({...row,eos}).components[0].components[0].disabled,false);
});
test('identity lookup uses selected map and does not resolve ambiguous names',async()=>{
 const other='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
 assert.equal(w.onlineEOS('0. Example, '+eos,'example'),eos);
 assert.equal(w.onlineEOS('0. Example, '+eos+'\n1. Example, '+other,'Example'),'');
 const db={one:async()=>undefined};
 const calls=[];
 const result=await w.resolveIdentity(db,'123','RAGNAROK','Example','Xbox',env,async(server,cmd)=>{calls.push([server.host,cmd]);return '0. Example, '+eos;},async()=>{throw Error('not needed');});
 assert.deepEqual(result,{eos,verified:false});assert.deepEqual(calls,[['ragnarok.test','ListPlayers']]);
 assert.deepEqual(await w.resolveIdentity(db,'123','RAGNAROK','Example','Xbox',env,async()=>'',async()=>''),{eos:'',verified:false});
 const linked={one:async()=>({game_id:eos,platform:'Xbox',verified:true})};
 assert.deepEqual(await w.resolveIdentity(linked,'123','RAGNAROK','Example','Xbox',env,async()=>{throw Error('not needed');}),{eos,verified:true});
 assert.ok((await w.resolveIdentity(linked,'123','RAGNAROK','Example','PC',env)).error);
});
test('log lookup accepts explicit matching identities and fails closed on ambiguity',()=>{
 const other='aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
 assert.equal(native.loggedEOS([{line:'Join succeeded: Example (EOS ID: '+eos+')'}],'example'),eos);
 assert.equal(native.loggedEOS([{line:'Join succeeded: Example (Steam ID: '+eos+')'}],'example'),'');
 assert.equal(native.loggedEOS([{player_name:'Example',player_id:eos},{line:'Logout: Example (EOS: '+other+')'}],'example'),'');
 assert.equal(native.loggedEOS([{player_name:'Other',player_id:eos}],'example'),'');
});

test('button and selector produce private platform choice and pseudo-only modal',async()=>{
 const db={query:async()=>{},one:async()=>undefined};
 const base={guildId:w.GUILD,channelId:w.CHANNEL,member:{},user:{id:'123'}};
 let output;
 assert.equal(await w.handle({...base,customId:w.PREFIX+'apply:ASTRAEOS',isButton:()=>true,reply:async p=>{output=p;}},db,env),true);
 assert.equal(output.flags,64);assert.equal(output.components[0].components[0].custom_id,w.PREFIX+'platform:ASTRAEOS');
 assert.equal(await w.handle({...base,customId:w.PREFIX+'platform:ASTRAEOS',isButton:()=>false,isStringSelectMenu:()=>true,values:['Xbox'],showModal:async p=>{output=p;}},db,env),true);
 assert.equal(output.custom_id,w.PREFIX+'submit:ASTRAEOS:Xbox');assert.equal(output.components.length,1);
});
