'use strict';
const path=require('node:path');
const {request}=require('./inventory');
const CHANNEL='1520552616046759976';
const REVIEW='1587138755762856077';
const GUILD='1413520544657313904';
const PREFIX='ark-wl:v1:';
const FLAGS=64;
const MAPS={
 ASTRAEOS:{label:'Astraeos • Omega',title:'ASTRAEOS',color:0x9b59db,style:1,emoji:'🟣',asset:'astraeos.webp'},
 RAGNAROK:{label:'Ragnarok • Primal Chaos',title:'RAGNAROK',color:0xe34b36,style:4,emoji:'🔥',asset:'ragnarok.webp'},
 DRAGONTOPIA:{label:'Dragontopia',title:'DRAGONTOPIA',color:0x199b70,style:3,emoji:'🐉',asset:'dragontopia.webp'}
};
const validMap=map=>Object.hasOwn(MAPS,map);
const validEOS=eos=>typeof eos==='string'&&/^[a-f0-9]{32}$/i.test(eos);
const normalizePlatform=value=>{const platforms={pc:'PC',steam:'PC',xbox:'Xbox',ps5:'PlayStation',psn:'PlayStation',playstation:'PlayStation'};const key=String(value).trim().toLowerCase();return Object.hasOwn(platforms,key)?platforms[key]:undefined;};
const platformOptions=[{label:'PlayStation (PS5)',value:'PlayStation',emoji:{name:'🎮'}},{label:'Xbox',value:'Xbox',emoji:{name:'🟢'}},{label:'PC / Steam / Windows',value:'PC',emoji:{name:'🖥️'}}];
const selectPlatform=map=>({content:'**'+MAPS[map].label+'** — Choisis ta plateforme :',flags:FLAGS,components:[{type:1,components:[{type:3,custom_id:PREFIX+'platform:'+map,placeholder:'Sélectionne ta plateforme',min_values:1,max_values:1,options:platformOptions}]}],allowedMentions:{parse:[]}});
const PANEL_DESCRIPTION='Demande ton accès sur cette carte. Sélectionne ta plateforme, puis indique ton identifiant de plateforme (PSN, gamertag Xbox ou nom Steam). Le bot recherche ton identité ; un administrateur valide ta demande.\n\n**Crossplay :** PC • PlayStation • Xbox';
const sn=s=>String(s??'').slice(0,200).replace(/[\r\n]/g,' ');
const publicText={pending:'Ta demande attend la validation du staff.',processing:'Un administrateur traite ta demande.',awaiting_identity:'Ta demande a été acceptée avec ton identifiant de plateforme. Aucun EOS ni connexion préalable ne sont nécessaires pour déposer ou valider la demande. L’accès réel au serveur reste à confirmer.',unconfirmed:'Le staff a accepté ta demande. La confirmation de l’ajout sur le serveur est encore en attente.',approved:'Inscription native indiquée comme confirmée. L’accès sans mot de passe doit être vérifié séparément.',cancelled:'Cette demande a été annulée. Tu peux en créer une autre.',refused:'La demande précédente a été refusée.'};
const statusLabel={pending:'⏳ À valider',processing:'⏳ Traitement en cours',awaiting_identity:'🕓 Acceptée — activation serveur en attente',unconfirmed:'🕓 Acceptée — inscription serveur non confirmée',approved:'✅ Inscription native confirmée (accès à vérifier)',cancelled:'↩️ Annulée',refused:'❌ Refusée'};
const button=(id,label,style,emoji)=>({type:2,custom_id:PREFIX+id,label,style,...(emoji?{emoji:{name:emoji}}:{})});
function panel(map){
 const m=MAPS[map],name='whitelist-'+m.asset;
 return {embeds:[{color:m.color,title:m.emoji+' WHITELIST — '+m.label,description:PANEL_DESCRIPTION,image:{url:'attachment://'+name},footer:{text:'CMD EXTINCTION • BOT ARK'}}],files:[{attachment:path.join(__dirname,'whitelist-assets',m.asset),name}],components:[{type:1,components:[button('apply:'+map,'Demander — '+m.title,m.style,'🔐'),button('status:'+map,'Ma demande',2,'📋')]}],allowedMentions:{parse:[]}};
}
const hasButton=(message,id)=>message?.components?.some(row=>row.components?.some(c=>c.customId===id||c.data?.custom_id===id));
function reviewPayload(row){
 const m=MAPS[row.map];
 const fields=[{name:'Joueur Discord',value:'<@'+row.user_id+'>',inline:true},{name:'Plateforme',value:sn(row.platform),inline:true},{name:row.platform==='Xbox'?'Gamertag Xbox':row.platform==='PlayStation'?'Identifiant PSN':'Nom Steam',value:sn(row.player)},{name:'EOS ID',value:validEOS(row.eos)?row.eos:'Identification automatique en attente (aucune saisie demandée au joueur)'},{name:'Identité',value:row.link_verified?'Compte déjà lié et vérifié':validEOS(row.eos)?'Identifiant proposé — vérifier l’identité du joueur avant d’accepter':'Recherche automatique via les connexions serveur'},{name:'État',value:statusLabel[row.state]||row.state}];
 if(row.actor)fields.push({name:'Administrateur',value:'<@'+row.actor+'>'});
 if(row.character_name)fields.push({name:'Personnage ARK',value:sn(row.character_name)});
 if(row.note)fields.push({name:'Information serveur',value:sn(row.note)});
 const actions=row.state==='pending'?[button('approve:'+row.id,'Accepter',3,'✅'),button('refuse:'+row.id,'Refuser',4,'❌')]:row.state==='awaiting_identity'?[button('character:'+row.id,'Nom personnage ARK',2,'🦖'),button('platformtry:'+row.id,'Récupérer EOS',1,'🔎'),button('candidate:'+row.id,'Vérifier joueur unique',2,'👤'),button('revoke:'+row.id,'Annuler la demande',4,'↩️')]:row.state==='unconfirmed'?[button('character:'+row.id,'Nom personnage ARK',2,'🦖'),button('platformtry:'+row.id,'Récupérer EOS',1,'🔎'),button('candidate:'+row.id,'Vérifier joueur unique',2,'👤'),button('revoke:'+row.id,'Annuler la demande',4,'↩️')]:[];
 return {embeds:[{color:m.color,title:m.emoji+' WHITELIST — '+m.label,description:'Demande #'+row.id,fields,footer:{text:'CMD EXTINCTION • VALIDATION PRIVÉE'},timestamp:new Date(row.created_at).toISOString()}],components:actions.length?[{type:1,components:actions}]:[],allowedMentions:{parse:[]}};
}
function isReviewPrivate(ch,botId){
 if(!ch||ch.id!==REVIEW||ch.guildId!==GUILD||!ch.isTextBased?.()||!ch.guild)return false;
 const everyone=ch.guild.roles.everyone;
 if(ch.permissionsFor(everyone)?.has(1024n))return false;
 for(const role of ch.guild.roles.cache.values()){
  if(role.id===everyone.id||role.permissions.has(8n)||(role.managed&&role.tags?.botId===botId))continue;
  if(ch.permissionsFor(role)?.has(1024n))return false;
 }
 for(const ow of ch.permissionOverwrites?.cache?.values()||[]){
  if(ow.type!==1||ow.id===botId||!ow.allow.has(1024n))continue;
  const member=ch.guild.members.cache.get(ow.id);
  if(!member?.permissions.has(8n))return false;
 }
 return true;
}
async function reviewChannel(client){
 const ch=await client.channels.fetch(REVIEW);
 if(ch?.guildId===GUILD){for(const ow of ch.permissionOverwrites?.cache?.values()||[]){if(ow.type===1&&ow.id!==client.user.id&&ow.allow.has(1024n)&&!ch.guild.members.cache.has(ow.id))await ch.guild.members.fetch(ow.id).catch(()=>{});}}
 if(!isReviewPrivate(ch,client.user.id))throw Error('review_not_private');
 return ch;
}
let initialized;
function init(db){
 if(!initialized)initialized=db.query(`CREATE TABLE IF NOT EXISTS ark_whitelist_requests (
 id bigserial PRIMARY KEY, guild_id text NOT NULL, user_id text NOT NULL, map text NOT NULL,
 eos text NOT NULL, player text NOT NULL, platform text NOT NULL, link_verified boolean NOT NULL DEFAULT false,
 state text NOT NULL DEFAULT 'pending', actor text, note text, review_message text,
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
 );
 DROP INDEX IF EXISTS ark_whitelist_active_user;
 CREATE INDEX IF NOT EXISTS ark_whitelist_user_lookup ON ark_whitelist_requests(guild_id,map,user_id,id DESC);
 ALTER TABLE ark_whitelist_requests ADD COLUMN IF NOT EXISTS character_name text;
 DROP INDEX IF EXISTS ark_whitelist_active_eos;
 CREATE UNIQUE INDEX ark_whitelist_active_eos ON ark_whitelist_requests(guild_id,map,lower(eos))
 WHERE eos <> '' AND state IN ('processing','unconfirmed','approved');`).catch(e=>{initialized=null;throw e;});
 return initialized;
}
async function latest(db,user,map){return db.one('SELECT * FROM ark_whitelist_requests WHERE guild_id=$1 AND user_id=$2 AND map=$3 ORDER BY id DESC LIMIT 1',[GUILD,user,map]);}
function statusText(row,map){return '**'+MAPS[map].label+'**\n'+(row?publicText[row.state]||'Demande enregistrée.':'Tu n’as pas encore demandé cette whitelist.');}
async function getLinked(db,user){return db.one('SELECT game_id,platform,verified FROM ark_members WHERE guild_id=$1 AND user_id=$2',[GUILD,user]);}
function modal(map,platform){
 if(!validMap(map)||!platformOptions.some(p=>p.value===platform))throw Error('invalid_platform');
 return {custom_id:PREFIX+'submit:'+map+':'+platform,title:'Whitelist — '+MAPS[map].title,components:[{type:1,components:[{type:4,custom_id:'player',label:platform==='Xbox'?'Gamertag Xbox':platform==='PlayStation'?'Identifiant PSN':'Nom Steam',style:1,required:true,max_length:80}]},{type:1,components:[{type:4,custom_id:'character',label:'Nom du personnage ARK en jeu',style:1,required:true,min_length:1,max_length:80}]}]};
}
function characterModal(row){
 return {custom_id:PREFIX+'savecharacter:'+row.id,title:'Nom du personnage ARK',components:[{type:1,components:[{type:4,custom_id:'character',label:'Nom exact du personnage en jeu',style:1,required:true,min_length:1,max_length:80,...(row.character_name?{value:row.character_name}:{})}]}]};
}
function staffModal(row){
 return {custom_id:PREFIX+'setid:'+row.id,title:'Vérifier l’identité ARK',components:[{type:1,components:[{type:4,custom_id:'eos',label:'EOS ID vérifié (32 caractères)',style:1,required:true,min_length:32,max_length:32,...(validEOS(row.eos)?{value:row.eos}:{})}]}]};
}
function onlineEOS(list,player){
 const target=String(player).trim().toLowerCase();
 const found=new Set(String(list||'').split(/\r?\n/).map(line=>line.match(/^\s*\d+\.\s+(.+),\s*([a-f0-9]{32})\s*$/i)).filter(m=>m&&m[1].trim().toLowerCase()===target).map(m=>m[2].toLowerCase()));
 return found.size===1?[...found][0]:'';
}
async function resolveIdentity(db,user,map,player,platform,env=process.env,call=request,logLookup=require('./whitelist-native').lookupLoggedEOS){
 const linked=await getLinked(db,user);
 if(linked?.verified&&validEOS(linked.game_id)&&normalizePlatform(linked.platform)===platform){
  const known=await db.one("SELECT id FROM ark_whitelist_requests WHERE guild_id=$1 AND user_id=$2 AND lower(player)=lower($3) AND platform=$4 AND lower(eos)=$5 LIMIT 1",[GUILD,user,player,platform,linked.game_id.toLowerCase()]);
  if(known)return {eos:linked.game_id.toLowerCase(),verified:true};
 }
 let eos='';
 const server=serverFor(map,env);
 if(server){try{eos=onlineEOS(await call(server,'ListPlayers'),player);}catch{}}
 if(!eos){try{eos=await logLookup(db,map,player,env);}catch{}}
 if(!validEOS(eos))return {eos:'',verified:false};
 eos=eos.toLowerCase();
 const owner=await db.one('SELECT user_id FROM ark_members WHERE guild_id=$1 AND verified AND lower(game_id)=$2 AND user_id<>$3',[GUILD,eos,user]);
 return {eos:owner?'':eos,verified:false};
}
const reviewLocks=new Map();
function publishReview(client,db,row){
 const key=String(row.id);const prior=reviewLocks.get(key);if(prior)return prior;
 const p=publishReviewOnce(client,db,row).finally(()=>reviewLocks.delete(key));reviewLocks.set(key,p);return p;
}
async function publishReviewOnce(client,db,row){
 const ch=await reviewChannel(client);
 let msg;
 if(row.review_message){
  try{msg=await ch.messages.fetch(row.review_message);}catch(e){if(Number(e.code)!==10008)throw e;}
  if(msg?.author?.id!==client.user.id)msg=null;
 }
 if(!msg){
  const messages=await ch.messages.fetch({limit:50});
  msg=messages.find(m=>m.author.id===client.user.id&&m.embeds?.[0]?.description==='Demande #'+row.id&&m.embeds?.[0]?.footer?.text==='CMD EXTINCTION • VALIDATION PRIVÉE');
 }
 if(msg)await msg.edit(reviewPayload(row));else msg=await ch.send(reviewPayload(row));
 if(row.review_message!==msg.id)await db.query('UPDATE ark_whitelist_requests SET review_message=$2 WHERE id=$1',[row.id,msg.id]);
 return msg.id;
}
async function notify(client,row){
 try{const user=await client.users.fetch(row.user_id);await user.send({content:statusText(row,row.map)+'\nCMD EXTINCTION • BOT ARK',allowedMentions:{parse:[]}});}catch{/* Ma demande always remains available. */}
}
function serverFor(map,env=process.env){
 if(!validMap(map))return null;
 const p='RCON_'+map+'_';
 const server={host:env[p+'HOST'],port:Number(env[p+'PORT']),password:env[p+'PASSWORD']||env.RCON_PASSWORD};
 return server.host&&server.port>0&&server.password?server:null;
}
function whitelistResult(reply){
 const value=String(reply||'').trim();
 if(/error|unknown|invalid|fail|not found|not allowed|unrecognized|could not|not added|unable/i.test(value))return 'failed';
 if(/already (?:on|in|whitelisted|added)|successfully (?:added|whitelisted)|(?:player|account|id).{0,80}(?:added to (?:the )?whitelist|whitelisted)|added to (?:the )?(?:white ?list|no.?check list)/i.test(value))return 'confirmed';
 return 'uncertain';
}
async function nativeAdd(row,env=process.env,call=request,verify=require('./whitelist-native').verifyNative){
 if(!validMap(row.map)||!validEOS(row.eos))throw Error('invalid_identity');
 const server=serverFor(row.map,env);
 if(!server)return {state:'unconfirmed',note:'RCON non configuré pour cette carte.'};
 let result='uncertain';
 try{result=whitelistResult(await call(server,'AllowPlayerToJoinNoCheck '+row.eos.toLowerCase()));}catch{}
 if(await verify(row.map,row.eos,env).catch(()=>false))return {state:'approved',note:'Identifiant vérifié dans la liste native Nitrado.'};
 return {state:'unconfirmed',note:result==='failed'?'Commande refusée par le serveur. Contrôler Nitrado, puis relancer.':'Commande envoyée ou réponse incertaine. Vérifier la liste native avant de confirmer.'};
}
async function syncPlatformRequest(db,row,env=process.env){
 if(!['awaiting_identity','unconfirmed'].includes(row.state))return row;
 // ASA's native admission list is keyed by game ID, not a Discord nickname.
 // Never send an unverified Xbox/PSN/Steam display name to RCON.
 let eos=validEOS(row.eos)?row.eos:'';
 if(!eos){
  // ListPlayers on ASA may expose the platform account name instead of the character name.
  const platformMatch=await resolveIdentity(db,row.user_id,row.map,row.player,row.platform,env).catch(()=>null);
  if(platformMatch&&validEOS(platformMatch.eos))eos=platformMatch.eos;
  if(!eos&&row.character_name&&row.character_name.trim().toLowerCase()!==row.player.trim().toLowerCase()){
   const characterMatch=await resolveIdentity(db,row.user_id,row.map,row.character_name,row.platform,env).catch(()=>null);
   if(characterMatch&&validEOS(characterMatch.eos))eos=characterMatch.eos;
  }
 }
 if(!eos){
  const lookupName=String(row.character_name||row.player).slice(0,60);
  const server=serverFor(row.map,env);
  let detail='RCON non configuré pour cette carte.';
  if(server){
   try{
    const list=String(await request(server,'ListPlayers'));
    const matches=list.split(/\r?\n/).filter(line=>/^\s*\d+\.\s+.+,\s*[a-f0-9]{32}\s*$/i.test(line));
    detail=matches.length?'RCON voit '+matches.length+' joueur(s), mais aucun EOS unique pour ce personnage. Vérifier le nom exact affiché en jeu.':/no players connected|aucun joueur/i.test(list)?'RCON répond : aucun joueur connecté sur cette carte. Vérifier le serveur RCON ciblé.':'RCON répond, mais ListPlayers ne fournit pas de joueurs au format attendu. Vérifier la connexion RCON et le format ASA.';
   }catch(e){detail='Échec de la commande RCON ListPlayers ('+String(e.code||e.name||'erreur').slice(0,30)+').';}
  }
  const note='EOS introuvable pour le personnage ARK « '+lookupName+' » sur '+row.map+'. '+detail+' Aucune inscription native effectuée.';
  return await db.one("UPDATE ark_whitelist_requests SET note=$2,updated_at=now() WHERE id=$1 AND state IN ('awaiting_identity','unconfirmed') RETURNING *",[row.id,note])||row;
 }
 const claimed=await db.one("UPDATE ark_whitelist_requests SET state='processing',eos=$2,updated_at=now() WHERE id=$1 AND state IN ('awaiting_identity','unconfirmed') RETURNING *",[row.id,eos]);
 if(!claimed)return (await db.one('SELECT * FROM ark_whitelist_requests WHERE id=$1',[row.id]))||row;
 let result;
 try{result=await nativeAdd(claimed,env);}
 catch(e){console.warn('ARK whitelist native sync failed',row.id,e.code||e.name);result={state:'unconfirmed',note:'Échec technique de synchronisation native. Nouvelle vérification nécessaire.'};}
 return await db.one("UPDATE ark_whitelist_requests SET state=$2,note=$3,updated_at=now() WHERE id=$1 AND state='processing' RETURNING *",[row.id,result.state,result.note])||claimed;
}
async function reply(i,content){return i.reply({content,flags:FLAGS,allowedMentions:{parse:[]}});}
function scoped(i,channel){return i.guildId===GUILD&&i.channelId===channel&&Boolean(i.member);}
async function handle(i,db,env=process.env){
 if(!i.customId?.startsWith(PREFIX)||!(i.isButton?.()||i.isModalSubmit?.()||i.isStringSelectMenu?.()))return false;
 const [action,arg,choice]=i.customId.slice(PREFIX.length).split(':');
 if(!['apply','platform','status','submit','approve','refuse','revoke','cancel','check','retry','confirm','lookup','platformtry','candidate','confirmcandidate','character','savecharacter','identity','setid'].includes(action))return false;
 if(String(env.RCON_GUILD_ID||'')!==GUILD){await reply(i,'Whitelist indisponible ici.');return true;}
 try{
  await init(db);
  if(['apply','platform','status','submit','cancel'].includes(action)){
   if(!scoped(i,CHANNEL)||!validMap(arg)){await reply(i,'Utilise le salon whitelist prévu.');return true;}
   const prior=await latest(db,i.user.id,arg);
   if(action==='cancel'){
    const target=await db.one("UPDATE ark_whitelist_requests SET state='cancelled',note='Annulée par le joueur.',updated_at=now() WHERE id=$1 AND guild_id=$2 AND user_id=$3 AND map=$4 AND state IN ('pending','awaiting_identity') RETURNING *",[choice,GUILD,i.user.id,arg]);
    if(target)await publishReview(i.client,db,target).catch(()=>{});
    await reply(i,target?'Demande annulée. Tu peux refaire une demande avec le bon compte.':'Impossible d’annuler cette demande : elle est peut-être déjà active sur le serveur. Contacte le staff.');return true;
   }
   if(action==='status'){await i.reply({content:statusText(prior,arg),flags:FLAGS,components:prior&&['pending','awaiting_identity'].includes(prior.state)?[{type:1,components:[button('cancel:'+arg+':'+prior.id,'Annuler / corriger ma demande',4,'↩️'),button('apply:'+arg,'Autre compte ARK',2,'➕')]}]:[{type:1,components:[button('apply:'+arg,'Autre compte ARK',2,'➕')]}],allowedMentions:{parse:[]}});return true;}
   if(action==='apply'&&i.isButton()){
    await i.reply(selectPlatform(arg));return true;
   }
   if(action==='platform'&&i.isStringSelectMenu?.()){
    const platform=i.values?.[0];
    if(i.values?.length!==1||!platformOptions.some(p=>p.value===platform)){await reply(i,'Choisis une plateforme valide.');return true;}
    await i.showModal(modal(arg,platform));return true;
   }
   if(action!=='submit'||!i.isModalSubmit()){await reply(i,'Demande invalide.');return true;}
   await i.deferReply({flags:FLAGS});
   const player=i.fields.getTextInputValue('player').trim(),character=i.fields.getTextInputValue('character').trim(),platform=platformOptions.some(p=>p.value===choice)?choice:undefined;
   if(!player||player.length>80||!character||character.length>80||!platform){await i.editReply('Réouvre le formulaire et sélectionne ta plateforme.');return true;}
   // Confirm privacy before recording personal data.
   await reviewChannel(i.client);
   const identity=await resolveIdentity(db,i.user.id,arg,character,platform,env);
   if(identity.error){await i.editReply(identity.error);return true;}
   const eos=identity.eos;
   const duplicate=await db.one("SELECT * FROM ark_whitelist_requests WHERE guild_id=$1 AND map=$2 AND user_id=$3 AND lower(player)=lower($4) AND platform=$5 AND state IN ('pending','processing','awaiting_identity','unconfirmed','approved') ORDER BY id DESC LIMIT 1",[GUILD,arg,i.user.id,player,platform]);
   if(duplicate){const refreshed=await db.one("UPDATE ark_whitelist_requests SET character_name=$2,updated_at=now() WHERE id=$1 AND state IN ('pending','awaiting_identity','unconfirmed') RETURNING *",[duplicate.id,character]);const current=await syncPlatformRequest(db,refreshed||duplicate,env);let published=true;try{await publishReview(i.client,db,current);}catch(e){published=false;console.warn('ARK whitelist duplicate review publish',current.id,e.code||e.name);}await i.editReply((published?'Demande existante retrouvée et synchronisée avec le salon de validation.':'Demande existante retrouvée, mais publication dans le salon de validation impossible pour le moment.')+'\n'+statusText(current,arg)+'\nLa validation Discord ne garantit pas encore l’inscription Nitrado.');return true;}
   let row;
   try{row=await db.one('INSERT INTO ark_whitelist_requests(guild_id,map,user_id,eos,player,platform,link_verified,character_name) VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *',[GUILD,arg,i.user.id,eos,player,platform,identity.verified,character]);}catch(e){if(e.code!=='23505')throw e;row=await db.one("SELECT * FROM ark_whitelist_requests WHERE guild_id=$1 AND map=$2 AND user_id=$3 AND platform=$4 AND lower(player)=lower($5) ORDER BY id DESC LIMIT 1",[GUILD,arg,i.user.id,platform,player]);if(row)await publishReview(i.client,db,row).catch(e=>console.warn('ARK whitelist conflict review publish',e.code||e.name));await i.editReply('Une demande existante a été retrouvée.\n'+statusText(row,arg));return true;}
   let published=true;try{await publishReview(i.client,db,row);}catch(e){published=false;console.warn('ARK whitelist review pending',e.code||e.name);}
   await i.editReply({content:published?'✅ **'+MAPS[arg].label+'** — demande envoyée au staff.\n'+statusText(row,arg):'**'+MAPS[arg].label+'** — demande enregistrée. Envoi au staff en attente.',components:[{type:1,components:[button('status:'+arg,'Voir mon statut',2,'📋')]}]});
   return true;
  }
  if(!(i.isButton()||(['setid','savecharacter'].includes(action)&&i.isModalSubmit?.()))||!scoped(i,REVIEW)||!i.memberPermissions?.has(8n)||!/^\d+$/.test(arg)){await reply(i,'Action réservée aux administrateurs.');return true;}
  await reviewChannel(i.client);
  if(!['identity','character','savecharacter'].includes(action))await i.deferReply({flags:FLAGS});
  let row=await db.one('SELECT * FROM ark_whitelist_requests WHERE id=$1 AND guild_id=$2',[arg,GUILD]);
  if(!row||!validMap(row.map)||(!['setid','savecharacter','confirmcandidate'].includes(action)&&(row.review_message!==i.message?.id||i.message?.author?.id!==i.client.user.id))){if(action==='identity')await reply(i,'Demande introuvable.');else await i.editReply('Demande introuvable.');return true;}
  if(action==='character'){
   if(!['awaiting_identity','unconfirmed'].includes(row.state)){await reply(i,'Demande déjà traitée.');return true;}
   await i.showModal(characterModal(row));return true;
  }
  if(action==='savecharacter'){
   if(!i.isModalSubmit?.()||!['awaiting_identity','unconfirmed'].includes(row.state)){await reply(i,'Demande non modifiable.');return true;}
   const name=String(i.fields.getTextInputValue('character')||'').trim();
   if(!name||name.length>80){await reply(i,'Nom de personnage invalide.');return true;}
   row=await db.one("UPDATE ark_whitelist_requests SET character_name=$2,updated_at=now() WHERE id=$1 AND state IN ('awaiting_identity','unconfirmed') RETURNING *",[arg,name]);
   await publishReview(i.client,db,row);
   await reply(i,'Personnage ARK enregistré : '+name+'. Vérifie que le personnage connecté appartient au bon compte avant de cliquer sur « Récupérer EOS ».');
   return true;
  }
  if(action==='candidate'||action==='confirmcandidate'){
   if(!['awaiting_identity','unconfirmed'].includes(row.state)){await i.editReply('Demande déjà traitée.');return true;}
   const server=serverFor(row.map,env);
   if(!server){await i.editReply('RCON non configuré pour '+row.map+'.');return true;}
   let list;
   try{list=String(await request(server,'ListPlayers'));}
   catch(e){await i.editReply('Impossible de lire les joueurs connectés sur '+row.map+'.');return true;}
   const players=list.split(/\r?\n/).map(line=>line.match(/^\s*\d+\.\s+(.+),\s*([a-f0-9]{32})\s*$/i)).filter(Boolean);
   if(players.length!==1){await i.editReply('Vérification refusée : '+players.length+' joueurs identifiables. Cette méthode nécessite exactement un joueur connecté.');return true;}
   const candidate=players[0][2].toLowerCase();
   if(action==='candidate'){
    await i.editReply({content:'⚠️ Vérification manuelle obligatoire : un joueur est connecté sur '+row.map+' sous le nom « '+players[0][1].trim().slice(0,70)+' ». EOS candidat : '+candidate+'. Confirme son identité Xbox/PSN/Steam avec lui avant de continuer. Ce bouton ne prouve PAS la propriété du compte.',components:[{type:1,components:[button('confirmcandidate:'+row.id,'Confirmer identité vérifiée',4,'⚠️')]}]});
    return true;
   }
   const owner=await db.one("SELECT user_id FROM ark_members WHERE guild_id=$1 AND verified AND lower(game_id)=$2 AND user_id<>$3",[GUILD,candidate,row.user_id]);
   const other=await db.one("SELECT id FROM ark_whitelist_requests WHERE guild_id=$1 AND lower(eos)=$2 AND user_id<>$3 AND state IN ('processing','unconfirmed','approved') LIMIT 1",[GUILD,candidate,row.user_id]);
   if(owner||other){await i.editReply('EOS déjà associé à un autre compte : attribution refusée.');return true;}
   const claimed=await db.one("UPDATE ark_whitelist_requests SET eos=$2,updated_at=now() WHERE id=$1 AND state IN ('awaiting_identity','unconfirmed') RETURNING *",[row.id,candidate]);
   if(!claimed){await i.editReply('Demande modifiée entre-temps.');return true;}
   const current=await syncPlatformRequest(db,claimed,env);
   await publishReview(i.client,db,current);
   await i.editReply(current.state==='approved'?'EOS inscrit et vérifié dans la liste Nitrado.':'EOS associé après confirmation administrateur. Inscription Nitrado non confirmée : '+(current.note||''));
   return true;
  }
  if(action==='platformtry'){
   if(!['awaiting_identity','unconfirmed'].includes(row.state)){await i.editReply('Demande déjà traitée.');return true;}
   const current=await syncPlatformRequest(db,row,env);
   await publishReview(i.client,db,current);
   if(current.state==='approved')await notify(i.client,current);
   await i.editReply(current.state==='approved'?'Identifiant retrouvé et inscription native Nitrado confirmée.':validEOS(current.eos)?'EOS retrouvé : '+current.eos+'. Inscription native Nitrado non confirmée. '+(current.note||''):'EOS non retrouvé sur '+current.map+'. '+(current.note||''));
   return true;
  }
  if(['identity','lookup','setid'].includes(action)){
   if(!['pending','awaiting_identity'].includes(row.state)||row.link_verified){if(action==='identity')await reply(i,'Identité déjà vérifiée ou demande traitée.');else await i.editReply('Identité déjà vérifiée ou demande traitée.');return true;}
   if(action==='identity'){await i.showModal(staffModal(row));return true;}
   let identity;
   if(action==='lookup'){
    identity=await resolveIdentity(db,row.user_id,row.map,row.player,row.platform,env);
    if(identity.error||!validEOS(identity.eos)){await i.editReply(identity.error||'Aucun EOS unique retrouvé. Vérifie le joueur ou réessaie lorsqu’il est connecté.');return true;}
   }else{
    const eos=i.fields.getTextInputValue('eos').trim().toLowerCase();
    if(!validEOS(eos)){await i.editReply('EOS invalide.');return true;}
    const linked=await getLinked(db,row.user_id);
    if(linked?.verified&&(String(linked.game_id||'').toLowerCase()!==eos||normalizePlatform(linked.platform)!==row.platform)){await i.editReply('L’identité ne correspond pas au compte lié.');return true;}
    identity={eos,verified:Boolean(linked?.verified)};
   }
   const owner=await db.one('SELECT user_id FROM ark_members WHERE guild_id=$1 AND verified AND lower(game_id)=$2 AND user_id<>$3',[GUILD,identity.eos,row.user_id]);
   if(owner){await i.editReply('Cet EOS est associé à un autre compte Discord.');return true;}
   row=await db.one("UPDATE ark_whitelist_requests SET eos=$2,link_verified=$3,actor=$4,updated_at=now() WHERE id=$1 AND state IN ('pending','awaiting_identity') AND NOT link_verified RETURNING *",[arg,identity.eos,identity.verified,i.user.id]);
   if(!row){await i.editReply('La demande a été modifiée.');return true;}
   if(row.state==='awaiting_identity'){
    const claimed=await db.one("UPDATE ark_whitelist_requests SET state='processing',updated_at=now() WHERE id=$1 AND state='awaiting_identity' RETURNING *",[arg]);
    if(claimed){const result=await nativeAdd(claimed,env);row=await db.one("UPDATE ark_whitelist_requests SET state=$2,note=$3,updated_at=now() WHERE id=$1 AND state='processing' RETURNING *",[arg,result.state,result.note]);}
   }
   await publishReview(i.client,db,row);
   await i.editReply(row.state==='pending'?'Identifiant enregistré. Vérifie l’identité avant d’accepter la demande.':statusLabel[row.state]+' — '+(row.note||'Identité associée.'));
   if(['approved','unconfirmed'].includes(row.state))await notify(i.client,row);
   return true;
  }
  const desired=['approve','refuse','revoke'].includes(action)?'pending':'unconfirmed';
  if(action==='revoke'&&['awaiting_identity','unconfirmed'].includes(row.state)&&!validEOS(row.eos)){
   row=await db.one("UPDATE ark_whitelist_requests SET state='cancelled',actor=$2,note='Annulée par le staff avant autorisation serveur.',updated_at=now() WHERE id=$1 AND state IN ('awaiting_identity','unconfirmed') RETURNING *",[arg,i.user.id]);
   if(row){await publishReview(i.client,db,row);await notify(i.client,row);await i.editReply('Demande annulée. Le joueur peut recommencer.');}else await i.editReply('Demande déjà modifiée.');return true;
  }
  if(row.state!==desired){await i.editReply('Cette demande a déjà été traitée : '+(statusLabel[row.state]||row.state));return true;}
  if(action==='confirm'&&!validEOS(row.eos)){await i.editReply('Impossible de confirmer automatiquement : l’inscription native du compte sur Nitrado n’a pas été vérifiée. Aucune connexion préalable du joueur n’est demandée.');return true;}
  if(!['refuse','approve','confirm'].includes(action)&&!validEOS(row.eos)){await i.editReply('Identité non retrouvée. Vérifie l’EOS avant la validation.');return true;}
  if(action!=='refuse'&&validEOS(row.eos)){
   const link=await getLinked(db,row.user_id);
   if(link?.verified&&(String(link.game_id||'').toLowerCase()!==row.eos.toLowerCase()||normalizePlatform(link.platform)!==row.platform)){await i.editReply('L’identité ne correspond plus au compte lié. Contacte le joueur.');return true;}
  }
  // A staff-confirmation requires an actual external check, never auto-promote.
  if(action==='revoke'){
   row=await db.one("UPDATE ark_whitelist_requests SET state='cancelled',actor=$2,note='Annulée par le staff.',updated_at=now() WHERE id=$1 AND state='pending' RETURNING *",[arg,i.user.id]);
  }else if(action==='refuse'){
   row=await db.one("UPDATE ark_whitelist_requests SET state='refused',actor=$2,updated_at=now() WHERE id=$1 AND state='pending' RETURNING *",[arg,i.user.id]);
  }else if(action==='approve'&&!validEOS(row.eos)){
   row=await db.one("UPDATE ark_whitelist_requests SET state='awaiting_identity',actor=$2,note='Demande Discord acceptée. Première connexion avec le mot de passe requise pour identifier le compte ARK. Ensuite, utiliser « Récupérer EOS ». Accès exclusif non confirmé.',updated_at=now() WHERE id=$1 AND state='pending' RETURNING *",[arg,i.user.id]);
  }else if(action==='confirm'){
   row=await db.one("UPDATE ark_whitelist_requests SET state='approved',actor=$2,note='Ajout vérifié manuellement par un administrateur.',updated_at=now() WHERE id=$1 AND state='unconfirmed' RETURNING *",[arg,i.user.id]);
  }else{
   const owner=await db.one('SELECT user_id FROM ark_members WHERE guild_id=$1 AND verified AND lower(game_id)=$2 AND user_id<>$3',[GUILD,row.eos,row.user_id]);
   if(owner){await i.editReply('Cet EOS est associé à un autre compte Discord. Vérifie l’identité avant de valider.');return true;}
   const claimed=await db.one("UPDATE ark_whitelist_requests SET state='processing',actor=$2,updated_at=now() WHERE id=$1 AND state=$3 AND eos=$4 RETURNING *",[arg,i.user.id,desired,row.eos]);
   if(!claimed){await i.editReply('La demande est déjà en cours.');return true;}
   let result;
   if(action==='check'){
    const ok=await require('./whitelist-native').verifyNative(claimed.map,claimed.eos,env).catch(()=>false);
    result=ok?{state:'approved',note:'Identifiant retrouvé dans la whitelist native.'}:{state:'unconfirmed',note:'La liste native n’a pas pu être confirmée.'};
   }else result=await nativeAdd(claimed,env);
   row=await db.one("UPDATE ark_whitelist_requests SET state=$2,note=$3,updated_at=now() WHERE id=$1 AND state='processing' RETURNING *",[arg,result.state,result.note]);
  }
  if(!row){await i.editReply('La demande a déjà été traitée.');return true;}
  await publishReview(i.client,db,row).catch(e=>console.warn('ARK whitelist review update',e.code||e.name));
  if(['approved','refused','cancelled','unconfirmed','awaiting_identity'].includes(row.state))await notify(i.client,row);
  await i.editReply(statusLabel[row.state]+' — '+MAPS[row.map].label+(row.note?'\n'+row.note:''));
  console.log('ARK whitelist review map='+row.map+' state='+row.state);
 }catch(e){
  console.warn('ARK whitelist interaction',e.code||e.name||'error');
  const message=e.code==='23505'?'Cet EOS est déjà en cours de validation ou autorisé pour cette carte.':'Action impossible pour le moment. Vérifie les accès du salon de validation.';
  if(i.deferred||i.replied)await i.editReply(message).catch(()=>{});else await reply(i,message).catch(()=>{});
 }
 return true;
}
let busy=false,confirmed=false;
async function ensure(client,db,env=process.env){
 if(!client?.isReady?.()||String(env.RCON_GUILD_ID||'')!==GUILD||busy)return false;
 busy=true;
 try{
  await init(db);
  const channel=await client.channels.fetch(CHANNEL);
  if(!channel?.isTextBased?.()||channel.guildId!==GUILD)throw Error('invalid_whitelist_channel');
  // Never publish application panels until the private review destination is verified.
  await reviewChannel(client);
  for(const map of Object.keys(MAPS)){
   const key='ark_whitelist_panel:'+GUILD+':'+map;
   const old=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);
   let msg;
   if(old){try{msg=await channel.messages.fetch(old.value);}catch(e){if(Number(e.code)!==10008)throw e;}}
   if(msg&&(!hasButton(msg,PREFIX+'apply:'+map)||msg.author.id!==client.user.id))msg=null;
   if(!msg){const recent=await channel.messages.fetch({limit:50});msg=recent.find(m=>m.author.id===client.user.id&&hasButton(m,PREFIX+'apply:'+map));}
   if(!msg)msg=await channel.send(panel(map));
   else if(msg.embeds?.[0]?.description!==PANEL_DESCRIPTION)await msg.edit({...panel(map),attachments:[]});
   if(!old||old.value!==msg.id)await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);
   if(!confirmed)console.log('ARK whitelist panel published map='+map+' channel='+CHANNEL+' message='+msg.id);
  }
  if(!confirmed){console.log('ARK whitelist panels ready maps=3 review_private=true channel='+REVIEW);confirmed=true;}
  // If a server process died mid-approval, require a manual recheck rather
  // than automatically running a second command or losing the request.
  const stuck=await db.all("UPDATE ark_whitelist_requests SET state='unconfirmed',note='Traitement interrompu — vérifier la liste native.',updated_at=now() WHERE guild_id=$1 AND state='processing' AND updated_at<now()-interval '10 minutes' RETURNING *",[GUILD]);
  for(const row of stuck)await publishReview(client,db,row).catch(()=>{});
  // Refresh previously published review messages after deployment, including disabled buttons.
  const reviews=await db.all("SELECT * FROM ark_whitelist_requests WHERE guild_id=$1 AND state IN ('pending','awaiting_identity','unconfirmed') ORDER BY id DESC LIMIT 500",[GUILD]);
  for(const row of reviews){const current=['awaiting_identity','unconfirmed'].includes(row.state)?await syncPlatformRequest(db,row,env).catch(e=>{console.warn('ARK whitelist sync error',row.id,e.code||e.name);return row;}):row;await publishReview(client,db,current).catch(e=>console.warn('ARK whitelist review refresh',row.id,e.code||e.name));}
  return true;
 }finally{busy=false;}
}
module.exports={ensure,handle,panel,modal,selectPlatform,onlineEOS,resolveIdentity,reviewPayload,validEOS,normalizePlatform,serverFor,whitelistResult,nativeAdd,isReviewPrivate,MAPS,CHANNEL,REVIEW,GUILD,PREFIX};
