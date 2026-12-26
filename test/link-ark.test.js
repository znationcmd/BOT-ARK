const test=require('node:test'),assert=require('node:assert/strict');
const {linker}=require('../src/link-ark');
const eos='a'.repeat(32),line='0. Astrid, '+eos;
function fixture(list=line){
 let time=0,code;
 const writes=[];
 const db={one:async(sql,args)=>{if(sql.startsWith('UPDATE'))writes.push(args);return {verified:false}}};
 const link=linker({RCON_GUILD_ID:'g',RCON_ASTRAEOS_HOST:'test',RCON_ASTRAEOS_PORT:'11270',RCON_PASSWORD:'dummy'},async(s,c)=>{
 if(c==='ListPlayers')return list;
 assert.ok(c.startsWith('ServerChatTo '+eos+' '));code=c.match(/confirmerark (\d{8})/)[1];return '';
 },()=>time);
 return {writes,expire:()=>time+=300001,start:(g='g',platform='PC')=>link(db,g,'123',{platform,map:'ASTRAEOS',name:'Astrid'}),finish:(id='123',value=code)=>link(db,'g',id,{code:value})};
}
for(const p of ['Xbox','PC','PlayStation'])test(p+' : code personnel à usage unique',async()=>{
 const f=fixture();await f.start('g',p);await f.finish('456');await f.finish('123','00000000');assert.equal(f.writes.length,0);
 await f.finish();await f.finish();assert.deepEqual(f.writes,[['g','123',eos,p]]);
});
test('refuse homonymes, autre serveur, expiration et 3 échecs',async()=>{
 for(const mode of ['duplicate','guild','expired','wrong']){
 const f=fixture(mode==='duplicate'?line+'\n'+line:line);
 await f.start(mode==='guild'?'other':'g');
 if(mode==='expired')f.expire();
 if(mode==='wrong')for(let i=0;i<3;i++)await f.finish('123','00000000');
 await f.finish();assert.equal(f.writes.length,0);
 }
});
test('Ragnarok utilise son RCON et conserve le code CMD de 8 chiffres',async()=>{
 let code, writes=[];
 const db={one:async(sql,args)=>{if(sql.startsWith('UPDATE'))writes.push(args);return {verified:false}}};
 const link=linker({RCON_GUILD_ID:'g',RCON_RAGNAROK_HOST:'ragnarok-test',RCON_RAGNAROK_PORT:'11270',RCON_PASSWORD:'dummy'},async(server,cmd)=>{
   assert.equal(server.host,'ragnarok-test');
   if(cmd==='ListPlayers')return line;
   code=cmd.match(/confirmerark (\d{8})/)[1];
   return '';
 });
 assert.match(await link(db,'g','123',{map:'RAGNAROK',platform:'Xbox',name:'Astrid'}),/Regarde tes messages/);
 assert.equal(code.length,8);
 assert.match(await link(db,'g','123',{code}),/Personnage ARK associé/);
 assert.deepEqual(writes,[['g','123',eos,'Xbox']]);
});
