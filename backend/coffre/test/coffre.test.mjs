import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {SQLiteD1} from '../d1-sqlite.mjs';
import worker from '../worker.mjs';
import {createPortalAccount} from '../portal-account.mjs';
import {createCoffre} from '../coffre-runtime.mjs';
test('persistent chest: authorization, offline, atomic reservation, map, duplicate, confirmation, restart',async()=>{
 const dir=mkdtempSync(join(tmpdir(),'coffre-test-')),key='k'.repeat(40),player='a'.repeat(32),discordId='123456789012345678',other='123456789012345679';
 let db=new SQLiteD1(join(dir,'shop.sqlite')),map=null,complete=true,coffre;
 const env={PORTAL_KEY:key,CMD_FOUNDER_DISCORD_IDS:discordId,CMD_COFFRE_MODE:'enabled'};
 const cluster={maps:['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].map(id=>({id,name:id})),findOnlinePlayer:async()=>({complete,matches:map?[{id:map}]:[]}),mapFromServer:s=>s};
 const request=(route,body={},actor=discordId,auth=key)=>coffre.handle(new Request('http://localhost/api/portal/coffre/'+route,{method:'POST',headers:{Authorization:'Bearer '+auth},body:JSON.stringify({discordId:actor,...body})}));
 const call=async(...args)=>(await request(...args)).json();
 try{
 await worker.fetch(new Request('http://localhost/ping',{headers:{'X-Shop-Key':key}}),{DB:db,SHOP_KEY:key});
 await createPortalAccount({db,key,cluster}).init();
 await db.prepare('INSERT INTO accounts(player,name,coins,updated) VALUES(?,?,?,?)').bind(player,'Test',50,1).run();
 await db.prepare('INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?)').bind(discordId,player,'Test','Test',1).run();
 await db.prepare('INSERT INTO cmd_portal_verified_links(discord_id,player,name,verified_at) VALUES(?,?,?,?)').bind(discordId,player,'Test',1).run();
 coffre=await createCoffre({db,dir,env,cluster});
 assert.equal((await request('admin',{},other)).status,403);
 assert.equal((await request('list',{},discordId,'bad')).status,401);
 let {giftId}=await call('test');
 assert.equal((await call('test')).giftId,giftId);
 assert.equal((await call('list')).available.length,1);
 assert.equal((await call('redeem',{giftId})).status,'location_unconfirmed');
 map='RAGNAROK';assert.equal((await call('redeem',{giftId})).status,'incompatible');
 map='ASTRAEOS';complete=false;assert.equal((await call('redeem',{giftId})).status,'location_unconfirmed');
 complete=true;
 let r=await Promise.all([call('redeem',{giftId}),call('redeem',{giftId})]);
 assert.equal(r.filter(x=>x.status==='awaiting_game_claim').length,1);
 assert.equal(await db.prepare('SELECT count(*) n FROM mailbox').first('n'),1);
 const id=await db.prepare('SELECT id FROM mailbox').first('id');
 assert.equal(await db.prepare('SELECT coins FROM accounts WHERE player=?').bind(player).first('coins'),50);
 const claim=async(server,mailId=id)=>(await coffre.gameClaim(Buffer.from(mailId+'|'+player+'|'+server+'|test-rid'))).text();
 assert.match(await claim('RAGNAROK'),/^ERR\|MAP/);
 assert.match(await claim('ASTRAEOS'),/^OK\|adminshop\|1\|Pierre x10\|S\|.*PrimalItemResource_Stone/);
 assert.match(await claim('ASTRAEOS','0'+id),/^ERR\|CLAIMED/);
 assert.match(await claim('ASTRAEOS',id+'e0'),/^ERR\|CLAIMED/);
 let history=(await call('list')).history[0];
 assert.equal(history.status,'verification_required');assert.equal(history.canConfirm,true);
 assert.equal((await call('confirm',{claimId:history.id,received:true})).status,'delivered');
 db.close();db=new SQLiteD1(join(dir,'shop.sqlite'));coffre=await createCoffre({db,dir,env,cluster});
 map='DRAGONTOPIA';
 assert.equal((await call('redeem',{giftId})).status,'unavailable');
 assert.equal((await call('list')).history[0].status,'delivered');
 assert.match(await claim('DRAGONTOPIA'),/^ERR\|CLAIMED/);
 }finally{db.close();rmSync(dir,{recursive:true,force:true})}
});
test('reuse an existing native code link; reject unverified, duplicate, or conflicting links',async()=>{
 const db=new SQLiteD1(':memory:'),key='k'.repeat(40),player='b'.repeat(32),otherPlayer='c'.repeat(32),discordId='223456789012345678',other='223456789012345679';
 const cluster={maps:[],findOnlinePlayer:async()=>({complete:true,matches:[]})};
 const api=(method,route,actor=discordId)=>method.handle(new Request('http://localhost/api/portal/'+route,{method:'POST',headers:{Authorization:'Bearer '+key},body:JSON.stringify({discordId:actor})}));
 try {
 const freshWorker=(await import('../worker.mjs?native-link-test')).default;
 await freshWorker.fetch(new Request('http://localhost/ping',{headers:{'X-Shop-Key':key}}),{DB:db,SHOP_KEY:key});
 const portal=createPortalAccount({db,key,cluster});await portal.init();
 const coffre=await createCoffre({db,env:{PORTAL_KEY:key,CMD_COFFRE_MODE:'enabled'},cluster});
 assert.equal((await api(coffre,'coffre/list')).status,409);
 await db.prepare('INSERT INTO accounts(player,name,coins,updated) VALUES(?,?,?,?)').bind(player,'Native',50,1).run();
 await db.prepare('INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?)').bind(discordId,player,'Native','',1).run();
 assert.equal((await api(coffre,'coffre/list')).status,409);
 assert.equal((await (await api(portal,'account')).json()).ark,null);
 await db.prepare('UPDATE discord_links SET dname=? WHERE discord_id=?').bind('Existing code link',discordId).run();
 const list=await api(coffre,'coffre/list');assert.equal(list.status,200);assert.equal((await list.json()).coins,50);
 const account=await (await api(portal,'account')).json();assert.equal(account.ark.verified,true);assert.equal(account.ark.source,'shop_code');
 await db.prepare('INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?)').bind(other,player.toUpperCase(),'Duplicate','Duplicate',1).run();
 assert.equal((await api(coffre,'coffre/list')).status,409);
 assert.equal((await (await api(portal,'account')).json()).ark,null);
 await db.prepare('DELETE FROM discord_links WHERE discord_id=?').bind(other).run();
 await db.prepare('INSERT INTO cmd_portal_verified_links(discord_id,player,name,verified_at) VALUES(?,?,?,?)').bind(discordId,otherPlayer,'Stale',1).run();
 assert.equal((await api(coffre,'coffre/list')).status,409);
 assert.equal((await (await api(portal,'account')).json()).ark,null);
 }finally{db.close()}
});
test('targeted test gift to verified EOS on Astraeos, once only and no admin grant',async()=>{
 const db=new SQLiteD1(':memory:'),key='k'.repeat(40),player='d'.repeat(32),otherPlayer='e'.repeat(32),discordId='323456789012345678',other='323456789012345679';
 let map='RAGNAROK';
 const cluster={maps:['ASTRAEOS','RAGNAROK'].map(id=>({id,name:id})),findOnlinePlayer:async()=>({complete:true,matches:[{id:map}]})};
 const api=(coffre,route,actor=discordId)=>coffre.handle(new Request('http://localhost/api/portal/coffre/'+route,{method:'POST',headers:{Authorization:'Bearer '+key},body:JSON.stringify({discordId:actor})}));
 try {
 const freshWorker=(await import('../worker.mjs?target-pilot')).default;
 await freshWorker.fetch(new Request('http://localhost/ping',{headers:{'X-Shop-Key':key}}),{DB:db,SHOP_KEY:key});
 await createPortalAccount({db,key,cluster}).init();
 for(const [id,p] of [[discordId,player],[other,otherPlayer]]){
  await db.prepare('INSERT INTO accounts(player,name,coins,updated) VALUES(?,?,?,?)').bind(p,'Pilot',10,1).run();
  await db.prepare('INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?)').bind(id,p,'Pilot','',1).run();
  await db.prepare('INSERT INTO cmd_portal_verified_links(discord_id,player,name,verified_at) VALUES(?,?,?,?)').bind(id,p,'Pilot',1).run();
 }
 const coffre=await createCoffre({db,env:{PORTAL_KEY:key,CMD_COFFRE_MODE:'enabled',CMD_COFFRE_TEST:'1',CMD_COFFRE_TEST_EOS:player},cluster});
 await coffre.seedTest();assert.equal((await (await api(coffre,'list')).json()).available.length,0);
 map='ASTRAEOS';
 assert.equal((await (await api(coffre,'list',other)).json()).available.length,0);
 await coffre.seedTest();
 const result=await (await api(coffre,'list')).json();assert.equal(result.admin,false);assert.equal(result.available.length,1);assert.equal(result.available[0].rewards[0].quantity,10);
 assert.equal((await (await api(coffre,'list')).json()).available.length,1);
 assert.equal((await api(coffre,'admin')).status,403);
 assert.equal(await db.prepare('SELECT count(*) n FROM cmd_coffre_gifts').first('n'),1);
 }finally{db.close()}
});
test('live Advent, independent map passes, Season Pass imports and delivery isolation',async()=>{
 const db=new SQLiteD1(':memory:'),key='k'.repeat(40),seasonKey='s'.repeat(40),player='f'.repeat(32),discordId='423456789012345678',guildId='523456789012345678';
 let map='ASTRAEOS',now=Date.parse('2026-12-01T10:00:00Z')/1000;
 const cluster={maps:['ASTRAEOS','RAGNAROK','DRAGONTOPIA','FUTURE'].map(id=>({id,name:id})),findOnlinePlayer:async()=>({complete:true,matches:map?[{id:map}]:[]}),mapFromServer:s=>s};
 try {
 const freshWorker=(await import('../worker.mjs?program-test')).default;
 await freshWorker.fetch(new Request('http://localhost/ping',{headers:{'X-Shop-Key':key}}),{DB:db,SHOP_KEY:key});
 await createPortalAccount({db,key,cluster}).init();
 await db.prepare('INSERT INTO accounts(player,name,coins,updated) VALUES(?,?,?,?)').bind(player,'Program',50,1).run();
 await db.prepare('INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?)').bind(discordId,player,'Program','Verified',1).run();
 const coffre=await createCoffre({db,env:{PORTAL_KEY:key,CMD_COFFRE_MODE:'enabled',CMD_FOUNDER_DISCORD_IDS:discordId,CMD_COFFRE_SEASON_KEY:seasonKey,CMD_SEASON_GUILD_ID:guildId},cluster,clock:()=>now});
 const call=async(route,body={},secret=seasonKey,actor=discordId)=>(await coffre.handle(new Request('http://localhost/api/portal/coffre/'+route,{method:'POST',headers:{Authorization:'Bearer '+key,'X-Coffre-Season-Key':secret},body:JSON.stringify({discordId:actor,...body})}))).json();
 let d=await call('programs');assert.equal(d.tracks.length,4);assert.equal(d.tracks.find(t=>t.map==='ASTRAEOS').id,'omega');assert.equal(d.tracks.find(t=>t.map==='RAGNAROK').id,'chaos');assert.equal(d.tracks.find(t=>t.map==='FUTURE').id,'classic-FUTURE');
 assert.equal((await call('program-claim',{program:'advent',day:2})).ok,false);
 assert.equal((await call('program-claim',{program:'battle',track:'omega',xp:25})).ok,false);
 const g=await Promise.all([call('program-claim',{program:'advent',day:1}),call('program-claim',{program:'advent',day:1})]);assert.equal(g[0].giftId,g[1].giftId);
 assert.equal((await call('list')).available.length,1);assert.equal((await call('programs')).tracks[0].xp,0);
 assert.equal((await call('redeem',{giftId:g[0].giftId})).status,'awaiting_game_claim');
 const id=await db.prepare("SELECT id FROM mailbox").first('id');
 assert.match(await (await coffre.gameClaim(Buffer.from(id+'|'+player+'|ASTRAEOS|rid'))).text(),/^OK\|adminshop\|1\|.*MetalIngot/);
 const claim=(await call('list')).history[0];assert.equal((await call('confirm',{claimId:claim.id,received:true})).status,'delivered');
 d=await call('programs');assert.equal(d.tracks.find(t=>t.id==='omega').xp,15);assert.equal(d.tracks.find(t=>t.id==='chaos').xp,0);
 const xp={targetDiscordId:discordId,source:'vote',map:'ASTRAEOS',verified:true};assert.equal((await call('program-xp',xp)).added,true);assert.equal((await call('program-xp',xp)).added,false);
 const omega=await call('program-claim',{program:'battle',track:'omega',xp:25});assert.equal(omega.ok,true);assert.equal((await call('program-claim',{program:'battle',track:'chaos',xp:25})).ok,false);
 assert.equal(omega.program.tracks.find(t=>t.id==='omega').tiers[0].rewards[0].id,'omegaBasic');
 assert.equal(omega.program.tracks.find(t=>t.id==='chaos').tiers[0].rewards[0].id,'chaosXpSmall');
 map='RAGNAROK';assert.equal((await call('redeem',{giftId:omega.giftId})).status,'incompatible');
 assert.equal((await call('create',{title:'Wrong mod',audience:'one',targetDiscordId:discordId,map:'DRAGONTOPIA',rewards:[{id:'omegaBasic',quantity:1}]})).ok,false);
 assert.equal((await call('create',{title:'Mixed mods',audience:'one',targetDiscordId:discordId,rewards:[{id:'omegaBasic',quantity:1},{id:'chaosXpSmall',quantity:1}]})).ok,false);
 const chaosGift=await call('create',{title:'Chaos test',audience:'one',targetDiscordId:discordId,rewards:[{id:'chaosXpSmall',quantity:1}]});
 assert.equal(chaosGift.ok,true);
 assert.equal((await call('list')).available.find(g=>g.id===chaosGift.id).map,'RAGNAROK');
 map='ASTRAEOS';
 assert.equal((await call('redeem',{giftId:chaosGift.id})).status,'incompatible');
 assert.equal((await call('redeem',{giftId:omega.giftId})).status,'awaiting_game_claim');
 let modMail=await db.prepare("SELECT id FROM mailbox ORDER BY id DESC LIMIT 1").first('id');
 assert.match(await (await coffre.gameClaim(Buffer.from(modMail+'|'+player+'|ASTRAEOS|one'))).text(),/\/ArkOmega\/Items\/Essence\/PrimalItem_BasicEssence/);
 map='RAGNAROK';
 assert.equal((await call('redeem',{giftId:chaosGift.id})).status,'awaiting_game_claim');
 modMail=await db.prepare("SELECT id FROM mailbox ORDER BY id DESC LIMIT 1").first('id');
 assert.match(await (await coffre.gameClaim(Buffer.from(modMail+'|'+player+'|RAGNAROK|two'))).text(),/\/PrimalChaos\/3Items\/XpPotions\/PrimalItemConsumable_XPSmall/);
 
 const data={guildId,rewardId:42,claimId:77,title:'Unknown custom creature'};
 assert.equal((await call('season-import',data,'wrong')).ok,false);
 assert.equal((await call('season-import',{...data,guildId:discordId})).ok,false);
 assert.equal((await call('season-import',data)).status,'pending_catalog');assert.equal((await call('list')).seasonPending.length,1);
 assert.equal((await call('season-map',{rewardId:42,rewards:[{id:'stone',quantity:1}]})).ok,true);
 assert.equal((await call('season-import',data)).status,'in_coffre');assert.equal((await call('season-import',data)).status,'in_coffre');
 assert.equal((await call('season-import',{...data,claimId:78})).ok,false);
 assert.equal((await call('list')).available.filter(x=>x.title.startsWith('Season Pass')).length,1);
 assert.equal(await db.prepare('SELECT coins FROM accounts WHERE player=?').bind(player).first('coins'),50);
 }finally{db.close()}
});
test('operator-authorized legacy Advent recovery: exact verified target, 24 gifts once, preserve existing claims',async()=>{
 const db=new SQLiteD1(':memory:'),key='k'.repeat(40),player='1'.repeat(32),other='2'.repeat(32),discordId='623456789012345678',otherId='723456789012345678';
 const now=Date.parse('2026-12-25T10:00:00Z')/1000;
 let map='ASTRAEOS';
 const cluster={maps:['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].map(id=>({id,name:id})),findOnlinePlayer:async()=>({complete:true,matches:map?[{id:map}]:[]}),mapFromServer:s=>s};
 const env={PORTAL_KEY:key,CMD_COFFRE_MODE:'enabled'};
 try{
 const w=(await import('../worker.mjs?advent-recovery-test')).default;
 await w.fetch(new Request('http://localhost/ping',{headers:{'X-Shop-Key':key}}),{DB:db,SHOP_KEY:key});
 await createPortalAccount({db,key,cluster}).init();
 for(const [id,p,name] of [[discordId,player,'Mimi1236'],[otherId,other,'Other']]){
  await db.prepare('INSERT INTO accounts(player,name,coins,updated) VALUES(?,?,?,?)').bind(p,name,10,1).run();
  await db.prepare('INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?)').bind(id,p,name,name,1).run();
  await db.prepare('INSERT INTO cmd_portal_verified_links(discord_id,player,name,verified_at) VALUES(?,?,?,?)').bind(id,p,name,1).run();
 }
 let coffre=await createCoffre({db,env,cluster,clock:()=>now});
 const call=async(route,body={},actor=discordId)=>(await coffre.handle(new Request('http://localhost/api/portal/coffre/'+route,{method:'POST',headers:{Authorization:'Bearer '+key},body:JSON.stringify({discordId:actor,...body})}))).json();
 const day1=await call('program-claim',{program:'advent',day:1});
 assert.equal((await call('redeem',{giftId:day1.giftId})).status,'awaiting_game_claim');
 const mail=await db.prepare("SELECT id FROM mailbox").first('id');
 assert.match(await (await coffre.gameClaim(Buffer.from(mail+'|'+player+'|ASTRAEOS|one'))).text(),/^OK\|/);
 const day1Claim=(await call('list')).history[0];
 assert.equal((await call('confirm',{claimId:day1Claim.id,received:true})).status,'delivered');
 const day2=await call('program-claim',{program:'advent',day:2});
 assert.equal((await call('redeem',{giftId:day2.giftId})).status,'awaiting_game_claim');
 const job={id:'advent-2026-mimi-test',kind:'game-name',target:'Mimi1236',year:2026};
 env.CMD_COFFRE_ADVENT_RECOVERY=JSON.stringify(job);
 await db.prepare("UPDATE accounts SET name='Mimi1236' WHERE player=?").bind(other).run();
 coffre=await createCoffre({db,env,cluster,clock:()=>now});
 await coffre.seedTest();
 assert.equal(await db.prepare("SELECT count(*) n FROM cmd_coffre_gifts").first('n'),2);
 await db.prepare("UPDATE accounts SET name='Other' WHERE player=?").bind(other).run();
 map=null;
 await coffre.seedTest();
 assert.equal(await db.prepare("SELECT count(*) n FROM cmd_coffre_gifts").first('n'),24);
 assert.equal((await call('list')).available.length,22);
 assert.equal((await call('list')).history.length,2);
 assert.equal((await call('list')).history.filter(x=>x.status==='delivered').length,1);
 assert.equal((await call('programs')).advent.filter(x=>x.claimed).length,24);
 assert.equal((await call('list',{},otherId)).available.length,0);
 const count=await db.prepare("SELECT count(*) n FROM mailbox").first('n'); // no mail creation during recovery
 await coffre.seedTest();await call('list');await call('program-claim',{program:'advent',day:24});
 assert.equal(await db.prepare("SELECT count(*) n FROM cmd_coffre_gifts").first('n'),24);
 assert.equal(await db.prepare("SELECT count(*) n FROM mailbox").first('n'),count);
 }finally{db.close()}
});
test('SCS migration: unclaimed and entirely unsent mail, immutable delivered receipt, all three current maps',async()=>{
 const db=new SQLiteD1(':memory:'),key='k'.repeat(40),player='3'.repeat(32),discordId='823456789012345678',now=Date.parse('2026-12-25T10:00:00Z')/1000;
 let map='ASTRAEOS';
 const cluster={maps:['ASTRAEOS','RAGNAROK','DRAGONTOPIA','FUTURE'].map(id=>({id,name:id})),findOnlinePlayer:async()=>({complete:true,matches:[{id:map}]}),mapFromServer:s=>s};
 const seasonKey='s'.repeat(40),guildId='923456789012345678';
 const env={PORTAL_KEY:key,CMD_COFFRE_MODE:'enabled',CMD_FOUNDER_DISCORD_IDS:discordId,CMD_COFFRE_SEASON_KEY:seasonKey,CMD_SEASON_GUILD_ID:guildId};
 try{
 const w=(await import('../worker.mjs?scs-migration')).default;
 await w.fetch(new Request('http://localhost/ping',{headers:{'X-Shop-Key':key}}),{DB:db,SHOP_KEY:key});
 await createPortalAccount({db,key,cluster}).init();
 await db.prepare('INSERT INTO accounts(player,name,coins,updated) VALUES(?,?,?,?)').bind(player,'SCS test',50,1).run();
 await db.prepare('INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?)').bind(discordId,player,'SCS test','Verified',1).run();
 let coffre=await createCoffre({db,env,cluster,clock:()=>now});
 const call=async(route,body={})=>(await coffre.handle(new Request('http://localhost/api/portal/coffre/'+route,{method:'POST',headers:{Authorization:'Bearer '+key,'X-Coffre-Season-Key':seasonKey},body:JSON.stringify({discordId,...body})}))).json();
 for(const [id,q] of [['legacy-available',3],['legacy-pending',2],['legacy-delivered',1],['legacy-uncertain',1]]){
  await db.prepare("INSERT INTO cmd_coffre_gifts(id,title,rewards,audience,recipient,map,starts,expires,created,created_by) VALUES(?,?,?,'one',?,'',?,0,?,'legacy')").bind(id,q+' Cryopods',JSON.stringify([{id:'cryopod',quantity:q,quality:0}]),player,now,now).run();
 }
 for(const giftId of ['legacy-pending','legacy-delivered','legacy-uncertain'])assert.equal((await call('redeem',{giftId})).status,'awaiting_game_claim');
 const mailId=async g=>db.prepare("SELECT m.mail_id FROM cmd_coffre_mail m JOIN cmd_coffre_claims c ON c.id=m.claim WHERE c.gift=? ORDER BY m.ordinal LIMIT 1").bind(g).first('mail_id');
 for(const g of ['legacy-delivered','legacy-uncertain'])assert.match(await (await coffre.gameClaim(Buffer.from(await mailId(g)+'|'+player+'|ASTRAEOS|one'))).text(),/WeaponEmptyCryopod/);
 const delivered=(await call('list')).history.find(x=>x.gift==='legacy-delivered');
 assert.equal((await call('confirm',{claimId:delivered.id,received:true})).status,'delivered');
 const n=await db.prepare("SELECT count(*) n FROM mailbox").first('n');
 coffre=await createCoffre({db,env,cluster,clock:()=>now});
 let v=await call('list');
 assert.equal(v.available.find(g=>g.id==='legacy-available').rewards[0].id,'scsCryo');
 assert.equal(v.history.find(g=>g.gift==='legacy-pending').rewards[0].id,'scsCryo');
 assert.equal(v.history.find(g=>g.gift==='legacy-delivered').rewards[0].id,'cryopod');
 assert.equal(v.history.find(g=>g.gift==='legacy-uncertain').rewards[0].id,'cryopod');
 assert.equal(await db.prepare("SELECT count(*) n FROM mailbox").first('n'),n);
 assert.match(await (await coffre.gameClaim(Buffer.from(await mailId('legacy-pending')+'|'+player+'|ASTRAEOS|two'))).text(),/\/SCS\/SCSCryopod\/PrimalItem_SCSCollection\.PrimalItem_SCSCollection_C/);
 assert.equal((await call('programs')).advent[1].rewards[0].id,'scsCryo');
 assert.equal((await call('programs')).advent[21].rewards[0].quantity,10);
 assert.equal((await call('admin')).catalog.some(r=>r.id==='cryopod'),false);
 const season={guildId,rewardId:20,claimId:30,title:'3 Cryopods'};
 assert.equal((await call('season-import',season)).status,'in_coffre');
 assert.equal((await call('season-import',season)).status,'in_coffre');
 assert.equal((await call('list')).available.filter(g=>g.title==='Season Pass - 3 Cryopods SCS').length,1);
 assert.equal((await call('list')).available.find(g=>g.title==='Season Pass - 3 Cryopods SCS').rewards[0].id,'scsCryo');
 const configured={guildId,rewardId:21,claimId:31,title:'Personalized pack'};
 assert.equal((await call('season-import',configured)).status,'pending_catalog');
 assert.equal((await call('season-map',{rewardId:21,rewards:[{id:'cryopod',quantity:5}]})).ok,true);
 assert.equal((await call('season-import',configured)).status,'in_coffre');
 assert.equal((await call('list')).available.find(g=>g.title==='Season Pass - Personalized pack').rewards[0].id,'scsCryo');
 const otherTrack=await createCoffre({db,env:{...env,CMD_COFFRE_TRACK_MAPS:'{"descended":"FUTURE"}',CMD_COFFRE_SCS_MAPS:'ASTRAEOS,RAGNAROK,DRAGONTOPIA,FUTURE'},cluster,clock:()=>now});
 const track=await (await otherTrack.handle(new Request('http://localhost/api/portal/coffre/programs',{method:'POST',headers:{Authorization:'Bearer '+key},body:JSON.stringify({discordId})}))).json();
 assert.equal(track.tracks.find(t=>t.id==='descended').tiers.find(t=>t.xp===275).rewards[0].id,'scsCryo');
 map='FUTURE';
 assert.equal((await call('redeem',{giftId:'legacy-available'})).status,'incompatible');
 for(const m of ['ASTRAEOS','RAGNAROK','DRAGONTOPIA']){
  map=m;
  const g=await call('create',{title:'Cryopod classique',targetDiscordId:discordId,rewards:[{id:'cryopod',quantity:1}]});
  assert.equal(g.rewards[0].id,'scsCryo');
  assert.equal((await call('redeem',{giftId:g.id})).status,'awaiting_game_claim');
  assert.match(await (await coffre.gameClaim(Buffer.from(await mailId(g.id)+'|'+player+'|'+m+'|scs'))).text(),/PrimalItem_SCSCollection_C/);
  assert.equal((await call('redeem',{giftId:g.id})).status,'unavailable');
 }
 coffre=await createCoffre({db,env,cluster,clock:()=>now});
 assert.equal((await call('list')).history.find(g=>g.gift==='legacy-delivered').status,'delivered');
 assert.equal(await db.prepare("SELECT coins FROM accounts WHERE player=?").bind(player).first('coins'),50);
 }finally{db.close()}
});
