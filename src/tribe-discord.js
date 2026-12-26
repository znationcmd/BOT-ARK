const {PermissionFlagsBits:P,PermissionsBitField,ChannelType}=require('discord.js');
const db=require('./db');
const CATEGORY='1439283063312875622';
const PREFIX='cmd_tribe_discord:';
const MARK='CMD-TRIBE:';
const validId=s=>typeof s==='string'&&/^\d{15,22}$/.test(s);
const validTribe=s=>typeof s==='string'&&/^[0-9a-f-]{36}$/.test(s);
const safe=s=>String(s??'').replace(/[\\`*_~|<>@]/g,'').trim();
const nameFor=r=>('tribu-'+safe(r.name).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase().replace(/[^a-z0-9]+/g,'-').replace(/^-|-$/g,'').slice(0,65)+'-'+String(r.map).toLowerCase()).slice(0,100);
const marker=id=>MARK+id;
const memberFlags=[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.AttachFiles,P.EmbedLinks];
const restrictedFlags=[P.ManageChannels,P.ManageRoles,P.ManageWebhooks,P.CreatePublicThreads,P.CreatePrivateThreads];
function overwrites(guild,bot,tribe){
 const ids=new Set((tribe?.members||[]).map(m=>m.discordId).filter(validId));
 if(validId(tribe?.leader))ids.add(tribe.leader);ids.delete(guild);ids.delete(bot);
 return [{id:guild,type:0,deny:[P.ViewChannel]},{id:bot,type:1,allow:[...memberFlags,P.ManageMessages,P.ManageChannels,P.ManageRoles]},...[...ids].sort().map(id=>({id,type:1,allow:memberFlags,deny:restrictedFlags}))];
}
function matches(channel,expected){
 const cache=channel.permissionOverwrites.cache;if(cache.size!==expected.length)return false;
 return expected.every(x=>{const y=cache.get(x.id);return y&&y.type===x.type&&y.allow.bitfield===PermissionsBitField.resolve(x.allow||[])&&y.deny.bitfield===PermissionsBitField.resolve(x.deny||[])});
}
const coords=(lat,lon)=>lat==null||lon==null?'Non renseignées':String(lat)+' / '+String(lon);
function payload(r){
 const names=r.members.map(m=>'<@'+m.discordId+'> — '+(safe(m.playerName)||'Nom en jeu non renseigné')).join('\n');
 const p={embeds:[{title:'🛖 FICHE TRIBU — '+safe(r.name).slice(0,180),color:0x7357d6,description:['**Discord :** <@'+r.leader+'>','**Tribu :** '+safe(r.name),'**Chef :** <@'+r.leader+'>','**Nom des joueurs :**\n'+names.slice(0,1500),'**Carte :** '+safe(r.map),'**Base principale :** '+coords(r.baseLat,r.baseLon),'**Avant-poste :** '+coords(r.outLat,r.outLon),'**On recrute :** '+(r.recruiting?'Oui':'Non'),'**En quelques mots :** '+(safe(r.description).slice(0,1000)||'Non renseigné')].join('\n\n'),footer:{text:'Fiche synchronisée avec CMD EXTINCTION ARK · '+r.id}}],allowedMentions:{parse:[]}};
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
async function reconcile(guild,channels,bot,r){
 if(!validTribe(r.id)||!validId(r.leader)||!Array.isArray(r.members)||r.members.some(m=>!validId(m.discordId)))throw Error('invalid tribe');
 const binding=await loadBinding(guild.id,r.id),expected=overwrites(guild.id,bot,r);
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
 else if(binding.updated!==r.updated||binding.archived||binding.message!==msg.id)await msg.edit({...payload(r),attachments:[]});
 if(!msg.pinned){try{await msg.pin()}catch(e){console.warn('CMD Tribe pin unavailable',e.code||e.name)}}
 await saveBinding(guild.id,r.id,{channel:channel.id,message:msg.id,updated:r.updated,archived:false});return channel.id;
}
async function archive(guild,channels,bot,id){
 const binding=await loadBinding(guild.id,id);const channel=await findChannel(guild,channels,id,binding);if(!channel)return;
 const expected=overwrites(guild.id,bot,null);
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
  const channels=await guild.channels.fetch(),found=new Set();let cursor='',n=0,failed=0;
  do{
   const result=await request('tribe',bot,{op:'discord-sync-index',cursor},{admin:true});
   const data=result.data;if(result.status!==200||data?.kind!=='tribeSyncIndex'||!Array.isArray(data.items))throw Error('tribe index unavailable');
   for(const row of data.items){
    if(!validTribe(row.id)||found.has(row.id))throw Error('invalid tribe index');
    found.add(row.id);
    try{const detail=await request('tribe',bot,{op:'discord-sync-get',id:row.id},{admin:true});if(detail.status!==200||detail.data?.kind!=='tribe')throw Error('tribe detail unavailable');await reconcile(guild,channels,bot,detail.data.item);n++}
    catch(e){failed++;console.warn('CMD Tribe reconciliation failed',e.code||e.name)}
   }
   if(data.next&&(!validTribe(data.next)||data.next<=cursor))throw Error('invalid tribe cursor');
   cursor=data.next||'';
  }while(cursor);
  const pre=PREFIX+guild.id+':';const stored=await db.all('SELECT key FROM ark_system WHERE key LIKE $1',[pre+'%']);
  for(const row of stored){const id=row.key.slice(pre.length);if(!validTribe(id)||found.has(id))continue;
   try{const detail=await request('tribe',bot,{op:'discord-sync-get',id},{admin:true});if(detail.status===404)await archive(guild,channels,bot,id);else if(detail.status===200&&detail.data?.kind==='tribe')await reconcile(guild,channels,bot,detail.data.item);else throw Error('deletion not confirmed')}
   catch(e){failed++;console.warn('CMD Tribe archive failed',e.code||e.name)}
  }
  console.log('CMD Tribe sync category='+CATEGORY+' reconciled='+n+' failed='+failed);
 }catch(e){console.warn('CMD Tribe sync unavailable',e.code||e.name)}finally{running=false}
}
module.exports={sync,overwrites,nameFor,payload,reconcile,archive,matches};
