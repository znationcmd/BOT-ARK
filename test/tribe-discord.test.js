const test=require('node:test'),assert=require('node:assert/strict'),Module=require('node:module');
const rows=new Map(),db={one:async(_,a)=>rows.has(a[0])?{value:rows.get(a[0])}:null,query:async(_,a)=>rows.set(a[0],a[1])};
const flags=Object.fromEntries(['ViewChannel','SendMessages','ReadMessageHistory','AttachFiles','EmbedLinks','ManageChannels','ManageRoles','ManageWebhooks','CreatePublicThreads','CreatePrivateThreads','ManageMessages'].map((k,i)=>[k,1n<<BigInt(i)]));
const resolve=a=>a.reduce((x,y)=>x|y,0n);
const orig=Module._load;Module._load=function(id,...args){if(id==='discord.js')return {PermissionFlagsBits:flags,PermissionsBitField:{resolve},ChannelType:{GuildText:0,GuildCategory:4}};if(id==='./db')return db;if(id==='./errors')return {fail:()=>{throw Error('invalid')}};return orig.call(this,id,...args)};
const mod=require('../src/tribe-discord');Module._load=orig;
const g='111111111111111111',bot='222222222222222222',leader='333333333333333333',other='444444444444444444',removed='555555555555555555',id='12345678-1234-1234-1234-123456789abc';
const base={id,name:'Les Impossibles',map:'ASTRAEOS',leader,members:[{discordId:leader,playerName:'Mimi'},{discordId:other,playerName:'Ghost'}],baseLat:45,baseLon:70,updated:1};
test('explicit private permission set excludes outsiders and category roles',()=>{const p=mod.overwrites(g,bot,base);assert.equal(p.length,4);assert.ok(p[0].deny.includes(flags.ViewChannel));assert.ok(p[0].deny.includes(flags.ManageRoles));assert.ok(p.find(x=>x.id===leader).allow.includes(flags.ViewChannel));assert.ok(!p.find(x=>x.id===removed));assert.equal(mod.nameFor(base),'tribu-les-impossibles')});
test('create, update, remove member and archive without duplicates or deleting user messages',async()=>{
 const channels=new Map();let sends=0,edits=0,created=0,pins=0;let msg;
 const cacheFor=p=>new Map(p.map(x=>[x.id,{type:x.type,allow:{bitfield:resolve(x.allow||[])},deny:{bitfield:resolve(x.deny||[])}}]));
 const guild={id:g,channels:{create:async p=>{created++;const c={id:'666666666666666666',type:0,topic:p.topic,parentId:p.parent,name:p.name,permissionOverwrites:{cache:cacheFor(p.permissionOverwrites),set:async p=>{c.permissionOverwrites.cache=cacheFor(p);return c}},setName:async n=>c.name=n,messages:{fetch:async arg=>typeof arg==='string'?msg:new Map(msg?[[msg.id,msg]]:[])},send:async()=>{sends++;return msg={id:'1',author:{id:bot},embeds:[],pinned:false,edit:async()=>edits++,pin:async()=>{pins++;msg.pinned=true}}}};return c}}};
 await mod.reconcile(guild,channels,bot,base);assert.equal(created,1);assert.equal(sends,1);assert.equal(pins,1);
 await mod.reconcile(guild,channels,bot,base);assert.equal(created,1);assert.equal(sends,1);assert.equal(edits,0);
 const updated={...base,members:[{discordId:leader}],updated:2};await mod.reconcile(guild,channels,bot,updated);assert.equal(edits,1);assert.ok(!channels.values().next().value.permissionOverwrites.cache.has(other));
 await mod.archive(guild,channels,bot,id);assert.ok(!channels.values().next().value.permissionOverwrites.cache.has(leader));assert.equal(channels.size,1);assert.equal(edits,2);
});

test('recognized Admin role sees all and may manage, normal members do not gain permissions',()=>{
 const admin='777777777777777777',roles=new Map([[admin,{id:admin,name:'Admin 🚨',managed:false}],[g,{id:g,name:'@everyone'}]]);
 assert.equal(mod.defaultAdmin(roles,g).id,admin);
 assert.equal(mod.defaultAdmin(new Map([...roles,['888888888888888888',{id:'888888888888888888',name:'Admin🚨'}]]),g),null);
 const c=mod.validateConfig({roles:[{id:admin,write:true,manage:true}],membersCanWrite:true,membersCanAttach:false},roles,g);
 const p=mod.overwrites(g,bot,base,c);
 assert.ok(p.find(x=>x.id===admin).allow.includes(flags.ManageRoles));
 assert.equal(p.find(x=>x.id===admin).type,0);
 assert.ok(!p.find(x=>x.id===leader).allow.includes(flags.ManageRoles));
 assert.ok(!p.find(x=>x.id===leader).allow.includes(flags.AttachFiles));
 assert.throws(()=>mod.validateConfig({roles:[{id:g,write:true,manage:true}],membersCanWrite:true,membersCanAttach:true},roles,g));
 const readOnly=mod.overwrites(g,bot,base,{...c,roles:[{id:admin,write:false,manage:false}]});
 assert.deepEqual(readOnly.find(x=>x.id===admin).allow,[flags.ViewChannel,flags.ReadMessageHistory]);
});

test('single private fiche includes independent coordinates for every map',()=>{const p=mod.payload({...base,locations:[{map:'ASTRAEOS',baseLat:45,baseLon:70},{map:'RAGNAROK',outLat:11,outLon:22},{map:'DRAGONTOPIA'}]});assert.match(p.embeds[0].description,/ASTRAEOS[\s\S]*45 \/ 70[\s\S]*RAGNAROK[\s\S]*11 \/ 22[\s\S]*DRAGONTOPIA/);assert.match(p.components[0].components[0].custom_id,/tribe-edit/)});
