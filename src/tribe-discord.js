const {PermissionFlagsBits:P,PermissionsBitField,ChannelType}=require('discord.js');
const db=require('./db');
const {fail}=require('./errors');
const CATEGORY='1439283063312875622';
const PREFIX='cmd_tribe_discord:';
const MARK='CMD-TRIBE:';
const validId=s=>typeof s==='string'&&/^\d{15,22}$/.test(s);
const validTribe=s=>typeof s==='string'&&/^[0-9a-f-]{36}$/.test(s);
const safe=s=>String(s??'').replace(/[\\`*_~|<>@]/g,'').trim();
const nameFor=r=>('tribu-'+safe(r.name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65)).slice(0,100);
const marker=id=>MARK+id;
const memberFlags=[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles,P.EmbedLinks];
const readFlags=[P.ViewChannel,P.ReadMessageHistory];
const manageFlags=[P.ManageRoles];
const botManagement=[P.ManageChannels,P.ManageRoles,P.ManageMessages];
const restrictedFlags=[...botManagement,P.ManageWebhooks,P.CreatePublicThreads,P.CreatePrivateThreads];
const defaults=()=>({roles:[],membersCanWrite:true,membersCanAttach:true});
const configKey=guild=>'cmd_tribe_permissions:'+guild;
const eligible=(r,guild)=>r&&r.id!==guild&&!r.managed;
const normalize=s=>String(s||'').normalize('NFKC').replace(/[\s\uFE0F]/g,'').toLowerCase();
function defaultAdmin(roles,guild){
 const decorated=[...roles.values()].filter(r=>eligible(r,guild)&&normalize(r.name)==='admin🚨');
 if(decorated.length===1)return decorated[0];if(decorated.length>1)return null;
 const plain=[...roles.values()].filter(r=>eligible(r,guild)&&normalize(r.name)==='admin');
 return plain.length===1?plain[0]:null;
}
function validateConfig(config,roles,guild){
 if(!config||!Array.isArray(config.roles)||config.roles.length>20||typeof config.membersCanWrite!=='boolean'||typeof config.membersCanAttach!=='boolean')fail('invalid',400);
 const seen=new Set(),out=[];
 for(const x of config.roles){if(!validId(x?.id)||!eligible(roles.get(x.id),guild)||seen.has(x.id)||typeof x.write!=='boolean'||typeof x.manage!=='boolean')fail('invalid',400);seen.add(x.id);out.push({id:x.id,write:x.write,manage:x.manage})}
 return {roles:out,membersCanWrite:config.membersCanWrite,membersCanAttach:config.membersCanAttach};
}
async function configFor(guild,roles){
 const row=await db.one('SELECT value FROM ark_system WHERE key=$1',[configKey(guild)]);
 if(row){const c=JSON.parse(row.value);return {...defaults(),...c,roles:(c.roles||[]).filter(r=>eligible(roles.get(r.id),guild))}}
 const role=defaultAdmin(roles,guild),config=defaults();
 if(role){config.roles=[{id:role.id,write:true,manage:true}];await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[configKey(guild),JSON.stringify(config)]);console.log('CMD Tribe default admin role configured '+role.id)}
 return config;
}
async function saveConfig(guild,roles,body){
 const config=validateConfig(body,roles,guild);
 await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[configKey(guild),JSON.stringify(config)]);
 return config;
}
function overwrites(guild,bot,tribe,config=defaults()){
 const ids=new Set((tribe?.members||[]).map(m=>m.discordId).filter(validId));
 if(validId(tribe?.leader))ids.add(tribe.leader);ids.delete(guild);ids.delete(bot);
 const members=[...readFlags,...(config.membersCanWrite?[P.SendMessages]:[]),...(config.membersCanWrite&&config.membersCanAttach?[P.AttachFiles,P.EmbedLinks]:[])];
 const staff=(config.roles||[]).filter(r=>validId(r.id)&&r.id!==guild&&r.id!==bot).map(r=>({id:r.id,type:0,allow:[...readFlags,...(r.write?[P.SendMessages,P.AttachFiles,P.EmbedLinks]:[]),...(r.manage?manageFlags:[])]}));
 return [{id:guild,type:0,deny:[...memberFlags,...restrictedFlags]},{id:bot,type:1,allow:[...memberFlags,...botManagement]},...staff,...[...ids].sort().map(id=>({id,type:1,allow:members}))];
}
function matches(channel,expected){
 const cache=channel.permissionOverwrites.cache;if(cache.size!==expected.length)return false;
 return expected.every(x=>{const y=cache.get(x.id);return y&&y.type===x.type&&y.allow.bitfield===PermissionsBitField.resolve(x.allow||[])&&y.deny.bitfield===PermissionsBitField.resolve(x.deny||[])});
}
const coords=(lat,lon)=>lat==null||lon==null?'Non renseignées':String(lat)+' / '+String(lon);
function payload(r){
 const names=r.members.map(m=>'<@'+m.discordId+'> — '+(safe(m.playerName)||'Nom en jeu non renseigné')).join('\n');
 const locations=r.locations||['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].map(map=>map===r.map?{...r,map}:{map});
 const mapText=locations.map(x=>'**'+safe(x.map)+'**\n• Base principale : '+coords(x.baseLat,x.baseLon)+'\n• Avant-poste : '+coords(x.outLat,x.outLon)).join('\n\n');
 const p={embeds:[{title:'🛖 FICHE TRIBU — '+safe(r.name).slice(0,180),color:0x7357d6,description:['**Discord :** <@'+r.leader+'>','**Tribu :** '+safe(r.name),'**Chef :** <@'+r.leader+'>','**Nom des joueurs :**\n'+names.slice(0,1500),'**Maps et coordonnées :**\n'+mapText,'**On recrute :** '+(r.recruiting?'Oui':'Non'),'**En quelques mots :** '+(safe(r.description).slice(0,1000)||'Non renseigné')].join('\n\n'),footer:{text:'Fiche synchronisée avec CMD EXTINCTION ARK · '+r.id}}],allowedMentions:{parse:[]},components:[{type:1,components:[{type:2,style:1,custom_id:'cmd-market:tribe-edit:'+r.id,label:'Modifier la fiche'},{type:2,style:5,label:'Ajouter une capture / gérer',url:'https://cmd-ark-portail-production.up.railway.app/marche'}]}]};
 const image=String(r.image||'').match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);
 if(image){const file='base.'+image[1];p.files=[{attachment:Buffer.from(image[2],'base64'),name:file}];p.embeds[0].image={url:'attachment://'+file}}
 return p;
}
async function loadBinding(guild,id){const row=await db.one('SELECT value FROM ark_system WHERE key=$1',[PREFIX+guild+':'+id]);if(!row)return {};try{return JSON.parse(row.value)}catch{return {}}}
async function saveBinding(guild,id,value){await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[PREFIX+guild+':'+id,JSON.stringify(value)])}
async function findChannel(guild,channels,id,binding){
 const byMarker=[...channels.values()].filter(c=>c.type===ChannelType.GuildText&&c.topic===marker(id));
 // A duplicate is not safe to publish to; pause rather than guessing which is authoritative.
 if(byMarker.length>1)throw Error('duplicate channel marker');
 const existing=byMarker[0];if(binding.channel&&channels.has(binding.channel)&&existing?.id!==binding.channel)throw Error('channel marker mismatch');
 if(existing&&existing.parentId!==CATEGORY)throw Error('managed channel moved outside category');
 return existing;
}
async function reconcile(guild,channels,bot,r,config=defaults()){
 if(!validTribe(r.id)||!validId(r.leader)||!Array.isArray(r.members)||r.members.some(m=>!validId(m.discordId)))throw Error('invalid tribe');
 const binding=await loadBinding(guild.id,r.id),expected=overwrites(guild.id,bot,r,config);
 let channel=await findChannel(guild,channels,r.id,binding);
 if(!channel){channel=await guild.channels.create({name:nameFor(r),type:ChannelType.GuildText,parent:CATEGORY,topic:marker(r.id),permissionOverwrites:expected,reason:'Fiche tribu CMD'});channels.set(channel.id,channel)}
 // Permissions must be applied BEFORE any private information is sent.
 if(!matches(channel,expected)){channel=await channel.permissionOverwrites.set(expected,'Synchronisation membres tribu CMD');channels.set(channel.id,channel)}
 if(!matches(channel,expected))throw Error('unsafe permission state');
 if(channel.name!==nameFor(r))await channel.setName(nameFor(r),'Nom de tribu CMD');
 let msg;
 if(binding.message&&binding.channel===channel.id){try{msg=await channel.messages.fetch(binding.message)}catch(e){if(Number(e.code)!==10008)throw e}}
 if(!msg){const recent=await channel.messages.fetch({limit:50});msg=[...recent.values()].find(m=>m.author.id===bot&&m.embeds.some(e=>e.footer?.text?.endsWith('· '+r.id)))}
 if(msg&&msg.author.id!==bot)throw Error('invalid message owner');
 if(!msg)msg=await channel.send(payload(r));
 else if(binding.updated!==r.updated||binding.archived||binding.message!==msg.id||binding.renderVersion!==2)await msg.edit({...payload(r),attachments:[]});
 if(!msg.pinned){try{await msg.pin()}catch(e){console.warn('CMD Tribe pin unavailable',e.code||e.name)}}
 await saveBinding(guild.id,r.id,{channel:channel.id,message:msg.id,updated:r.updated,archived:false,renderVersion:2});return channel.id;
}
async function archive(guild,channels,bot,id,config=defaults()){
 const binding=await loadBinding(guild.id,id);const channel=await findChannel(guild,channels,id,binding);if(!channel)return;
 const expected=overwrites(guild.id,bot,null,config);
 let c=channel;if(!matches(c,expected))c=await c.permissionOverwrites.set(expected,'Fiche supprimée : accès membres révoqués');
 if(!matches(c,expected))throw Error('unsafe archive permission state');
 if(binding.message){try{const m=await c.messages.fetch(binding.message);if(m.author.id===bot)await m.edit({content:'Fiche tribu supprimée. Salon archivé pour les administrateurs.',embeds:[],attachments:[],components:[],allowedMentions:{parse:[]}})}catch(e){if(Number(e.code)!==10008)throw e}}
 if(!binding.archived)await saveBinding(guild.id,id,{...binding,archived:true});
}
let running=false;
async function sync(client,request){
 if(running||!client?.isReady())return;running=true;
 try{
  const category=await client.channels.fetch(CATEGORY);
  const configured=String(process.env.RCON_GUILD_ID||process.env.CMD_SEASON_GUILD_ID||'');
  if(category?.type!==ChannelType.GuildCategory||category.guildId!==configured){console.warn('CMD Tribe category missing or guild mismatch');return}
  const guild=category.guild,bot=client.user.id;
  const perms=category.permissionsFor(client.user);if(!perms?.has(P.ViewChannel)||!perms.has(P.ManageChannels)||!perms.has(P.ManageRoles)){console.warn('CMD Tribe category missing required permissions');return}
  const roles=await guild.roles.fetch(),config=await configFor(guild.id,roles);
  const channels=await guild.channels.fetch(),found=new Set();let cursor='',n=0,failed=0;
  do{
   const result=await request('tribe',bot,{op:'discord-sync-index',cursor},{admin:true});
   const data=result.data;if(result.status!==200||data?.kind!=='tribeSyncIndex'||!Array.isArray(data.items))throw Error('tribe index unavailable');
   for(const row of data.items){
    if(!validTribe(row.id)||found.has(row.id))throw Error('invalid tribe index');
    found.add(row.id);
    try{const detail=await request('tribe',bot,{op:'discord-sync-get',id:row.id},{admin:true});if(detail.status!==200||detail.data?.kind!=='tribe')throw Error('tribe detail unavailable');await reconcile(guild,channels,bot,detail.data.item,config);n++}
    catch(e){failed++;console.warn('CMD Tribe reconciliation failed',e.code||e.name)}
   }
   if(data.next&&(!validTribe(data.next)||data.next<=cursor))throw Error('invalid tribe cursor');
   cursor=data.next||'';
  }while(cursor);
  const pre=PREFIX+guild.id+':';const stored=await db.all('SELECT key FROM ark_system WHERE key LIKE $1',[pre+'%']);
  for(const row of stored){const id=row.key.slice(pre.length);if(!validTribe(id)||found.has(id))continue;
   try{const detail=await request('tribe',bot,{op:'discord-sync-get',id},{admin:true});if(detail.status===404)await archive(guild,channels,bot,id,config);else if(detail.status===200&&detail.data?.kind==='tribe')await reconcile(guild,channels,bot,detail.data.item,config);else throw Error('deletion not confirmed')}
   catch(e){failed++;console.warn('CMD Tribe archive failed',e.code||e.name)}
  }
  console.log('CMD Tribe sync category='+CATEGORY+' reconciled='+n+' failed='+failed+' adminRoles='+config.roles.length);
 }catch(e){console.warn('CMD Tribe sync unavailable',e.code||e.name)}finally{running=false}
}
module.exports={sync,overwrites,nameFor,payload,reconcile,archive,matches,defaultAdmin,configFor,saveConfig,validateConfig};
