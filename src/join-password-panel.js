'use strict';
const CHANNEL='1417083558052499538';
const BUTTON='ark:request-join-password:v1';
const TITLE='🔐 Accès au serveur ARK';
const FLAGS=64;
function configured(env=process.env){const secret=String(env.ARK_JOIN_PASSWORD||'');const guildId=String(env.RCON_GUILD_ID||env.CMD_SEASON_GUILD_ID||'');return /^\d{15,22}$/.test(guildId)&&/^\d{4,20}$/.test(secret)?{secret,guildId}:null;}
function payload(){return {embeds:[{title:TITLE,description:'## 🔑 Connexion sécurisée\n🗺️ Astraeos • Ragnarok • Dragontopia\n\n**1.** Valide le règlement.\n**2.** Clique sur le bouton ci-dessous.\n**3.** Récupère ton mot de passe en privé.\n\n🔒 Seul toi peux voir la réponse.',color:0x1689e8,footer:{text:'CMD EXTINCTION ARK • Accès sécurisé'}}],components:[{type:1,components:[{type:2,style:1,custom_id:BUTTON,label:'Demande de mot de passe',emoji:{name:'🔑'}}]}],allowedMentions:{parse:[]}};}
function matches(msg,botId){return msg?.author?.id===botId&&msg.embeds?.[0]?.title===TITLE&&msg.components?.some(row=>row.components?.some(c=>c.customId===BUTTON||c.data?.custom_id===BUTTON));}
async function handle(i,env=process.env){if(!i.isButton?.()||i.customId!==BUTTON)return false;const cfg=configured(env);if(!cfg)return false;
 if(i.guildId!==cfg.guildId||i.channelId!==CHANNEL||!i.member){await i.reply({content:'Ce bouton est réservé au salon prévu sur CMD EXTINCTION ARK.',flags:FLAGS,allowedMentions:{parse:[]}});return true;}
 if(!i.member.roles?.cache?.has('1413523771922583642')&&!i.member.roles?.includes?.('1413523771922583642')){await i.reply({content:'🔒 Valide d’abord le règlement dans <#1413831016191365140> pour accéder au mot de passe.',flags:FLAGS,allowedMentions:{parse:[]}});return true;}
 await i.reply({content:'🔐 Mot de passe de connexion : **'+cfg.secret+'**',flags:FLAGS,allowedMentions:{parse:[]}});return true;}
let busy=false,confirmed=false;
async function ensure(client,db,env=process.env){const cfg=configured(env);if(!cfg||!client?.isReady()||busy)return false;busy=true;try{
 const ch=await client.channels.fetch(CHANNEL);if(!ch||ch.guildId!==cfg.guildId||![0,5].includes(ch.type))throw Error('invalid_channel');
 const key='ark_join_password_panel:'+cfg.guildId+':'+CHANNEL;const old=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);let msg;
 if(old){try{msg=await ch.messages.fetch(old.value);}catch(e){if(Number(e.code)!==10008)throw e;}}
 if(msg&&!matches(msg,client.user.id))throw Error('invalid_panel_owner');
 if(!msg){const recent=await ch.messages.fetch({limit:50});msg=recent.find(m=>matches(m,client.user.id));}
 if(!msg||!confirmed){const p=await require('./panel-photo').decorate(ch,'1484137690281672797',payload()).catch(e=>{console.warn('Password panel photo',e.message);return payload()});if(!msg)msg=await ch.send(p);else await msg.edit({...p,attachments:[]});}
 if(!old||old.value!==msg.id)await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);
 if(!msg.pinned)await msg.pin();
 const verified=await ch.messages.fetch({message:msg.id,force:true});if(!verified?.pinned)throw Error('pin_not_verified');
 if(!confirmed){console.log('ARK password panel published channel='+CHANNEL+' message='+msg.id+' pinned=true guild='+cfg.guildId);confirmed=true;}
 return true;
 }finally{busy=false;}}
module.exports={CHANNEL,BUTTON,payload,handle,ensure};
