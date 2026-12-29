const {Client,GatewayIntentBits,PermissionFlagsBits:P,ChannelType,REST,Routes,SlashCommandBuilder,MessageFlags,Partials}=require('discord.js');
const db=require('./db'),s=require('./service'),vault=require('./crypto');
const {t}=require('../public/locales');
const {fail}=require('./errors');
const discordTools=require('./discord-tools');
const modules=require('./modules');
const coffre=require('./coffre-discord');
const cmdMarket=require('./cmd-market');
const extinctionDuel=require('./extinction-duel');
const extinctionCasino=require('./extinction-casino');
const extinctionGiveaway=require('./extinction-giveaway');
const extinctionLottery=require('./extinction-lottery');
const passwordPanel=require('./join-password-panel');
const whitelistPanel=require('./whitelist');
const rulesPanel=require('./rules-panel');
const birthdayPanel=require('./birthday-panel');
const voteRotation=require('./vote-rotation');
const jokesRotation=require('./jokes-rotation');
const riddlesRotation=require('./riddles-rotation');
const tribeDiscord=require('./tribe-discord');
const passPanels=require('./pass-panels');
let stopMapXP=()=>{},stopCommonCycle=()=>{},stopVoiceXP=()=>{},stopBirthdays=()=>{},stopVotes=()=>{},stopJokes=()=>{},stopRiddles=()=>{};
let client=null,applicationId='',lastError=null,connecting=false;
const langFrom=locale=>({fr:'fr',de:'de',it:'it',ru:'ru','es-ES':'es','es-419':'es'}[locale]||'en');
const commandLocales={fr:'fr','en-US':'en','en-GB':'en',de:'de','es-ES':'es',it:'it',ru:'ru'};
function desc(builder,key){builder.setDescription(t('fr',key).slice(0,100)).setDescriptionLocalizations(Object.fromEntries(Object.entries(commandLocales).map(([k,l])=>[k,t(l,key).slice(0,100)])));return builder}
function commands(){const b=name=>new SlashCommandBuilder().setName(name).setDMPermission(false);return[
 desc(b('dashboard'),'connectDiscord'),desc(b('quetes'),'quests'),desc(b('pass'),'pass'),desc(b('classement'),'leaderboard'),desc(b('ia'),'assistant'),desc(b('aide'),'guide'),desc(b('saison'),'seasonCurrent'),
 desc(b('quete'),'submitProof').addIntegerOption(o=>desc(o.setName('id').setRequired(true),'quests')).addStringOption(o=>desc(o.setName('preuve').setRequired(true).setMaxLength(2000),'proof')),
 b('lier').setDescription('Associer un personnage ARK connecté à ton compte Discord')
 .addStringOption(o=>o.setName('carte').setDescription('Carte actuelle').setRequired(true).addChoices({name:'Dragontopia',value:'DRAGONTOPIA'},{name:'Astraeos',value:'ASTRAEOS'},{name:'Ragnarok',value:'RAGNAROK'}))
 .addStringOption(o=>o.setName('plateforme').setDescription('Plateforme de jeu').setRequired(true).addChoices({name:'PSN',value:'PlayStation'},{name:'Xbox',value:'Xbox'},{name:'Steam',value:'PC'}))
 .addStringOption(o=>o.setName('nom').setDescription('Nom exact dans la liste des joueurs connectés').setRequired(true).setMaxLength(100)),
 b('confirmerark').setDescription('Valider la liaison avec le code reçu en jeu')
 .addStringOption(o=>o.setName('code').setDescription('Code personnel à 8 chiffres').setRequired(true).setMinLength(8).setMaxLength(8)),
 desc(b('recompense'),'claim').addIntegerOption(o=>desc(o.setName('id').setRequired(true),'newReward')),
 desc(b('profil'),'players').addStringOption(o=>desc(o.setName('identifiant').setRequired(true).setMaxLength(100),'gameId')).addStringOption(o=>desc(o.setName('plateforme').setRequired(true),'platform').addChoices({name:'PC',value:'PC'},{name:'Xbox',value:'Xbox'},{name:'PlayStation',value:'PlayStation'})),
 desc(b('ticket'),'newTicket').addStringOption(o=>desc(o.setName('sujet').setRequired(true).setMaxLength(150),'subject')),
 desc(b('fermer'),'close').addIntegerOption(o=>desc(o.setName('id').setRequired(true),'tickets'))
 ].concat(discordTools.commands(),modules.commands(),coffre.commands(),cmdMarket.commands(),extinctionDuel.commands(),extinctionCasino.commands(),extinctionLottery.commands(),extinctionGiveaway.commands()).map(c=>c.toJSON()).concat(birthdayPanel.command())}
function status(){return {ready:Boolean(client?.isReady()),applicationId,username:client?.user?.username||null,guilds:client?.guilds.cache.size||0,error:lastError,connecting,inviteUrl:applicationId?`https://discord.com/oauth2/authorize?client_id=${applicationId}&permissions=268454928&integration_type=0&scope=bot+applications.commands`:null}}
const discordChannelTypes={text:ChannelType.GuildText,voice:ChannelType.GuildVoice,category:ChannelType.GuildCategory,announcement:ChannelType.GuildAnnouncement,forum:ChannelType.GuildForum};
const channelTypeLabel=t=>Object.entries(discordChannelTypes).find(([,v])=>v===t)?.[0]||String(t);
async function adminGuild(id){if(!client?.isReady())fail('botNotReady',503);const g=await client.guilds.fetch(String(id));if(!g)fail('notFound',404);return g}
function permissionObject(allow=[],deny=[]){const out={};for(const name of allow){if(!(name in P))fail('invalidInput',400);out[name]=true}for(const name of deny){if(!(name in P))fail('invalidInput',400);out[name]=false}return out}
async function tribePermissions(guildId,user,owner,body){
 const configured=String(process.env.RCON_GUILD_ID||process.env.CMD_SEASON_GUILD_ID||'');
 if(!configured||guildId!==configured)fail('forbidden',403);
 const g=await adminGuild(guildId),roles=await g.roles.fetch(),config=await tribeDiscord.configFor(g.id,roles);
 if(!owner){const m=await g.members.fetch({user:String(user),force:true}).catch(()=>null);
  if(!m||!(isManager(g,m)||config.roles.some(r=>r.manage&&m.roles.cache.has(r.id))))fail('forbidden',403)}
 const result=body===undefined?config:await tribeDiscord.saveConfig(g.id,roles,body);
 if(body!==undefined)tribeDiscord.sync(client,cmdMarket.request).catch(()=>{});
 return {categoryId:'1439283063312875622',config:result,roles:[...roles.values()].filter(r=>r.id!==g.id&&!r.managed).map(r=>({id:r.id,name:r.name,color:r.hexColor,position:r.position})).sort((a,b)=>b.position-a.position)};
}
async function adminGuilds(){if(!client?.isReady())return[];return [...client.guilds.cache.values()].map(g=>({id:g.id,name:g.name,icon:g.iconURL({extension:'webp',size:128})||null,memberCount:g.memberCount||0})).sort((a,b)=>a.name.localeCompare(b.name,'fr'))}

function adminSerializeMessage(m){
 return {
  id:String(m.id),channelId:String(m.channelId||''),guildId:m.guildId?String(m.guildId):null,
  content:String(m.content||''),timestamp:m.createdAt?.toISOString?.()||null,editedTimestamp:m.editedAt?.toISOString?.()||null,
  author:{id:String(m.author?.id||''),username:String(m.member?.displayName||m.author?.globalName||m.author?.username||'Utilisateur'),tag:String(m.author?.username||''),bot:Boolean(m.author?.bot),avatar:m.author?.displayAvatarURL?.({extension:'webp',size:128})||null},
  attachments:[...(m.attachments?.values?.()||[])].map(a=>({id:String(a.id),filename:a.name||a.filename||'fichier',url:a.url,proxyUrl:a.proxyURL||null,contentType:a.contentType||null,size:Number(a.size||0),width:a.width??null,height:a.height??null,description:a.description||null})),
  embeds:(m.embeds||[]).map(e=>e.toJSON?e.toJSON():e),
  stickers:[...(m.stickers?.values?.()||[])].map(st=>({id:String(st.id),name:st.name,formatType:st.format})),
  reactions:[...(m.reactions?.cache?.values?.()||[])].map(r=>({count:Number(r.count||0),me:Boolean(r.me),emoji:{id:r.emoji?.id||null,name:r.emoji?.name||null,animated:Boolean(r.emoji?.animated)}})),
  mentions:[...(m.mentions?.users?.values?.()||[])].map(u=>({id:String(u.id),username:String(u.globalName||u.username||'Utilisateur'),avatar:u.displayAvatarURL?.({extension:'webp',size:128})||null})),
  mentionRoles:[...(m.mentions?.roles?.keys?.()||[])].map(String),pinned:Boolean(m.pinned),tts:Boolean(m.tts),type:Number(m.type||0),
  reference:m.reference?{messageId:m.reference.messageId||null,channelId:m.reference.channelId||null,guildId:m.reference.guildId||null}:null,
  contentIntentEnabled:process.env.DISCORD_MESSAGE_CONTENT==='true'
 };
}
async function adminMessages(guildId,channelId,before,limit=100){
 const g=await adminGuild(guildId),ch=await g.channels.fetch(String(channelId||''));
 if(!ch||String(ch.guildId||'')!==String(g.id)||!ch.isTextBased?.()||!ch.messages)fail('notFound',404);
 const n=Math.max(1,Math.min(100,Number(limit)||100)),opts={limit:n};if(before&&/^\d{15,22}$/.test(String(before)))opts.before=String(before);
 const rows=await ch.messages.fetch(opts),arr=[...rows.values()];
 return {channel:{id:ch.id,name:ch.name||ch.id,type:channelTypeLabel(ch.type),topic:'topic'in ch?(ch.topic||null):null,parentId:ch.parentId||null},messages:arr.map(adminSerializeMessage),hasMore:arr.length===n,nextBefore:arr.length?arr[arr.length-1].id:null,contentIntentEnabled:process.env.DISCORD_MESSAGE_CONTENT==='true'};
}

function adminSerializeWebhook(w){
 const owner=w.owner||w.user||null;
 return {id:String(w.id),guildId:w.guildId?String(w.guildId):null,channelId:w.channelId?String(w.channelId):null,name:String(w.name||'Webhook'),avatar:w.avatarURL?.({extension:'webp',size:128})||null,type:Number(w.type||1),creator:owner?{id:String(owner.id||''),username:String(owner.globalName||owner.username||owner.tag||'Discord')}:null};
}
async function adminWebhooks(guildId){
 const g=await adminGuild(guildId),rows=await g.fetchWebhooks();
 return {guildId:g.id,webhooks:[...rows.values()].map(adminSerializeWebhook).sort((a,b)=>a.name.localeCompare(b.name,'fr'))};
}

function adminPlain(v){try{return JSON.parse(JSON.stringify(v,(k,x)=>typeof x==='bigint'?x.toString():x))}catch{return null}}
function adminIntegrationRow(i){
 const app=i.application||null,user=i.user||null;
 return {id:String(i.id||''),name:String(i.name||''),type:String(i.type||''),enabled:i.enabled!==false,roleId:i.role?.id||i.roleId||null,
  user:user?{id:String(user.id||''),username:String(user.globalName||user.username||user.tag||'Utilisateur'),bot:Boolean(user.bot)}:null,
  application:app?{id:String(app.id||''),name:String(app.name||''),bot:app.bot?{id:String(app.bot.id||''),username:String(app.bot.username||''),avatar:app.bot.displayAvatarURL?.({extension:'webp',size:128})||null}:null}:null,
  scopes:Array.isArray(i.scopes)?i.scopes:[]};
}
async function adminExtras(guildId){
 const g=await adminGuild(guildId);await g.fetch().catch(()=>{});
 const errors={};const take=async(name,fn,fallback)=>{try{return await fn()}catch(e){errors[name]=e.message;return fallback}};
 const integrations=await take('integrations',async()=>[...(await g.fetchIntegrations()).values()].map(adminIntegrationRow),[]);
 const botIds=[...new Set(integrations.flatMap(i=>[i.user?.bot&&i.user?.id,i.application?.bot?.id]).filter(Boolean).map(String))],bots=[];
 for(const id of botIds){const m=await g.members.fetch(id).catch(()=>null);if(!m)continue;bots.push({id:String(id),username:String(m.user?.globalName||m.user?.username||id),avatar:m.user?.displayAvatarURL?.({extension:'webp',size:128})||null,nickname:m.nickname||null,roles:[...m.roles.cache.values()].map(r=>({id:String(r.id),name:r.name,position:r.position})),permissions:m.permissions?.bitfield?.toString?.()||null})}
 const autoModeration=await take('autoModeration',async()=>[...(await g.autoModerationRules.fetch()).values()].map(x=>adminPlain(x.toJSON?x.toJSON():x)),[]);
 const scheduledEvents=await take('scheduledEvents',async()=>[...(await g.scheduledEvents.fetch()).values()].map(x=>adminPlain(x.toJSON?x.toJSON():x)),[]);
 const emojis=await take('emojis',async()=>[...(await g.emojis.fetch()).values()].map(e=>({id:String(e.id),name:e.name,animated:Boolean(e.animated),url:e.imageURL?.({extension:e.animated?'gif':'webp',size:128})||null})),[]);
 const stickers=await take('stickers',async()=>[...(await g.stickers.fetch()).values()].map(st=>({id:String(st.id),name:st.name,description:st.description||null,tags:st.tags||null,format:Number(st.format),url:st.url||null})),[]);
 let threads=[];try{const active=await g.channels.fetchActiveThreads();threads=[...active.threads.values()].map(t=>({id:String(t.id),name:String(t.name||t.id),type:'thread',typeId:t.type,parentId:t.parentId||null,ownerId:t.ownerId||null,archived:Boolean(t.archived),locked:Boolean(t.locked),autoArchiveDuration:t.autoArchiveDuration??null,createdTimestamp:t.createdTimestamp||null,archiveTimestamp:t.archiveTimestamp||null}))}catch(e){errors.threads=e.message}
 return {guild:{id:g.id,name:g.name,description:g.description||null,icon:g.iconURL({extension:'webp',size:256})||null,banner:g.bannerURL?.({extension:'webp',size:1024})||null,splash:g.splashURL?.({extension:'webp',size:1024})||null,ownerId:g.ownerId||null,memberCount:g.memberCount||0,verificationLevel:Number(g.verificationLevel||0),preferredLocale:g.preferredLocale||null,premiumTier:Number(g.premiumTier||0),features:[...(g.features||[])]},integrations,bots,autoModeration,scheduledEvents,emojis,stickers,threads,errors};
}

async function adminStructure(id){
 const g=await adminGuild(id);await g.channels.fetch();await g.roles.fetch();const me=await g.members.fetchMe().catch(()=>null);
 return {id:g.id,name:g.name,icon:g.iconURL({extension:'webp',size:128})||null,memberCount:g.memberCount||0,bot:{id:client.user?.id||null,name:client.user?.username||null,highestRolePosition:me?.roles?.highest?.position??null},channels:[...g.channels.cache.values()].map(ch=>({id:ch.id,name:ch.name,type:channelTypeLabel(ch.type),typeId:ch.type,parentId:ch.parentId||null,position:ch.rawPosition??ch.position??0,topic:'topic'in ch?(ch.topic||null):null})).sort((a,b)=>a.position-b.position||a.name.localeCompare(b.name,'fr')),roles:[...g.roles.cache.values()].map(r=>({id:r.id,name:r.name,color:r.hexColor,position:r.position,hoist:r.hoist,mentionable:r.mentionable,managed:r.managed,permissions:r.permissions.bitfield.toString(),everyone:r.id===g.id})).sort((a,b)=>b.position-a.position)};
}
async function adminAction(body){
 const g=await adminGuild(body.guildId),action=String(body.action||'');
 if(action==='create_category'){const ch=await g.channels.create({name:String(body.name||'Nouvelle catégorie').slice(0,100),type:ChannelType.GuildCategory,position:Number.isFinite(Number(body.position))?Number(body.position):undefined,reason:'CMD Discord MCP'});return {ok:true,channel:{id:ch.id,name:ch.name,type:'category',position:ch.position}}}
 if(action==='create_channel'){const type=discordChannelTypes[String(body.type||'text')];if(type===undefined)fail('invalidInput',400);const ch=await g.channels.create({name:String(body.name||'nouveau-salon').slice(0,100),type,parent:body.parentId||undefined,topic:body.topic&&type===ChannelType.GuildText?String(body.topic).slice(0,1024):undefined,position:Number.isFinite(Number(body.position))?Number(body.position):undefined,reason:'CMD Discord MCP'});return {ok:true,channel:{id:ch.id,name:ch.name,type:channelTypeLabel(ch.type),parentId:ch.parentId||null,position:ch.position}}}
 if(action==='update_channel'){const ch=await g.channels.fetch(String(body.channelId||''));if(!ch)fail('notFound',404);const edit={reason:'CMD Discord MCP'};if(body.name!==undefined)edit.name=String(body.name).slice(0,100);if(body.parentId!==undefined)edit.parent=body.parentId||null;if(body.topic!==undefined&&'setTopic'in ch)edit.topic=body.topic?String(body.topic).slice(0,1024):null;await ch.edit(edit);if(body.position!==undefined)await ch.setPosition(Number(body.position),{reason:'CMD Discord MCP'});return {ok:true,channel:{id:ch.id,name:ch.name,parentId:ch.parentId||null,position:ch.position}}}
 if(action==='delete_channel'){const ch=await g.channels.fetch(String(body.channelId||''));if(!ch)fail('notFound',404);const result={id:ch.id,name:ch.name};await ch.delete('CMD Discord MCP');return {ok:true,deleted:result}}
 if(action==='create_role'){const opts={name:String(body.name||'Nouveau rôle').slice(0,100),hoist:Boolean(body.hoist),mentionable:Boolean(body.mentionable),reason:'CMD Discord MCP'};if(body.color)opts.color=String(body.color);if(body.permissions!==undefined)opts.permissions=BigInt(String(body.permissions));const role=await g.roles.create(opts);if(body.position!==undefined)await role.setPosition(Number(body.position),{reason:'CMD Discord MCP'});return {ok:true,role:{id:role.id,name:role.name,color:role.hexColor,position:role.position}}}
 if(action==='update_role'){const role=await g.roles.fetch(String(body.roleId||''));if(!role||role.id===g.id)fail('notFound',404);const opts={reason:'CMD Discord MCP'};if(body.name!==undefined)opts.name=String(body.name).slice(0,100);if(body.color!==undefined)opts.color=body.color?String(body.color):null;if(body.hoist!==undefined)opts.hoist=Boolean(body.hoist);if(body.mentionable!==undefined)opts.mentionable=Boolean(body.mentionable);if(body.permissions!==undefined)opts.permissions=BigInt(String(body.permissions));await role.edit(opts);if(body.position!==undefined)await role.setPosition(Number(body.position),{reason:'CMD Discord MCP'});return {ok:true,role:{id:role.id,name:role.name,color:role.hexColor,position:role.position}}}
 if(action==='delete_role'){const role=await g.roles.fetch(String(body.roleId||''));if(!role||role.id===g.id)fail('notFound',404);const result={id:role.id,name:role.name};await role.delete('CMD Discord MCP');return {ok:true,deleted:result}}
 if(action==='set_channel_permissions'){const ch=await g.channels.fetch(String(body.channelId||''));if(!ch)fail('notFound',404);const target=body.targetType==='member'?await g.members.fetch(String(body.targetId||'')):await g.roles.fetch(String(body.targetId||''));if(!target)fail('notFound',404);await ch.permissionOverwrites.edit(target,permissionObject(body.allow||[],body.deny||[]),{reason:'CMD Discord MCP'});return {ok:true,channelId:ch.id,targetId:String(body.targetId)}}
 if(action==='send_message'){const ch=await g.channels.fetch(String(body.channelId||''));if(!ch||String(ch.guildId||'')!==String(g.id)||!ch.isTextBased?.())fail('notFound',404);const content=String(body.content||'').trim().slice(0,2000);if(!content)fail('invalidInput',400);const options={content,allowedMentions:{parse:['users','roles'],repliedUser:false}};if(body.replyTo&&/^\d{15,22}$/.test(String(body.replyTo)))options.reply={messageReference:String(body.replyTo),failIfNotExists:false};const m=await ch.send(options);return {ok:true,message:adminSerializeMessage(m),sentAsBot:true}}
 fail('invalidInput',400);
}
function installedGuilds(){if(!client?.isReady())return [];return [...client.guilds.cache.values()].map(g=>({id:g.id,name:g.name,icon:g.iconURL({extension:'webp',size:128})||null,ownerId:g.ownerId,memberCount:g.memberCount||0,installed:true})).sort((a,b)=>a.name.localeCompare(b.name,'fr'))}
async function guildAccess(guildId,userId){
  if(!client?.isReady())return null;
  try{
    const guild=await client.guilds.fetch(guildId);
    const member=await guild.members.fetch(userId);
    return isManager(guild,member)?'admin':'player';
  }catch{return null}
}
async function accessibleGuilds(userId){
  if(!client?.isReady()||!userId)return[];
  const out=[];
  for(const guild of client.guilds.cache.values()){
    try{
      const member=await guild.members.fetch(userId);
      if(!isManager(guild,member))continue;
      out.push({id:guild.id,name:guild.name,icon:guild.iconURL({extension:'webp',size:128})||null,ownerId:guild.ownerId,memberCount:guild.memberCount||0,installed:true,manageable:true,owned:guild.ownerId===userId,role:'admin'});
    }catch{}
  }
  return out.sort((a,b)=>a.name.localeCompare(b.name,'fr'));
}
async function guildChannels(guildId){if(!client?.isReady())return[];const guild=await client.guilds.fetch(guildId);await guild.channels.fetch();return [...guild.channels.cache.values()].filter(ch=>[ChannelType.GuildText,ChannelType.GuildAnnouncement,ChannelType.GuildVoice,ChannelType.GuildCategory].includes(ch.type)).map(ch=>({id:ch.id,name:ch.name,type:ch.type,parentId:ch.parentId||null})).sort((a,b)=>a.type-b.type||a.name.localeCompare(b.name,'fr'))}
async function guildRoles(guildId){
 if(!client?.isReady())fail('botNotReady',503);
 const guild=await client.guilds.fetch(String(guildId));
 const botMember=await guild.members.fetchMe().catch(()=>null);
 await guild.roles.fetch();
 const canManage=Boolean(botMember?.permissions?.has(P.ManageRoles));
 return [...guild.roles.cache.values()]
  .filter(role=>role.id!==guild.id)
  .sort((a,b)=>b.position-a.position||a.name.localeCompare(b.name,'fr'))
  .map(role=>{
   const dangerous=[P.Administrator,P.ManageGuild,P.ManageRoles,P.BanMembers,P.KickMembers,P.ManageWebhooks,P.ModerateMembers];
   const privileged=dangerous.some(perm=>role.permissions.has(perm));
   const assignable=Boolean(canManage&&botMember&&role.position<botMember.roles.highest.position&&!role.managed&&!privileged);
   return {id:role.id,name:role.name,color:role.hexColor,mentionable:role.mentionable,assignable,managed:role.managed};
  });
}
function isManager(guild,member){return guild.ownerId===member.id||member.permissions.has(P.Administrator)||member.permissions.has(P.ManageGuild)}
async function verify(g,user,role){if(!client?.isReady())fail('botNotReady');const guild=await client.guilds.fetch(g);const member=await guild.members.fetch(user);if(role==='admin'&&!isManager(guild,member))fail('forbidden',403);return true}
async function createTicketChannel(ticket){if(!client?.isReady())return ticket;return db.tx(async()=>{ticket=await db.one('SELECT * FROM ark_tickets WHERE id=$1 FOR UPDATE',[ticket.id]);if(!ticket||ticket.channel_id||ticket.status!=='open')return ticket;const guild=await client.guilds.fetch(ticket.guild_id);const config=(await db.one('SELECT config FROM ark_guilds WHERE id=$1',[ticket.guild_id]))?.config||{};
 const overwrites=[{id:guild.id,deny:[P.ViewChannel]},{id:client.user.id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.ManageChannels]},{id:ticket.user_id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory]}];
 if(config.staff_role_id)overwrites.push({id:config.staff_role_id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory]});
 const channel=await guild.channels.create({name:'ticket-'+ticket.id,type:ChannelType.GuildText,parent:config.ticket_category_id||undefined,permissionOverwrites:overwrites,reason:'BOT ARK ticket '+ticket.id});
 await db.query('UPDATE ark_tickets SET channel_id=$2 WHERE id=$1',[ticket.id,channel.id]);await channel.send(arkTicketWelcome(ticket));return {...ticket,channel_id:channel.id};});
}
async function closeTicketChannel(ticket){if(!client?.isReady()||!ticket.channel_id)return;const channel=await client.channels.fetch(ticket.channel_id);if(!channel)return;await channel.permissionOverwrites.edit(ticket.user_id,{SendMessages:false});await channel.setName('closed-'+ticket.id);}
async function mirrorMessage(ticket,name,body){if(!client?.isReady()||!ticket.channel_id)return;const channel=await client.channels.fetch(ticket.channel_id);await channel.send({content:`**${name.slice(0,100)}**\n${body}`.slice(0,2000),allowedMentions:{parse:[]}})}
async function deliverRole(claim){if(claim.reward.kind!=='role'||!client?.isReady())return false;const guild=await client.guilds.fetch(claim.guild_id);const role=await guild.roles.fetch(claim.reward.role_id);if(!role||role.managed||role.id===guild.id)fail('discordError');const member=await guild.members.fetch(claim.user_id);await member.roles.add(role);await s.deliverReward(claim.guild_id,'BOT ARK',claim.id);return true}
async function arkArchiveArt(t,a){try{const sharp=require('sharp');const path=require('node:path');const fs=require('node:fs');const fontfile=path.join(__dirname,'../public/noto-sans.ttf');if(!fs.existsSync(fontfile)){const response=await fetch('https://raw.githubusercontent.com/notofonts/noto-fonts/main/hinted/ttf/NotoSans/NotoSans-Regular.ttf',{signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Noto Sans unavailable');const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length<10000||bytes.readUInt32BE(0)!==65536)throw Error('Invalid font');fs.writeFileSync(fontfile,bytes);}const logo=await sharp(path.join(__dirname,'../public/logo.png')).resize(140,140,{fit:'contain',background:'#00000000'}).png().toBuffer();const esc=v=>String(v??'').replace(/[&<>]/g,x=>({'&':'&amp;','<':'&lt;','>':'&gt;'}[x])).replace(/[\x00-\x1f]/g,' ');const g=await client.guilds.fetch(t.guild_id);const name=async id=>{try{const m=await g.members.fetch(id);return m.displayName.normalize('NFKC').replace(/[^\p{Script=Latin}\p{Number} ._\-]/gu,'').trim()||m.user.username}catch{return id}};const fields=[['IDENTIFIANT',String(t.id)],['OUVERT PAR',await name(t.user_id)],['FERMÉ PAR',await name(a.closed_by)],['OUVERTURE',new Date(t.created_at||Date.now()).toLocaleString('fr-FR',{timeZone:'Europe/Paris'})],['SUJET',t.title],['MOTIF',a.reason]];const bg=Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="900" height="760"><defs><linearGradient id="b" x2="1" y2="1"><stop stop-color="#080c10"/><stop offset="1" stop-color="#16383c"/></linearGradient></defs><rect width="900" height="760" fill="url(#b)"/><rect x="14" y="14" width="872" height="732" rx="22" fill="none" stroke="#38bfc4" stroke-width="3"/><path d="M40 145H860" stroke="#38bfc4"/></svg>');const layers=[{input:logo,top:25,left:730}];async function line(v,size,color,top,width=810){const input=await sharp({text:{text:'<span foreground="'+color+'">'+esc(v)+'</span>',font:'Noto Sans '+size,fontfile,rgba:true,width,dpi:72}}).png().toBuffer();const fitted=await sharp(input).resize({width,height:Math.min(size*2,760-top),fit:'inside',withoutEnlargement:true}).png().toBuffer();layers.push({input:fitted,top,left:45});}await line('BOT ARK — CMD EXTINCTION',38,'#ffffff',35,650);await line('TICKET FERMÉ',32,'#55e4e6',90,650);for(let i=0;i<fields.length;i++){await line(fields[i][0],24,'#55e4e6',155+i*94);await line(String(fields[i][1]||'Non renseigné').slice(0,100),36,'#ffffff',185+i*94);}return {attachment:await sharp(bg).composite(layers).png().toBuffer(),name:'ticket-card.png'};}catch(e){console.warn('ARK ticket art',e.message);return null;}}
async function arkArchiveRender(t,a){const panel=arkArchivePanel(t,a),art=await arkArchiveArt(t,a);if(art){panel.embeds=[{color:0x38bfc4,image:{url:'attachment://ticket-card.png'}}];panel.files=[art];}return panel;}
function arkArchivePanel(t,a){return {embeds:[{title:'🔒 BOT ARK — TICKET FERMÉ',color:0x36d5db,thumbnail:{url:client.user.displayAvatarURL()},fields:[{name:'Identifiant',value:String(t.id)},{name:'Ouvert par',value:'<@'+t.user_id+'>'},{name:'Fermé par',value:'<@'+a.closed_by+'>'},{name:'Ouverture',value:new Date(t.created_at||Date.now()).toLocaleString('fr-FR',{timeZone:'Europe/Paris'})},{name:'Sujet',value:t.title},{name:'Motif',value:a.reason}]}],components:[{type:1,components:[['view','Voir la conversation',2],['reopen','Réouvrir',3],['reason','Modifier le motif',2],['download','Télécharger l’historique',2]].map(([k,label,style])=>({type:2,style,label,custom_id:'arkarchive:'+k+':'+t.id}))}],allowedMentions:{parse:[]}}}
async function arkArchiveAction(i){if(!i.customId?.startsWith('arkarchive:'))return false;if(!i.memberPermissions?.has(P.Administrator)||i.channelId!=='1413834879044419655'){await i.reply({content:'Admin uniquement.',flags:MessageFlags.Ephemeral});return true;}const [,action,id,p]=i.customId.split(':');if(action==='hide'){await i.deferUpdate();await i.deleteReply();return true;}if(action==='reason'){await i.showModal({custom_id:'arkarchive:edit:'+id,title:'Modifier le motif',components:[{type:1,components:[{type:4,custom_id:'reason',label:'Motif',style:2,required:false,max_length:500}]}]});return true;}if(action==='view'&&i.message?.flags?.has(64))await i.deferUpdate();else await i.deferReply({flags:MessageFlags.Ephemeral});try{const t=await db.one("SELECT * FROM ark_tickets WHERE guild_id=$1 AND id=$2",[i.guildId,id]);const a=await db.one("SELECT * FROM ark_ticket_archives WHERE guild_id=$1 AND ticket_id=$2",[i.guildId,id]);if(!t||!a)throw Error('Archive introuvable');const hide={type:2,style:4,label:'Fermer',custom_id:'arkarchive:hide'};if(action==='download'){const bytes=Buffer.from(JSON.stringify({ticket:t.id,subject:t.title,...a},null,2));if(bytes.length>7000000)throw Error('Archive trop volumineuse');await i.editReply({content:'Historique privé',files:[{attachment:bytes,name:'ticket-'+id+'.json'}],components:[{type:1,components:[hide]}]});}else if(action==='view'){const chunks=[];for(const m of a.transcript){const line=m.author+' — '+m.date+'\n'+m.content+'\n'+(m.attachments||[]).map(x=>'Pièce jointe : '+x.name).join('\n');for(let j=0;j<line.length;j+=1400)chunks.push(line.slice(j,j+1400));}const page=Math.max(0,Math.min(chunks.length-1,Number(p)||0));await i.editReply({embeds:[{title:'BOT ARK — Conversation',description:chunks[page]||'Historique vide',footer:{text:'Page '+(page+1)+' / '+Math.max(1,chunks.length)}}],components:[{type:1,components:[{type:2,style:2,label:'Précédent',custom_id:'arkarchive:view:'+id+':'+Math.max(0,page-1),disabled:page===0},{type:2,style:2,label:'Suivant',custom_id:'arkarchive:view:'+id+':'+(page+1),disabled:page>=chunks.length-1},hide]}],allowedMentions:{parse:[]}});}else if(action==='edit'){const reason=i.fields.getTextInputValue('reason')||'Aucun motif';await db.query('UPDATE ark_ticket_archives SET reason=$3 WHERE guild_id=$1 AND ticket_id=$2',[i.guildId,id,reason]);const msgs=await i.channel.messages.fetch({limit:100});const msg=msgs.find(m=>m.author.id===client.user.id&&m.components.some(r=>r.components.some(b=>b.customId==='arkarchive:view:'+id)));if(msg)await msg.edit({...await arkArchiveRender(t,{...a,reason}),attachments:[]});await i.editReply('Motif modifié.');}else if(action==='reopen'){if(t.status!=='closed')throw Error('Ticket déjà ouvert');const row=await s.openTicket(i.guildId,t.user_id,t.title);const opened=await createTicketChannel(row);if(!opened.channel_id)throw Error('Salon indisponible');await i.editReply('Ticket réouvert : <#'+opened.channel_id+'>. Historique précédent conservé.');}else throw Error('Action inconnue');}catch(e){await i.editReply('Action impossible : '+String(e.message).slice(0,150));}return true;}
async function migrateArkClosed(){const log=await client.channels.fetch('1413834879044419655');if(!log?.isTextBased())return;const rows=await db.all("SELECT t.*,a.closed_by,a.reason FROM ark_tickets t JOIN ark_ticket_archives a ON a.ticket_id=t.id AND a.guild_id=t.guild_id WHERE t.guild_id=$1 AND t.status='closed'",[log.guildId]);const msgs=await log.messages.fetch({limit:100});for(const t of rows){const m=msgs.find(m=>m.author.id===client.user.id&&(m.embeds[0]?.title==='🔒 Ticket fermé · #'+t.id||m.components.some(r=>r.components.some(b=>b.customId==='arkarchive:view:'+t.id))));if(!m)continue;await m.edit({...await arkArchiveRender(t,t),attachments:[]});if(t.channel_id){const ch=await log.guild.channels.fetch(t.channel_id).catch(()=>null);if(ch?.type===ChannelType.GuildText&&ch.parentId==='1413834741739687978'&&ch.name==='closed-'+t.id)await ch.delete('Ticket archivé');}}}
// Ticket FAQ/Neuria: only fixed, non-private generic topics leave Discord.
const supportGuild='1413520544657313904',supportBusy=new Set(),supportModelBusy=new Set();
const supportButton={type:1,components:[{type:2,style:2,custom_id:'ark-support:human',label:'Appeler un administrateur',emoji:{name:'👮'}}]};
const supportKey=t=>'ark_ticket_ai:'+t.guild_id+':'+t.id;
async function supportMode(t){return (await db.one('SELECT value FROM ark_system WHERE key=$1',[supportKey(t)]))?.value||'ai';}
async function supportOpen(t){return !!await db.one("SELECT id FROM ark_tickets WHERE guild_id=$1 AND id=$2 AND status='open'",[t.guild_id,t.id]);}
async function supportStaff(t){await db.query("INSERT INTO ark_system(key,value) VALUES($1,'staff') ON CONFLICT(key) DO UPDATE SET value='staff'",[supportKey(t)]);}
async function supportEscalate(channel,guild,t,cfg,why){
 if(!await supportOpen(t))return false;
 const claim=await db.one("INSERT INTO ark_system(key,value) VALUES($1,'escalated') ON CONFLICT(key) DO NOTHING RETURNING key",[supportKey(t)]);
 if(!claim)return false;
 try{
  const roles=await guild.roles.fetch().catch(()=>guild.roles.cache);
  const admins=[...roles.values()].filter(r=>r.id!==guild.id&&!r.managed&&r.permissions.has(P.Administrator)&&channel.permissionsFor(r)?.has(P.ViewChannel));
  const configured=roles.get(cfg.staff_role_id);
  const role=admins.find(r=>/admin|administrateur/i.test(r.name))||admins.sort((a,b)=>b.position-a.position)[0]||(configured&&channel.permissionsFor(configured)?.has(P.ViewChannel)?configured:null);
  const ping=role&&(role.mentionable||channel.permissionsFor(guild.members.me)?.has(P.MentionEveryone));
  await channel.send({content:ping?'<@&'+role.id+'>':'<@'+guild.ownerId+'>',embeds:[{title:'🛎️ Un administrateur est demandé',description:why+'\n\nLe staff prend le relais dès qu’il sera disponible. Merci de patienter ici.',color:0xe67e22,footer:{text:'CMD EXTINCTION • Support humain'}}],allowedMentions:ping?{parse:[],roles:[role.id]}:{parse:[],users:[guild.ownerId]}});
  return true;
 }catch(e){await db.query("DELETE FROM ark_system WHERE key=$1 AND value='escalated'",[supportKey(t)]);throw e;}
}
function supportTopic(text){
 const q=text.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'');
 // Explain where authorized users obtain the access password; never reveal it.
 if(/\b(?:mot de passe|password)\b/i.test(q)&&/trouv|ou\b|comment|obtenir|voir|acces|quel|connait|connexion/i.test(q)&&!/admin|staff|humain|moderateur|contourn|hack|pirat|voler|changer|reinitialis|reset/i.test(q)){
 return ['password-location',null,'Pour trouver le mot de passe du serveur, valide d’abord le règlement dans <#1413831016191365140>. Ensuite ouvre <#1417083558052499538> et utilise le bouton pour obtenir le mot de passe en privé. Si tu as déjà validé le règlement mais que le salon reste inaccessible, clique sur Appeler un administrateur. Ne partage jamais le mot de passe.'];
 }
 if(/admin|moderateur|humain|staff|plainte|harcel|insult|vol(?:e|er|s)?\b|arnaque|trich|fraud|banni|ban\b|sanction|abus|rembours|paiement|don\b|argent reel|carte bancaire|mot de passe|password|token|secret|email|eos|steamid|compte|code\b|identifiant|pirat|perdu|perte|disparu|manquant|marche pas|fonctionne pas|ne fonctionne|ne peux pas|peux pas|n.arrive pas|impossible|bug|crash|bloqu|probleme|erreur|reset|supprim|restitu|recuper|pas recu|n.a pas recu|0 coin/i.test(q))return null;
 const matches=[
 ['join-server',/\b(?:rejoindre|se connecter|connexion|entrer|acceder)\b/i,'Pour rejoindre CMD VALHALLA EXTINCTION, lance ARK: Survival Ascended, ouvre la liste des serveurs non officiels et recherche VALHALLA EXTINCTION. Choisis Astraeos (Omega), Ragnarok (Primal Chaos) ou Dragontopia. Valide le règlement dans <#1413831016191365140> et récupère le mot de passe en privé dans <#1417083558052499538>. Les personnages sont séparés par carte. Si tu ne trouves pas le serveur, indique ta plateforme au staff via le bouton ci-dessous.'],
 ['starter',/\b(?:starter|kit de depart|kit debutant)\b/i,'Un starter est prévu par joueur et par carte, adapté aux mods de la carte. Pour une livraison ou un starter non reçu, un administrateur doit vérifier la situation.'],
 ['rules',/\b(?:reglement|regles|arriver|acces au discord)\b/i,'Lis et valide le règlement Discord dans <#1413831016191365140>. Respecte les joueurs et les règles de tribu. Pour les accès au jeu ou les demandes individuelles, un administrateur peut t’aider.'],
 ['coffre',/\b(?:coffre|recompenses?|cadeaux?)\b/i,'Le Coffre Extinction permet de réclamer des récompenses. Connecte-toi sur la carte concernée avant de réclamer. En cas de récompense non reçue, contacte le staff.'],
 ['vote',/\b(?:vote|voter)\b/i,'Tu peux voter pour le serveur : https://top-serveurs.net/arksa/vote/ark-extinction-pve-cross-play.'],
 ['restart',/\b(?:redemarrage|redemarrer|restart|maintenance|statut)\b/i,'Les annonces de redémarrage sont dans <#1461743308798951525>, et les maintenances Nitrado dans <#1497973998959591637>. Le bot n’effectue aucune action serveur depuis ce ticket.'],
 ['updates',/\b(?:patch|patchnotes|mise a jour|mises a jour|maj)\b/i,'Les annonces de mises à jour Wildcard et des mods surveillés sont dans <#1415370568017903659>. Une publication CurseForge n’est pas une confirmation de l’installation Nitrado.'],
 ['tribe',/\b(?:tribu|fiche tribu|recensement)\b/i,'La fiche de tribu est obligatoire dans les trois jours suivant ton arrivée et doit rester à jour. Un administrateur crée le salon de recensement.'],
 ['passes',/\b(?:pass de combat|season pass|battle pass|quetes?)\b/i,'Les pass et récompenses sont propres aux cartes : Omega sur Astraeos, Primal Chaos sur Ragnarok et les récompenses adaptées sur Dragontopia. Pour une progression incorrecte, le staff doit vérifier.'],
 ['maps',/\b(?:map|maps|carte|cartes|serveurs?|astraeos|ragnarok|dragontopia|omega|primal chaos|shiny|runic)\b/i,'Les trois cartes sont Astraeos (Omega), Ragnarok (Primal Chaos) et Dragontopia (Shiny! Dinos Ascended, Runic Wyverns). Elles ne sont pas en cluster : chaque carte a son propre personnage.']
 ];
 const hits=matches.filter(t=>t[1].test(q));
 // Map names are contextual qualifiers, not a second question.
 const joining=hits.find(t=>t[0]==='join-server');if(joining)return joining;
 const specific=hits.filter(t=>t[0]!=='maps');
 return specific.length===1?specific[0]:specific.length===0&&hits.length===1?hits[0]:null;
}
async function supportNeuria(topic){
 const message='Support ARK CMD EXTINCTION. Reformule en français ces faits vérifiés, en 2 à 4 phrases. Aucun ajout, aucune action, aucun lien inventé. Si tu ne peux pas répondre, écris ADMIN. Sujet : '+topic[0]+'. Informations : '+topic[2];
 try{
 const res=await fetch('https://cmd-ai-cpu-web-production.up.railway.app/api/chat',{method:'POST',headers:{'content-type':'application/json',Accept:'application/json'},body:JSON.stringify({message,history:[],webSearch:false,responseLength:'court'}),signal:AbortSignal.timeout(55000),redirect:'error'});
 if(!res.ok)throw Error('HTTP '+res.status);
 const j=await res.json(),r=typeof j.reply==='string'?j.reply.trim():'';
 if(j.engine!=='external-llm'||!r||r.length>1000||/^ADMIN\b/i.test(r)||/@everyone|@here|<@|https?:\/\//.test(r))return null;
 return r;
 }catch(e){console.warn('ARK ticket Neuria unavailable',e.name,e.message);return null;}
}
async function supportReply(m,t,cfg,staff){
 if(m.guildId!==supportGuild||t.guild_id!==m.guildId)return;
 // An administrator testing their own ticket is still the requesting player.
 if(staff&&t.user_id!==m.author.id){await supportStaff(t);console.log('ARK ticket staff takeover ticket='+t.id);return;}
 if(t.user_id!==m.author.id)return;
 const mode=await supportMode(t);console.log('ARK ticket inbound ticket='+t.id+' owner=true mode='+mode);
 if(mode!=='ai')return;
 if(supportBusy.has(t.id)){if(m.attachments.size||/admin|staff|humain|moderateur/i.test(m.content||''))await supportEscalate(m.channel,m.guild,t,cfg,'Le joueur souhaite une intervention humaine.');return;}
 supportBusy.add(t.id);
 try{
 const content=m.content?.trim()||'';
 if(/^(?:merci(?: beaucoup)?|ok(?:ay)?|d'accord|super|parfait|bonjour|salut|hello)[!. ]*$/i.test(content)){await m.reply({content:/^(bonjour|salut|hello)/i.test(content)?'Bonjour ! Décris ta demande, je vais t’aider.':'Avec plaisir ! Si tu as besoin d’autre chose, je suis là.',components:[supportButton],allowedMentions:{parse:[],repliedUser:false}});return;}
 const topic=m.attachments.size?null:supportTopic(content);
 if(!topic){await supportEscalate(m.channel,m.guild,t,cfg,'Cette demande nécessite une vérification humaine.');return;}
 if(!await supportOpen(t)||await supportMode(t)!=='ai')return;
 // Deliver the confirmed answer immediately; provider latency must never
 // block the Discord reply or the next user message.
 const embed={title:'🤖 Support CMD EXTINCTION',description:topic[2],color:0x38bfc4,footer:{text:'Réponse immédiate • aucune action serveur effectuée'}};
 const payload={embeds:[embed],components:[supportButton],allowedMentions:{parse:[],repliedUser:false}};
 const sent=await m.reply(payload);
 await s.ticketMessage(m.guildId,m.client.user.id,'Support CMD EXTINCTION',t.id,topic[2].slice(0,2000),true,sent.id).catch(()=>{});
 console.log('ARK ticket support answered source=verified-faq topic='+topic[0]);
 // One model request per ticket at once; a later FAQ can still be answered
 // immediately. Never overwrite the response after staff has taken over.
 if(!supportModelBusy.has(t.id)){
  supportModelBusy.add(t.id);
  void (async()=>{
   try{
    const reply=await supportNeuria(topic);
    if(!reply||!await supportOpen(t)||await supportMode(t)!=='ai')return;
    const updated={...embed,title:'🤖 CMD NEURIA',footer:{text:'Réponse automatique • aucune action serveur effectuée'}};
    // Access/password answers stay entirely grounded in the verified steps.
    const extra=['password-location','join-server'].includes(topic[0])?{}:{content:reply};
    await sent.edit({...extra,embeds:[updated],components:[supportButton],allowedMentions:{parse:[]}});
    if(extra.content)await db.query('UPDATE ark_ticket_messages SET body=$1 WHERE ticket_id=$2 AND discord_message_id=$3',[(reply+'\n'+topic[2]).slice(0,2000),t.id,sent.id]).catch(()=>{});
    console.log('ARK ticket support enriched source=neuria topic='+topic[0]);
   }catch(e){console.warn('ARK ticket Neuria enrichment',e.code||e.name);}
   finally{supportModelBusy.delete(t.id);}
  })();
 }
 }catch(e){console.warn('ARK ticket support',e.code||e.name);await supportEscalate(m.channel,m.guild,t,cfg,'Le support automatique n’a pas pu traiter la demande.').catch(()=>{});}
 finally{supportBusy.delete(t.id);}
}
async function recoverSupportTest(){
 // Recover the specific unanswered test reported by the owner, without
 // touching closed tickets or overriding any genuine staff intervention.
 const t=await db.one("SELECT * FROM ark_tickets WHERE guild_id=$1 AND id=3 AND status='open' AND channel_id IS NOT NULL",[supportGuild]);
 if(!t)return;
 const ch=await client.channels.fetch(t.channel_id);
 if(!ch?.isTextBased()||ch.guildId!==supportGuild)return;
 const recent=await ch.messages.fetch({limit:50});
 const messages=[...recent.values()].sort((a,b)=>a.createdTimestamp-b.createdTimestamp);
 const last=messages.at(-1);
 if(!last||last.author.bot||last.author.id!==t.user_id||!last.content||supportTopic(last.content)?.[0]!=='password-location')return;
 if(recent.size===50||messages.some(m=>!m.author.bot&&m.author.id!==t.user_id))return;
 const mode=await supportMode(t);
 if(mode==='escalated')return;
 if(mode==='staff')await db.query("DELETE FROM ark_system WHERE key=$1 AND value='staff'",[supportKey(t)]);
 const cfg=(await db.one('SELECT config FROM ark_guilds WHERE id=$1',[t.guild_id]))?.config||{};
 console.log('ARK ticket recover unanswered password question ticket='+t.id);
 await supportReply(last,t,cfg,false);
}
async function supportHumanInteraction(i){
 if(!i.isButton()||i.customId!=='ark-support:human')return false;
 if(i.guildId!==supportGuild){await i.reply({content:'Action indisponible.',flags:MessageFlags.Ephemeral});return true;}
 const t=await db.one("SELECT * FROM ark_tickets WHERE guild_id=$1 AND channel_id=$2 AND status='open'",[i.guildId,i.channelId]);
 if(!t||t.user_id!==i.user.id){await i.reply({content:'Seul le propriétaire du ticket peut demander un administrateur.',flags:MessageFlags.Ephemeral});return true;}
 await i.deferReply({flags:MessageFlags.Ephemeral});
 const cfg=(await db.one('SELECT config FROM ark_guilds WHERE id=$1',[i.guildId]))?.config||{};
 try{const sent=await supportEscalate(i.channel,i.guild,t,cfg,'Le joueur souhaite parler à un administrateur.');await i.editReply(sent?'Un administrateur a été prévenu.':'Le staff a déjà pris le relais ou a été prévenu.');}catch{await i.editReply('Impossible de notifier le staff actuellement. Réessaie.');}
 return true;
}
function arkTicketWelcome(ticket){return {embeds:[{title:'🎫 CMD EXTINCTION SUPPORT · #'+ticket.id,description:'Bienvenue <@'+ticket.user_id+'> !\n\n**Sujet :** '+ticket.title+'\n\nDécris ta demande ici. CMD NEURIA répond aux questions courantes ; le staff prend le relais si nécessaire. Aucune donnée privée du ticket n’est envoyée au moteur IA.\nTu peux demander un administrateur à tout moment. Ne partage jamais de mot de passe.',color:0xd97706,thumbnail:{url:client.user.displayAvatarURL()}}],components:[{type:1,components:[{type:2,style:4,custom_id:'ark-support:close',label:'Fermer le ticket',emoji:{name:'🔒'}}]},supportButton],allowedMentions:{parse:[]}}}
async function repairArkTickets(){const ch=await client.channels.fetch('1414690826998779914');const rows=await db.all("SELECT * FROM ark_tickets WHERE guild_id=$1 AND status='open' AND channel_id IS NOT NULL",[ch.guildId]);for(const row of rows){try{const channel=await ch.guild.channels.fetch(row.channel_id);if(!channel?.isTextBased())continue;const recent=await channel.messages.fetch({limit:50});const welcome=recent.find(m=>m.author.id===client.user.id&&m.components.some(r=>r.components.some(b=>b.customId==='ark-support:close')));if(!welcome)await channel.send(arkTicketWelcome(row));else if(!welcome.components.some(r=>r.components.some(b=>b.customId==='ark-support:human')))await welcome.edit(arkTicketWelcome(row));}catch(e){console.warn('ARK ticket repair',e.code||e.name)}}}
async function arkCloseInteraction(i){if(!i.guildId||!((i.isButton()&&i.customId==='ark-support:close')||(i.isModalSubmit()&&i.customId==='ark-support:close-reason')))return false;const row=await db.one("SELECT * FROM ark_tickets WHERE guild_id=$1 AND channel_id=$2 AND status='open'",[i.guildId,i.channelId]);const admin=i.memberPermissions?.has(P.Administrator);if(!row||(!admin&&row.user_id!==i.user.id)){await i.reply({content:'Accès refusé.',flags:MessageFlags.Ephemeral});return true;}if(i.isButton()){await i.showModal({custom_id:'ark-support:close-reason',title:'Fermer le ticket',components:[{type:1,components:[{type:4,custom_id:'reason',label:'Motif (facultatif)',style:2,required:false,max_length:500}]}]});return true;}await i.deferReply({flags:MessageFlags.Ephemeral});try{const cfg=(await db.one('SELECT config FROM ark_guilds WHERE id=$1',[i.guildId]))?.config||{};const log=await i.guild.channels.fetch(cfg.ticket_log_channel_id);if(!log?.isTextBased()||log.id!=='1413834879044419655')throw Error('archive channel not private');await i.guild.roles.fetch();await log.permissionOverwrites.set([{id:i.guild.id,deny:[P.ViewChannel]},{id:client.user.id,allow:[P.ViewChannel,P.SendMessages,P.ReadMessageHistory,P.EmbedLinks,P.AttachFiles]}],'Private BOT ARK ticket archives');if(log.permissionsFor(i.guild.roles.everyone)?.has(P.ViewChannel)||i.guild.roles.cache.some(role=>!role.permissions.has(P.Administrator)&&role.id!==i.guild.id&&log.permissionsFor(role)?.has(P.ViewChannel)))throw Error('archive role access');const reason=i.fields.getTextInputValue('reason')||'Non renseigné';const messages=[];let before;for(;;){const page=await i.channel.messages.fetch({limit:100,...(before?{before}:{})});for(const m of page.values())messages.push({id:m.id,author:m.author.username,authorId:m.author.id,date:m.createdAt.toISOString(),content:m.content,attachments:m.attachments.map(a=>({name:a.name,url:a.url}))});if(page.size<100)break;before=page.last().id;}messages.reverse();await db.query("CREATE TABLE IF NOT EXISTS ark_ticket_archives(ticket_id bigint PRIMARY KEY,guild_id text NOT NULL,closed_by text NOT NULL,reason text NOT NULL,transcript jsonb NOT NULL)");await db.query("INSERT INTO ark_ticket_archives(ticket_id,guild_id,closed_by,reason,transcript) VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(ticket_id) DO NOTHING",[row.id,i.guildId,i.user.id,reason,JSON.stringify(messages)]);await log.send(await arkArchiveRender(row,{closed_by:i.user.id,reason}));await s.closeTicket(i.guildId,i.user.id,row.id,Boolean(admin));await closeTicketChannel(row);if(i.channel.parentId==='1413834741739687978'&&i.channel.name==='closed-'+row.id)await i.channel.delete('Ticket archivé');await i.editReply('Ticket fermé et conversation archivée.');}catch(e){console.warn('ARK close',e.message);await i.editReply('Fermeture interrompue : vérifie les permissions du salon des archives. Le salon est conservé.');}return true;}
async function publishArkSupport(){const ch=await client.channels.fetch('1414690826998779914');if(!ch?.guild||!ch.isTextBased())throw Error('support channel');const g=ch.guild;const cat=await g.channels.fetch('1413834741739687978');const logs=await g.channels.fetch('1413834879044419655');if(cat?.type!==ChannelType.GuildCategory||!logs?.isTextBased())throw Error('ticket configuration');await s.guild(g.id,g.name);await db.query("UPDATE ark_guilds SET config=COALESCE(config,'{}'::jsonb)||$2::jsonb WHERE id=$1",[g.id,JSON.stringify({ticket_category_id:cat.id,ticket_log_channel_id:logs.id,ticket_panel_channel_id:ch.id})]);const source=(await ch.messages.fetch({limit:100})).find(m=>m.attachments.has('1587015204544446526'));const image=source?.attachments.get('1587015204544446526');const url=image?.url||'https://cdn.discordapp.com/attachments/1414690826998779914/1587015204544446526/938F66D6-0CD4-40A4-A6E2-2F7F1683FEB3.png?ex=6b336696&is=6b321516&hm=6b0063bf8ab094e2f326fbce0a87a09243b4829eec710f43904b0897a396ef28';const response=await fetch(url,{signal:AbortSignal.timeout(20000)});if(!response.ok)throw Error('support image HTTP '+response.status);const bytes=Buffer.from(await response.arrayBuffer());if(bytes.length>10000000||bytes.length<8||bytes.subarray(0,8).toString('hex')!=='89504e470d0a1a0a')throw Error('invalid support PNG');const data={embeds:[{color:0x7942b8,image:{url:'attachment://ark-support.png'}}],files:[{attachment:bytes,name:'ark-support.png'}],components:[{type:1,components:[{type:2,style:1,custom_id:'ark-support:open',label:'🎫 Ouvrir un ticket'}]}]};const recent=await ch.messages.fetch({limit:50});const old=recent.find(m=>m.author.id===client.user.id&&m.components.some(r=>r.components.some(b=>b.customId==='ark-support:open')));if(old)await old.edit({...data,attachments:[]});else await ch.send(data);console.log('ARK support panel published '+ch.id);}
async function handleArkSupport(i){if(!i.guildId)return false;if(i.isButton()&&i.customId==='ark-support:open'){if(i.channelId!=='1414690826998779914')return false;await i.showModal({custom_id:'ark-support:subject',title:'Ouvrir un ticket',components:[{type:1,components:[{type:4,custom_id:'subject',label:'Sujet de ta demande',style:1,required:true,max_length:150}]}]});return true;}if(i.isModalSubmit()&&i.customId==='ark-support:subject'){await i.deferReply({flags:MessageFlags.Ephemeral});try{if(i.channelId!=='1414690826998779914')throw Error('panel');await s.member(i.guildId,i.user.id,i.user.username);const row=await createTicketChannel(await s.openTicket(i.guildId,i.user.id,i.fields.getTextInputValue('subject')));await i.editReply({content:row.channel_id?'Ticket créé : <#'+row.channel_id+'>':'Ticket enregistré, salon indisponible.',allowedMentions:{parse:[]}});}catch(e){await i.editReply('Impossible de créer le ticket. Contacte le support.');console.warn('ARK support open',e.code||e.name);}return true;}return false;}
async function onInteraction(i){if((i.customId?.startsWith('extduel:')||['extinction-duel','extinction-booster','extinction-defier','extinction-echange'].includes(i.commandName))&&await extinctionDuel.handle(i))return;if(await extinctionGiveaway.handle(i))return;if(await extinctionLottery.handle(i))return;if(await extinctionCasino.handle(i))return;if(await require('./nitrado').handleStatus(i))return;if(await arkArchiveAction(i))return;if(await supportHumanInteraction(i))return;if(await arkCloseInteraction(i))return;if(await handleArkSupport(i))return;if(await passPanels.handle(i))return;if(await passwordPanel.handle(i))return;if(await rulesPanel.handle(i))return;if(await birthdayPanel.handle(i,db))return;if(await whitelistPanel.handle(i,db))return;if(await cmdMarket.handle(i))return;if(await coffre.onInteraction(i))return;if(!i.isChatInputCommand()||!i.guildId)return;await i.deferReply({flags:MessageFlags.Ephemeral});const g=i.guildId,user=i.user.id;await s.guild(g,i.guild.name);await s.member(g,user,i.user.username);const config=(await db.one('SELECT config FROM ark_guilds WHERE id=$1',[g])).config;const lang=config.language||langFrom(i.locale);const tr=key=>t(lang,key);const base=String(process.env.PUBLIC_BASE_URL||'').replace(/\/$/,'');let content='';
 try{
 if(await modules.handle(i,client))return;
 switch(i.commandName){
 case 'dashboard':{const token=require('crypto').randomBytes(32).toString('base64url');const role=isManager(i.guild,{id:user,permissions:i.memberPermissions})?'admin':'player';await db.query('DELETE FROM ark_login_links WHERE expires_at<$1',[Date.now()]);await db.query('INSERT INTO ark_login_links VALUES($1,$2,$3,$4,$5,$6)',[s.sha(token),g,user,i.user.username,role,Date.now()+300000]);return i.editReply({content:tr('commandDashboard'),components:[{type:1,components:[{type:2,style:5,label:'Ouvrir mon Dashboard',url:base+'/#login='+token}]}]})}
 case 'quetes':{const rows=await s.quests(g,user);content=rows.length?rows.slice(0,15).map(q=>`**#${q.id} ${q.title}** — ${q.progress}/${q.goal} · ${q.xp} XP · ${tr(q.period)}${q.completed?' ✅':''}`).join('\n'):tr('noSeason');break}
 case 'quete':await s.claimQuest(g,user,i.options.getInteger('id',true),i.options.getString('preuve',true));content=tr('commandSent');break;
 case 'pass':{const p=await s.pass(g,user);content=p.season?`**${p.season.name}**\n${tr('tier')} **${p.tier}** · **${p.xp} XP** · ${tr(p.premium?'premium':'free')}\n`+p.rewards.slice(0,10).map(r=>`#${r.id} · ${r.title} · ${tr('tier')} ${r.tier} · ${tr(r.claim_status||(!r.unlocked?'locked':'claim'))}`).join('\n'):tr('noSeason');break}
 case 'lier':content=await require('./link-ark').link(db,g,user,{map:i.options.getString('carte',true),platform:i.options.getString('plateforme',true),name:i.options.getString('nom',true)});break;
 case 'confirmerark':content=await require('./link-ark').link(db,g,user,{code:i.options.getString('code',true)});break;
 case 'recompense':{const c=await s.claimReward(g,user,i.options.getInteger('id',true));try{await deliverRole(c)}catch(e){await s.audit(g,'BOT ARK','reward.delivery_pending',{id:c.id})}content=c.status==='coffre_pending'?'🎁 Récompense enregistrée. Elle sera synchronisée dans ton COFFRE EXTINCTION. Si nécessaire, lie ton personnage ARK, puis utilise /coffre ou https://cmd-ark-portail-production.up.railway.app/coffre.':tr('commandClaim');break}
 case 'profil':await db.query('UPDATE ark_members SET game_id=$3,platform=$4,verified=false WHERE guild_id=$1 AND user_id=$2',[g,user,i.options.getString('identifiant',true),i.options.getString('plateforme',true)]);content=tr('commandProfile');break;
 case 'ticket':{let row=await s.openTicket(g,user,i.options.getString('sujet',true));try{row=await createTicketChannel(row)}catch(e){await s.audit(g,'BOT ARK','ticket.channel_pending',{id:row.id})}content=tr('commandTicket')+` #${row.id}`+(row.channel_id?` <#${row.channel_id}>`:'');break}
 case 'fermer':{const role=isManager(i.guild,{id:user,permissions:i.memberPermissions})||Boolean(config.staff_role_id&&(i.member?.roles?.cache?.has(config.staff_role_id)||i.member?.roles?.includes?.(config.staff_role_id)));const row=await s.closeTicket(g,user,i.options.getInteger('id',true),role);await closeTicketChannel(row).catch(()=>{});content=tr('closed');break}
 case 'classement':{const snap=await s.snapshot(g,user,false);content=snap.leaderboard.length?snap.leaderboard.slice(0,10).map((r,n)=>`${n+1}. **${r.name}** · ${r.xp} XP`).join('\n'):tr('empty');break}
 case 'saison':{const row=await s.active(g);content=row?`**${row.name}**\n${tr('ends')} : ${new Intl.DateTimeFormat(lang,{dateStyle:'long'}).format(new Date(row.ends_at))}`:tr('noSeason');break}
 case 'ia':content=tr('aiIntro')+'\n'+base+'/#assistant';break;
 case 'aide':content=tr('guideSeasons')+'\n\n'+tr('guideQuests')+'\n'+base+'/#guide';break;
 default:content=tr('guide');
 }await i.editReply({content:content.slice(0,1950),allowedMentions:{parse:[]}});
 }catch(e){await i.editReply({content:tr(e.code||'error'),allowedMentions:{parse:[]}})}
}
async function start(credentials){if(connecting)fail('working');connecting=true;let candidate,readyTimeout;try{
 let token=credentials?.token||process.env.DISCORD_TOKEN,id=credentials?.clientId||process.env.DISCORD_CLIENT_ID;
 if(!token){const row=await db.one("SELECT value FROM ark_system WHERE key='discord'");if(row){const data=JSON.parse(vault.decrypt(row.value));token=data.token;id=data.clientId;}}
 if(!token||!id){lastError=null;return status()}
 const rest=new REST({version:'10'}).setToken(token);const app=await rest.get(Routes.oauth2CurrentApplication());if(app.id!==id)fail('discordError');
 const intents=[GatewayIntentBits.Guilds,GatewayIntentBits.GuildMessages,GatewayIntentBits.GuildMessageReactions,GatewayIntentBits.GuildVoiceStates];
 if(process.env.DISCORD_MESSAGE_CONTENT==='true')intents.push(GatewayIntentBits.MessageContent);
 if(process.env.DISCORD_GUILD_MEMBERS==='true')intents.push(GatewayIntentBits.GuildMembers);
 candidate=new Client({intents,partials:[Partials.Message,Partials.Channel,Partials.Reaction]});candidate.on('error',e=>console.error('Discord :',e.code||e.name));candidate.on('shardDisconnect',()=>{lastError='discordDisconnected';console.warn('Discord déconnecté — discord.js tente la reconnexion automatiquement')});candidate.on('shardResume',()=>{lastError=null;console.log('BOT ARK reconnecté à Discord')});candidate.on('invalidated',()=>{lastError='discordInvalidated';console.error('Session Discord invalidée — redémarrage de la connexion');setTimeout(()=>start().catch(()=>{}),5000).unref()});
 candidate.on('interactionCreate',i=>onInteraction(i).catch(e=>console.error('Commande Discord :',e.code||e.name)));
 candidate.on('guildCreate',g=>s.guild(g.id,g.name).catch(()=>{}));
 candidate.on('guildMemberAdd',m=>modules.handleJoin(candidate,m).catch(e=>console.error('Arrivée Discord :',e.code||e.name)));
 candidate.on('guildMemberRemove',m=>modules.handleLeave(candidate,m).catch(e=>console.error('Départ Discord :',e.code||e.name)));
 candidate.on('messageReactionAdd',(r,u)=>modules.handleReaction(candidate,r,u).catch(e=>console.error('Starboard :',e.code||e.name)));
 candidate.on('messageUpdate',async (_old,updated)=>{try{if(updated.partial)updated=await updated.fetch();if(updated.guildId&&!updated.author?.bot)await riddlesRotation.answer(updated,db)}catch(e){console.warn('ARK riddle edited answer',e.code||e.message)}});
 candidate.on('messageCreate',async m=>{if(m.author.bot||!m.guildId)return;try{const ticket=await db.one("SELECT * FROM ark_tickets WHERE guild_id=$1 AND channel_id=$2 AND status='open'",[m.guildId,m.channelId]);if(ticket){const config=(await db.one('SELECT config FROM ark_guilds WHERE id=$1',[m.guildId]))?.config||{};const staff=Boolean(m.author.id!==ticket.user_id&&m.member&&(isManager(m.guild,m.member)||m.member.roles.cache.has(config.staff_role_id)));if(m.content?.trim())await s.ticketMessage(m.guildId,m.author.id,m.author.username,ticket.id,m.content,staff,m.id).catch(e=>console.warn('ARK ticket archive message',e.code||e.name));await supportReply(m,ticket,config,staff);return;}await require('./common-pass-xp').message(m).catch(e=>console.warn('ARK chat XP',e.code||e.name));await modules.handleMessage(candidate,m);await riddlesRotation.answer(m,db);}catch(e){console.error('Message Discord :',e.code||e.name)}});
 const ready=new Promise((resolve,reject)=>{readyTimeout=setTimeout(()=>reject(Error('timeout')),20000);candidate.once('clientReady',()=>{clearTimeout(readyTimeout);resolve()});});
 ready.catch(()=>{});await candidate.login(token);await ready;
 const old=client;client=candidate;applicationId=id;lastError=null;old?.destroy();console.log('BOT ARK connecté :',client.user.tag);
 stopVoiceXP();stopVoiceXP=require('./common-pass-voice').start(client);
 stopCommonCycle();stopCommonCycle=require('./common-pass-cycle').start();
 require('./nitrado').startStructureFeed(client);require('./nitrado').startStatus(client);
 stopMapXP();stopMapXP=require('./map-pass-playtime').start(process.env,undefined,client);
 migrateArkClosed().catch(e=>console.warn('ARK archive migration',e.code||e.message));
 repairArkTickets().then(()=>recoverSupportTest()).catch(e=>console.warn('ARK ticket repair',e.code||e.name));
 supportNeuria(['test',null,'Le support automatique répond aux questions courantes et le staff traite les demandes complexes.']).then(reply=>console.log('ARK ticket Neuria self-test '+(reply?'OK':'fallback'))).catch(()=>{});
 publishArkSupport().catch(e=>console.warn('ARK support panel',e.code||e.message));
 passPanels.ensure(client).catch(e=>console.warn('ARK pass panels',e.code||e.name));
 coffre.publishPanel(client).catch(e=>console.warn('ARK coffre panel',e.code||e.name));
 passwordPanel.ensure(client,db).catch(e=>console.warn('ARK password panel unavailable',e.code||e.name));
 rulesPanel.ensure(client,db).catch(e=>console.warn('ARK rules panel unavailable',e.code||e.message));
 birthdayPanel.ensure(client,db).catch(e=>console.warn('ARK birthday panel unavailable',e.code||e.message));
 stopBirthdays();stopBirthdays=birthdayPanel.start(client,db);
 stopVotes();stopVotes=voteRotation.start(client,db);
 stopJokes();stopJokes=jokesRotation.start(client,db);
 stopRiddles();stopRiddles=riddlesRotation.start(client,db);
 whitelistPanel.ensure(client,db).catch(e=>console.warn('ARK whitelist panel unavailable',e.code||e.message||e.name));
 require('./whitelist-native').auditAccess().catch(e=>console.warn('ARK access audit failed',e.code||e.name));
 tribeDiscord.sync(client,cmdMarket.request).catch(()=>{});
 try{const route=Routes.applicationCommands(id),defs=commands(),existing=await rest.get(route),known=new Set(defs.map(x=>(x.type||1)+':'+x.name));const preserved=existing.filter(x=>!known.has((x.type||1)+':'+x.name)).map(x=>Object.fromEntries(Object.entries(x).filter(([k])=>['type','name','name_localizations','description','description_localizations','options','default_member_permissions','dm_permission','nsfw','integration_types','contexts'].includes(k))));const registered=await rest.put(route,{body:[...defs,...preserved]});const marketNames=new Set(cmdMarket.commands().map(c=>c.toJSON().name));console.log('CMD Market Discord registration '+(Array.isArray(registered)?registered.filter(c=>marketNames.has(c.name)).length:'unknown')+'/'+marketNames.size);Promise.all([cmdMarket.request('market',client.user.id,{op:'summary'}),cmdMarket.request('tribe',client.user.id,{op:'recruiting'})]).then(([market,tribe])=>console.log('CMD Market bridge health market='+market.status+' tribe='+tribe.status+' ok='+Boolean(market.data?.ok&&tribe.data?.ok))).catch(()=>console.warn('CMD Market bridge probe failed'))}catch(e){lastError='discordCommands';console.error('BOT ARK · commandes Discord :',e.code||e.message||e.name)}
 try{
  const marketGuild=String(process.env.RCON_GUILD_ID||process.env.CMD_SEASON_GUILD_ID||'');
  if(marketGuild&&client.guilds.cache.has(marketGuild)){
   const route=Routes.applicationGuildCommands(id,marketGuild),defs=cmdMarket.commands().map(c=>{const {dm_permission,contexts,integration_types,...d}=c.toJSON();return d});
   let n=0;for(const d of defs){await rest.post(route,{body:d});n++}
   const live=await rest.get(route),names=new Set(defs.map(c=>c.name));
   console.log('CMD Market guild registration '+live.filter(c=>names.has(c.name)).length+'/'+n+' guild='+marketGuild);
  }else console.warn('CMD Market configured guild not joined');
 }catch(e){console.error('CMD Market guild registration failed',e.code||e.name)}
 cmdMarket.refreshPanels(client).catch(e=>console.warn('CMD Market panel restore failed',e.code||e.name));
 for(const g of client.guilds.cache.values())await s.guild(g.id,g.name);
 if(credentials)await db.query("INSERT INTO ark_system(key,value) VALUES('discord',$1) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value",[vault.encrypt(JSON.stringify({token,clientId:id}))]);
 return status();
 }catch(e){candidate?.destroy();lastError='discordError';if(credentials)fail('discordError',400);console.error('BOT ARK : Discord non connecté :',e.code||e.message||e.name);return status()}finally{clearTimeout(readyTimeout);connecting=false}}
let auditRunning=false;
async function flushAudit(){if(auditRunning||!client?.isReady())return;auditRunning=true;try{const rows=await db.all("SELECT a.*,g.config->>'audit_channel_id' AS channel FROM ark_audit a JOIN ark_guilds g ON g.id=a.guild_id WHERE a.discord_sent=false AND a.created_at>NOW()-INTERVAL '1 day' AND COALESCE(g.config->>'audit_channel_id','')<>'' ORDER BY a.id LIMIT 20");for(const row of rows){try{const channel=await client.channels.fetch(row.channel);if(channel?.guildId!==row.guild_id||!channel.isTextBased())continue;await channel.send({content:`**BOT ARK · ${row.action}**\n${row.actor} · ${new Date(row.created_at).toISOString()}`,allowedMentions:{parse:[]}});await db.query('UPDATE ark_audit SET discord_sent=true WHERE id=$1',[row.id]);}catch(e){console.error('Journal Discord :',e.code||e.name)}}}finally{auditRunning=false}}
const auditTimer=setInterval(()=>flushAudit().catch(()=>{}),60000);auditTimer.unref();
const marketPanelTimer=setInterval(()=>{passwordPanel.ensure(client,db).catch(()=>{});whitelistPanel.ensure(client,db).catch(e=>console.warn('ARK whitelist refresh',e.code||e.message||e.name));cmdMarket.refreshPanels(client).catch(()=>{});tribeDiscord.sync(client,cmdMarket.request).catch(()=>{})},120000);marketPanelTimer.unref();

let monthlyColorBusy=false;
async function monthlyColor(client){
 if(monthlyColorBusy||!client.isReady())return;
 monthlyColorBusy=true;
 try{
 const parts=new Intl.DateTimeFormat('fr-FR',{timeZone:'Europe/Paris',year:'numeric',month:'numeric'}).formatToParts(new Date());
 const year=parts.find(x=>x.type==='year').value,month=Number(parts.find(x=>x.type==='month').value);
 const key='cmd_monthly_color:'+year+'-'+month;
 const imageKey='cmd_monthly_color:flag-png';
 let saved=await db.one('SELECT value FROM ark_system WHERE key=$1',[imageKey]);
 if(!saved){
 const ch=await client.channels.fetch('1430126331575926824');
 const messages=await ch.messages.fetch({limit:100});
 const attachment=Array.from(messages.values()).flatMap(m=>Array.from(m.attachments.values())).find(a=>a.id==='1587349360788906064');
 if(!attachment)throw Error('Monthly flag attachment not found');
 const res=await fetch(attachment.url,{signal:AbortSignal.timeout(15000)});
 if(!res.ok)throw Error('Monthly flag download '+res.status);
 const bytes=Buffer.from(await res.arrayBuffer());
 if(bytes.length>10000000)throw Error('Monthly flag too large');
 const png=await require('sharp')(bytes).resize({width:1000,withoutEnlargement:true}).png().toBuffer();
 await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[imageKey,png.toString('base64')]);
 saved={value:png.toString('base64')};
 console.log('Monthly flag persisted',png.length);
 }
 const revision='flag-embed-v3';
 const prior=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);
 const rev=await db.one('SELECT value FROM ark_system WHERE key=$1',[key+':revision']);
 if(prior&&rev?.value===revision)return;
 const colors=['Bleu 🔵','Rouge 🔴','Violet 🟣','Jaune 🟡','Orange 🟠','Rose 🩷','Blanc ⚪','Turquoise 🩵','Marron 🟤','Noir ⚫','Gris 🩶','Vert 🟢'];
 const palette=[0x174ebc,0xe53935,0x8e44ad,0xf1c40f,0xe67e22,0xe91e63,0xffffff,0x1abc9c,0x795548,0x222222,0x95a5a6,0x2ecc71];
 const months=['janvier','février','mars','avril','mai','juin','juillet','août','septembre','octobre','novembre','décembre'];
 const channel=await client.channels.fetch('1430126331575926824');
 if(channel.guildId!=='1413520544657313904'||!channel.isTextBased())return;
 const banner=await require('sharp')(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="180"><rect width="1000" height="180" rx="24" fill="#'+palette[month-1].toString(16).padStart(6,'0')+'"/><text x="500" y="115" text-anchor="middle" font-family="sans-serif" font-weight="bold" font-size="76" fill="'+([3,6,7,10].includes(month-1)?'#111111':'#ffffff')+'">'+colors[month-1].split(' ')[0].toUpperCase()+'</text></svg>')).png().toBuffer();
 const payload={content:'@everyone',flags:32768,components:[{type:17,accent_color:palette[month-1],components:[{type:10,content:'# 🚩 COULEUR DU MOIS DE '+months[month-1].toUpperCase()},{type:12,items:[{media:{url:'attachment://couleur.png'}}]},{type:10,content:'**Contrôle des bases actives**\n\n🗺️ Astraeos • Ragnarok • Dragontopia\n\nChaque tribu doit repeindre son drapeau avec la nouvelle couleur du mois.\n\nLes bases dont le drapeau n’est pas actualisé pourront être contrôlées par le staff.'},{type:12,items:[{media:{url:'attachment://drapeau-ark.png'}}]},{type:14,divider:true,spacing:1},{type:10,content:'-# CMD EXTINCTION ARK'}]}],files:[{attachment:banner,name:'couleur.png'},{attachment:Buffer.from(saved.value,'base64'),name:'drapeau-ark.png'}],allowedMentions:{parse:[]}};
 delete payload.content;
 payload.components[0].components.unshift({type:10,content:'@everyone'});
 if(!prior)payload.allowedMentions={parse:['everyone']};

 const previous=prior||await db.one("SELECT value FROM ark_system WHERE key='cmd_monthly_color:panel'")||await db.one("SELECT value FROM ark_system WHERE key ~ '^cmd_monthly_color:[0-9]{4}-[0-9]{1,2}$' ORDER BY key DESC LIMIT 1");
 const existing=previous?await channel.messages.fetch(previous.value).catch(()=>null):null;
 if(existing)payload.allowedMentions={parse:[]};
 const msg=existing?await existing.edit({...payload,content:null,embeds:[],attachments:[]}):await channel.send(payload);
 await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);
 await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key+':revision',revision]);
 await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',['cmd_monthly_color:panel',msg.id]);
 console.log('Monthly flag panel updated',msg.id,revision);
 }finally{monthlyColorBusy=false}
}


let restartNoticeBusy=false;
async function restartNotice(client){
 if(restartNoticeBusy||!client?.isReady())return;
 restartNoticeBusy=true;
 try{
 const rows=await require('./nitrado').restartSchedules();
 const names={ASTRAEOS:'ASTRAEOS OMEGA',RAGNAROK:'RAGNAROK PRIMAL CHAOS',DRAGONTOPIA:'DRAGONTOPIA'};
 const colors={ASTRAEOS:'#65ff49',RAGNAROK:'#ff4545',DRAGONTOPIA:'#d077ff'};
 const ordered=['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].map(map=>rows.find(r=>r.map===map)||{map,next:null});
 const now=Date.now(),ch=await client.channels.fetch('1461743308798951525');
 if(ch.guildId!=='1413520544657313904'||!ch.isTextBased())return;
 const remaining=r=>{if(!r.next)return '--:--';const m=Math.max(0,Math.ceil((r.next-now)/60000));return String(Math.floor(m/60)).padStart(2,'0')+':'+String(m%60).padStart(2,'0');};
 const svg='<svg xmlns="http://www.w3.org/2000/svg" width="1000" height="510"><rect width="1000" height="510" rx="24" fill="#100b26"/><text x="500" y="58" fill="#ffffff" font-size="35" font-family="sans-serif" font-weight="bold" text-anchor="middle">RESTART DES SERVEURS</text>'+ordered.map((r,i)=>{const y=85+i*122,c=colors[r.map];return '<rect x="30" y="'+y+'" width="940" height="108" rx="15" fill="#1b1436" stroke="'+c+'" stroke-width="3"/><text x="60" y="'+(y+44)+'" fill="'+c+'" font-family="sans-serif" font-size="28" font-weight="bold">'+names[r.map]+'</text><text x="60" y="'+(y+80)+'" fill="#ffffff" font-family="sans-serif" font-size="19">PROCHAIN RESTART DANS</text><text x="930" y="'+(y+75)+'" fill="'+c+'" font-family="monospace" font-size="62" text-anchor="end">'+remaining(r)+'</text>';}).join('')+'<text x="500" y="480" fill="#c6a5ff" font-family="sans-serif" font-size="26" text-anchor="middle">CMD EXTINCTION ARK</text></svg>';
 const background={embeds:[{}]};
 await require('./panel-photo').decorate(ch,'1587453989601943592',background);
 const sharp=require('sharp');
 const base=await sharp(background.files[0].attachment).resize({width:768,withoutEnlargement:true}).removeAlpha().png().toBuffer();
 const meta=await sharp(base).metadata(),frames=[];
 const clock=(r,t)=>{if(!r.next)return '--:--:--';const sec=Math.max(0,Math.ceil((r.next-t)/1000));return [Math.floor(sec/3600),Math.floor(sec/60)%60,sec%60].map(n=>String(n).padStart(2,'0')).join(':');};
 const frameStart=Date.now();
 for(let i=0;i<60;i++){
 const overlay='<svg xmlns="http://www.w3.org/2000/svg" width="'+meta.width+'" height="'+meta.height+'" viewBox="0 0 1536 1024" preserveAspectRatio="none">'+ordered.map((r,j)=>{const x=[279,778,1273][j],c=colors[r.map],bg=['#061b09','#200707','#180923'][j];return '<rect x="'+(x-165)+'" y="704" width="330" height="66" rx="8" fill="'+bg+'"/><text x="'+x+'" y="755" text-anchor="middle" fill="'+c+'" font-family="monospace" font-size="54" font-weight="bold">'+clock(r,frameStart+i*1000)+'</text>';}).join('')+'</svg>';
 frames.push(await sharp(base).composite([{input:Buffer.from(overlay)}]).removeAlpha().raw().toBuffer());
 }
 const gif=await sharp(Buffer.concat(frames),{raw:{width:meta.width,height:meta.height*frames.length,channels:3,pageHeight:meta.height}}).gif({delay:Array(60).fill(1000),loop:1,colours:128,dither:0,effort:1}).toBuffer();

 const urgent=ordered.filter(r=>r.next&&r.next-now<=180000&&r.next>now);
 const payload={embeds:[{title:'🔄 PROCHAINS REDÉMARRAGES',color:urgent.length?0xe74c3c:0x7949dd,image:{url:'attachment://restart.gif'},footer:{text:'Planning Nitrado • Actualisation toutes les minutes'}}],files:[{attachment:gif,name:'restart.gif'}],allowedMentions:{parse:[]}};
 const key='ark_restart_notice:panel',prior=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);
 const existing=prior?await ch.messages.fetch(prior.value).catch(()=>null):null;
 const msg=existing?await existing.edit({...payload,attachments:[]}):await ch.send(payload);
 await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);
 if(!existing)await msg.pin().catch(()=>{});
 for(const r of urgent){const alert='ark_restart_notice:alert:'+r.map+':'+r.next;if(await db.one('SELECT value FROM ark_system WHERE key=$1',[alert]))continue;const m=await ch.send({content:'@everyone ⚠️ '+names[r.map]+' redémarre <t:'+Math.floor(r.next/1000)+':R> !',allowedMentions:{parse:['everyone']}});await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[alert,m.id]);}
 console.log('ARK restart panel updated',msg.id,ordered.map(r=>r.map+':'+remaining(r)).join(' '));
 }finally{restartNoticeBusy=false;}
}

const moduleTimer=setInterval(()=>{restartNotice(client).catch(e=>console.warn('ARK restart notice',e.message));monthlyColor(client).catch(e=>console.warn('Monthly color',e.message));modules.tick(client).catch(()=>{});extinctionCasino.panel(client).catch(e=>console.warn('Casino panel',e.message));extinctionDuel.panels(client).catch(e=>console.warn('Duel panels',e.message));extinctionGiveaway.tick(client).catch(e=>console.warn('Extinction giveaway',e.message));extinctionLottery.tick(client).catch(e=>console.warn('Extinction lottery',e.message))},60000);moduleTimer.unref();
module.exports={start,status,tribePermissions,installedGuilds,accessibleGuilds,guildAccess,guildChannels,guildRoles,verify,createTicketChannel,closeTicketChannel,mirrorMessage,deliverRole,commands,adminGuilds,adminStructure,adminMessages,adminWebhooks,adminExtras,adminAction,stop:()=>{stopRiddles();stopJokes();stopVotes();clearInterval(auditTimer);clearInterval(moduleTimer);clearInterval(marketPanelTimer);client?.destroy()}};

