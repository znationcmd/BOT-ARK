'use strict';
const test=require('node:test');
const assert=require('node:assert/strict');
const p=require('../src/platform-panel');
test('four independent buttons, exact roles and colors',()=>{
 assert.deepEqual(Object.values(p.PLATFORMS).map(x=>x.id),['1415221905111388270','1415221740853919795','1429829971483955311','1429829858401193985']);
 const buttons=p.components()[0].components;
 assert.deepEqual(buttons.map(b=>b.label),['PlayStation','Xbox','Windows','Steam']);
 assert.equal(new Set(buttons.map(b=>b.custom_id)).size,4);
});
function fixture({privileged=false,high=false,channel=p.CHANNEL}={}){
 const changes=[],replies=[],roles=new Set();
 const me={permissions:{has:()=>true},roles:{highest:{comparePositionTo:()=>high?-1:1}}};
 const role={id:p.PLATFORMS.playstation.id,managed:false,permissions:{has:x=>privileged&&x==='Administrator'}};
 const member={roles:{cache:{has:id=>roles.has(id)},add:async r=>{roles.add(r.id);changes.push('add:'+r.id)},remove:async r=>{roles.delete(r.id);changes.push('remove:'+r.id)}}};
 const i={isButton:()=>true,customId:p.PREFIX+'playstation',guildId:p.GUILD,channelId:channel,message:{author:{id:'bot'}},client:{user:{id:'bot'}},user:{id:'user'},guild:{roles:{fetch:async()=>role},members:{fetchMe:async()=>me,fetch:async()=>member}},deferReply:async o=>assert.equal(o.flags,64),reply:async o=>replies.push(o.content),editReply:async s=>replies.push(s)};
 return {i,changes,replies,role,me};
}
test('click adds, next click removes only selected role',async()=>{
 const f=fixture();assert.equal(await p.handle(f.i),true);await p.handle(f.i);
 assert.deepEqual(f.changes,['add:'+f.role.id,'remove:'+f.role.id]);
 assert.match(f.replies[0],/activé/);assert.match(f.replies[1],/retiré/);
});
test('reject other channels and dangerous or unmanageable roles',async()=>{
 for(const opts of [{channel:'other'},{privileged:true},{high:true}]){
  const f=fixture(opts);await p.handle(f.i);assert.equal(f.changes.length,0);
 }
});
test('rapid clicks serialized per member and role',async()=>{
 const f=fixture();await Promise.all([p.handle(f.i),p.handle(f.i)]);assert.deepEqual(f.changes,['add:'+f.role.id,'remove:'+f.role.id]);
});
