'use strict';
const {createHash}=require('node:crypto');
const GUILD='1413520544657313904',CHANNEL='1415000078162333747',SOURCE='1588292758655996144';
const PREFIX='ark-platform:v1:';
const PLATFORMS=Object.freeze({
 playstation:{label:'PlayStation',id:'1415221905111388270',style:1},
 xbox:{label:'Xbox',id:'1415221740853919795',style:3},
 windows:{label:'Windows',id:'1429829971483955311',style:4},
 steam:{label:'Steam',id:'1429829858401193985',style:2}
});
const DANGEROUS=['Administrator','ManageGuild','ManageRoles','ManageChannels','BanMembers','KickMembers','ManageWebhooks','ModerateMembers','MentionEveryone'];
const key='ark_platform_panel:'+GUILD+':'+CHANNEL;
const archiveKey='ark_platform_image:'+SOURCE;
function components(){return [{type:1,components:Object.entries(PLATFORMS).map(([name,p])=>({type:2,style:p.style,label:p.label,custom_id:PREFIX+name}))}]}
function isImage(a){return a&&(/^image\//i.test(a.contentType||'')||/\.(png|jpe?g|webp|gif)$/i.test(a.name||''))}
function roleAllowed(role,me){return Boolean(role&&me&&role.id!==GUILD&&!role.managed&&me.permissions.has('ManageRoles')&&me.roles.highest.comparePositionTo(role)>0&&!DANGEROUS.some(p=>role.permissions.has(p)))}
function ours(m,client){return m?.author?.id===client.user.id&&m.components?.some(row=>row.components?.some(c=>String(c.customId||c.custom_id||'').startsWith(PREFIX)))}
async function archive(ch,db){
 const saved=await db.one('SELECT value FROM ark_system WHERE key=$1',[archiveKey]);
 if(saved){const a=JSON.parse(saved.value);const bytes=Buffer.from(a.data,'base64');if(bytes.length&&createHash('sha256').update(bytes).digest('hex')===a.sha)return {bytes,name:a.name};throw Error('Archive image invalide')}
 let source=await ch.messages.fetch(SOURCE).catch(e=>{if(Number(e.code)===10008)return null;throw e});
 let a=source?.attachments?.find(isImage);
 if(!a){const recent=await ch.messages.fetch({limit:100});for(const m of recent.values()){a=m.attachments?.find(a=>a.id===SOURCE&&isImage(a));if(a)break}}
 const url=a?.url||source?.embeds?.find(e=>e.image?.url)?.image?.url;
 if(!url)throw Error('Image source introuvable dans le salon');
 const parsed=new URL(url);if(parsed.protocol!=='https:'||!['cdn.discordapp.com','media.discordapp.net'].includes(parsed.hostname))throw Error('Source image non Discord');
 const response=await fetch(url,{signal:AbortSignal.timeout(15000)});if(!response.ok)throw Error('Image HTTP '+response.status);
 const bytes=Buffer.from(await response.arrayBuffer());if(!bytes.length||bytes.length>10*1024*1024)throw Error('Taille image invalide');
 const mime=(response.headers.get('content-type')||a?.contentType||'').split(';')[0];
 const ext={'image/png':'png','image/jpeg':'jpg','image/webp':'webp','image/gif':'gif'}[mime]||(/\.(png|jpg|jpeg|gif|webp)$/i.exec(a?.name||'')?.[1]?.toLowerCase());
 if(!ext)throw Error('Format image non pris en charge');
 const name='plateformes.'+ext,sha=createHash('sha256').update(bytes).digest('hex');
 await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[archiveKey,JSON.stringify({name,sha,data:bytes.toString('base64')})]);
 console.log('ARK platform image archived source='+SOURCE+' bytes='+bytes.length);
 return {bytes,name};
}
let busy=false;
async function ensure(client,db){
 if(busy||!client?.isReady())return false;busy=true;
 try{
  const ch=await client.channels.fetch(CHANNEL);
  if(!ch?.messages||!ch.send||ch.guildId!==GUILD)throw Error('Salon plateformes inaccessible');
  const guild=ch.guild,me=await guild.members.fetchMe();
  const checks=await Promise.all(Object.entries(PLATFORMS).map(async([name,p])=>({name,ok:roleAllowed(await guild.roles.fetch(p.id),me)})));
  console.log('ARK platform roles '+checks.map(c=>c.name+'='+c.ok).join(' '));
  const image=await archive(ch,db);
  return await db.tx(async()=>{
   await db.query('SELECT pg_advisory_xact_lock(1415000,782163)');
   const old=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);
   let msg=old?.value?await ch.messages.fetch(old.value).catch(e=>{if(Number(e.code)===10008)return null;throw e}):null;
   if(!ours(msg,client)){const recent=await ch.messages.fetch({limit:50});msg=recent.find(m=>ours(m,client))||null}
   const payload={content:'',embeds:[],components:components(),allowedMentions:{parse:[]}};
   if(msg){if(msg.attachments?.some(a=>a.name===image.name))msg=await msg.edit(payload);else msg=await msg.edit({...payload,attachments:[],files:[{attachment:image.bytes,name:image.name}]})}
   else msg=await ch.send({...payload,files:[{attachment:image.bytes,name:image.name}],nonce:createHash('sha256').update(key).digest('hex').slice(0,24),enforceNonce:true});
   await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);
   console.log('ARK platform panel ready channel='+CHANNEL+' message='+msg.id+' buttons=4');
   return true;
  });
 }finally{busy=false}
}
const queues=new Map();
async function handle(i){
 if(!i.isButton?.()||!i.customId?.startsWith(PREFIX))return false;
 const name=i.customId.slice(PREFIX.length),p=Object.hasOwn(PLATFORMS,name)?PLATFORMS[name]:null;
 if(!p||i.guildId!==GUILD||i.channelId!==CHANNEL||i.message?.author?.id!==i.client?.user?.id){await i.reply({content:'Ce bouton est réservé au panneau des plateformes.',flags:64});return true}
 await i.deferReply({flags:64});
 const q=i.user.id+':'+p.id;
 const job=(queues.get(q)||Promise.resolve()).catch(()=>{}).then(async()=>{
  try{
   const guild=i.guild,role=await guild.roles.fetch(p.id),me=await guild.members.fetchMe();
   if(!roleAllowed(role,me)){await i.editReply('❌ Le bot ne peut pas attribuer ce rôle. Contacte le staff.');return}
   const member=await guild.members.fetch({user:i.user.id,force:true});
   if(member.roles.cache.has(p.id)){await member.roles.remove(role,'Sélection personnelle de plateforme CMD EXTINCTION');await i.editReply('✅ Rôle **'+p.label+'** retiré.')}
   else{await member.roles.add(role,'Sélection personnelle de plateforme CMD EXTINCTION');await i.editReply('✅ Rôle **'+p.label+'** activé !')}
  }catch(e){console.warn('ARK platform toggle',e.code||e.name);await i.editReply('❌ Impossible de modifier ton rôle. Réessaie ou contacte le staff.')}
 });
 queues.set(q,job);try{await job}finally{if(queues.get(q)===job)queues.delete(q)}
 return true;
}
module.exports={GUILD,CHANNEL,SOURCE,PREFIX,PLATFORMS,components,roleAllowed,handle,ensure};
