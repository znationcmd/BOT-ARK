const {SlashCommandBuilder,MessageFlags,PermissionFlagsBits}=require('discord.js');
const db=require('./db');
const tribeForm=require('./tribe-form');
const BACKEND='https://cmd-ark-shop-backend-production.up.railway.app';
const PORTAL='https://cmd-ark-portail-production.up.railway.app/marche';
const prefix='cmd-market:';
const names={
 'marche-installer-salons':'Installer les panneaux du marché dans les cinq salons configurés (administration)','marche-panneau':'Publier ou actualiser le panneau permanent du marché (administration)','marche-lier':'Lier le compte du marché avec son code officiel à 6 caractères','marche-delier':'Vérifier la dissociation du compte du marché','marche-solde':'Voir ton solde officiel de Coins','marche-offres':'Voir les offres réelles des joueurs','marche-acheter':'Acheter une offre si la livraison est autorisée','marche-encheres':'Voir les enchères actives','marche-encherir':'Enchérir si la livraison est autorisée','marche-boutique':'Voir la boutique officielle','marche-achat-boutique':'Acheter dans la boutique si la livraison est autorisée','marche-roue':'Voir les lots et le prix de la roue','marche-tourner':'Tourner la roue si la livraison est autorisée','marche-loterie':'Voir la loterie officielle','marche-historique':'Voir ton historique de transactions','marche-boite':'Voir ta boîte aux lettres officielle',
 'tribu-creer':'Créer une fiche tribu sur une carte','tribu-modifier':'Modifier ta fiche tribu','tribu-consulter':'Consulter tes fiches tribu privées','tribu-membres':'Gérer les membres de ta tribu','tribu-recrutement':'Rechercher ou modifier le recrutement','tribu-supprimer':'Supprimer une fiche tribu avec confirmation'
};
const operations={'marche-delier':'unlink','marche-solde':'balance','marche-offres':'offers','marche-acheter':'buy','marche-encheres':'auctions','marche-encherir':'bid','marche-boutique':'shop','marche-achat-boutique':'shopBuy','marche-roue':'wheel','marche-tourner':'spin','marche-loterie':'lottery','marche-historique':'history','marche-boite':'mail'};
const choices=[{name:'Astraeos — Omega',value:'ASTRAEOS'},{name:'Ragnarok — Primal Chaos',value:'RAGNAROK'},{name:'Dragontopia — Shiny!',value:'DRAGONTOPIA'}];
const idOption=(o,required=true)=>o.setName('fiche').setDescription('Identifiant de la fiche tribu').setRequired(required).setMaxLength(36);
const offerOption=o=>o.setName('numero').setDescription('Numéro de l’offre ou enchère').setRequired(true).setMinValue(1);
function commands(){return Object.entries(names).map(([name,description])=>{
 let b=new SlashCommandBuilder().setName(name).setDescription(description).setDMPermission(false);
 if(name==='marche-lier')b.addStringOption(o=>o.setName('code').setDescription('Code Shop & Auctions du jeu').setRequired(true).setMinLength(6).setMaxLength(6));
 if(['marche-acheter','marche-achat-boutique'].includes(name))b.addIntegerOption(offerOption).addIntegerOption(o=>o.setName('quantite').setDescription('Quantité').setMinValue(1));
 if(name==='marche-encherir')b.addIntegerOption(offerOption).addNumberOption(o=>o.setName('montant').setDescription('Montant en Coins').setRequired(true).setMinValue(0.01));
 if(name==='tribu-creer'){b.addStringOption(o=>o.setName('nom').setDescription('Nom de tribu').setRequired(true).setMaxLength(60)).addStringOption(o=>o.setName('carte').setDescription('Carte principale (facultatif, toutes les cartes sont incluses)').addChoices(...choices)).addStringOption(o=>o.setName('joueur').setDescription('Ton nom en jeu').setMaxLength(100));for(let n=1;n<=3;n++)b.addUserOption(o=>o.setName('membre'+n).setDescription('Membre Discord '+n));b.addAttachmentOption(o=>o.setName('capture').setDescription('Capture PNG/JPEG/WebP de 1 Mo maximum'));}
 if(name==='tribu-modifier'){
  b.addStringOption(idOption).addStringOption(o=>o.setName('nom').setDescription('Nouveau nom').setMaxLength(60)).addStringOption(o=>o.setName('description').setDescription('Présentation publique sans coordonnées privées').setMaxLength(1000)).addBooleanOption(o=>o.setName('recrute').setDescription('Recrutement actif'));
  for(const [k,d] of [['base-lat','Base : latitude'],['base-lon','Base : longitude'],['avant-lat','Avant-poste : latitude'],['avant-lon','Avant-poste : longitude']])b.addNumberOption(o=>o.setName(k).setDescription(d).setMinValue(0).setMaxValue(100));
  b.addUserOption(o=>o.setName('chef').setDescription('Transférer le rôle de chef à ce membre')).addAttachmentOption(o=>o.setName('capture').setDescription('Capture PNG/JPEG/WebP de 1 Mo maximum'));
 }
 if(name==='tribu-consulter')b.addStringOption(o=>idOption(o,false));
 if(name==='tribu-membres')b.addStringOption(idOption).addStringOption(o=>o.setName('action').setDescription('Action à effectuer').setRequired(true).addChoices({name:'Ajouter',value:'add'},{name:'Retirer',value:'remove'},{name:'Consulter',value:'get'})).addUserOption(o=>o.setName('membre').setDescription('Membre à ajouter ou retirer')).addStringOption(o=>o.setName('joueur').setDescription('Nom en jeu').setMaxLength(100));
 if(name==='tribu-recrutement')b.addStringOption(o=>idOption(o,false)).addBooleanOption(o=>o.setName('recrute').setDescription('Oui ou non pour modifier ta fiche'));
 if(name==='tribu-supprimer')b.addStringOption(idOption).addBooleanOption(o=>o.setName('confirmer').setDescription('Confirmer la suppression définitive').setRequired(true));
 return b;
})}
async function request(kind,actor,body,{admin=false,name='',fetcher=fetch,key=process.env.CMD_PORTAL_API_KEY}={}){
 if(String(key||'').length<32)return {status:503,data:{ok:false,error:'Accès serveur au marché non configuré.'}};
 if(!/^\d{15,22}$/.test(String(actor)))return {status:401,data:{ok:false,error:'Compte Discord requis.'}};
 try{
  const {discordId,verifiedAdmin,discordName,...safe}=body||{};
  const r=await fetcher(BACKEND+'/api/cmd-'+kind,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({...safe,discordId:String(actor),discordName:name,verifiedAdmin:admin===true}),redirect:'error',signal:AbortSignal.timeout(15000)});
  return {status:r.status,data:await r.json()};
 }catch{return {status:503,data:{ok:false,error:'Marché indisponible. Aucune opération confirmée.'}}}
}
const esc=s=>String(s??'').replace(/[\\`*_~|<>@]/g,'').slice(0,350);
const amount=n=>n===null||n===undefined?'non disponible':String(n);
const coord=(a,b)=>a===null||b===null?'Non renseignées':amount(a)+' / '+amount(b);
function format(d){
 if(!d?.ok)return '⚠️ '+esc(d?.error||'Service indisponible.');
 if(d.message)return '✅ '+esc(d.message);
 if(d.kind==='summary')return '**CMD EXTINCTION ARK — SHOP & AUCTIONS**\n'+(d.player?'Personnage : '+esc(d.player)+' · '+amount(d.coins)+' Coins':'Compte du marché non lié.')+'\nOffres : '+d.offers+' · Enchères : '+d.auctions+' · Courrier : '+amount(d.mail)+'\nActualisation du panneau : toutes les deux minutes, pendant la session Discord.';
 if(d.kind==='balance')return '**💰 Mon compte**\n'+esc(d.player)+' · **'+amount(d.coins)+' Coins**\nDernière carte signalée : '+esc(d.lastMap||'inconnue')+' (destination non vérifiée).';
 if(d.kind==='wheel')return '**🎡 Roue de la fortune**\n'+(d.enabled?'Activée':'Désactivée')+' · '+amount(d.price)+' Coins par tour\n'+d.items.map(x=>esc(x.item)+' : '+amount(x.chance)+' %').join('\n');
 if(d.kind==='lottery')return '**🎟️ Loterie**\n'+(d.enabled?'Activée':'Désactivée')+' · Jackpot : '+amount(d.jackpot)+' Coins · Ticket : '+amount(d.price)+' Coins\nTes tickets : '+amount(d.tickets)+(d.lastWinner?'\nDernier gagnant : '+esc(d.lastWinner):'');
 if(d.kind==='tribe'){const r=d.item;return '**🛖 '+esc(r.name)+'**\nFiche : '+r.id+'\nChef : <@'+r.leader+'>\nBase : '+coord(r.baseLat,r.baseLon)+'\nAvant-poste : '+coord(r.outLat,r.outLon)+'\nRecrutement : '+(r.recruiting?'Oui':'Non')+'\n'+esc(r.description)+'\nMembres : '+r.members.map(m=>'<@'+m.discordId+'> '+esc(m.playerName)).join(', ');}
 if(d.kind==='tribeMine'||d.kind==='tribeRecruiting')return (d.kind==='tribeMine'?'**🛖 Ma base**':'**Tribus qui recrutent**')+'\n'+(d.items.length?d.items.slice(0,10).map(r=>esc(r.map)+' · **'+esc(r.name)+'** · '+r.id+'\n'+esc(r.description)).join('\n'):'Aucune fiche correspondante.');
 if(Array.isArray(d.items))return '**'+({offers:'📦 Offres des joueurs',auctions:'🔨 Enchères',shop:'🛒 Boutique',history:'📜 Historique',mail:'📬 Boîte aux lettres'}[d.kind]||'Marché')+'**\n'+(d.items.length?d.items.slice(0,15).map(r=>[r.id?'#'+r.id:'',r.map,esc(r.item),r.quantity!==undefined?'×'+r.quantity:'',r.currentBid?'Enchère '+r.currentBid:'',r.price!==undefined?amount(r.price)+' '+esc(r.currency):'',r.seller?esc(r.seller):'',r.role,r.note?esc(r.note):''].filter(Boolean).join(' · ')).join('\n'):'Aucun résultat.');
 return '✅ Action effectuée.';
}
const panelButtons=[['balance','💰 Mon compte'],['tribe','🏠 Ma base'],['shop','🛒 Boutique'],['offers','📦 Offres des joueurs'],['auctions','🔨 Enchères'],['wheel','🎡 Roue de la fortune'],['lottery','🎟️ Loterie'],['mail','📬 Boîte aux lettres'],['history','📜 Historique'],['link','🔗 Lier mon compte'],['summary','🔄 Actualiser']];
const panel=()=>[panelButtons.slice(0,4),panelButtons.slice(4,8),panelButtons.slice(8)].map(row=>({type:1,components:row.map(([id,label])=>({type:2,style:['summary','balance','wheel','offers','lottery'].includes(id)?1:2,custom_id:prefix+id,label}))}));
const MARKET_CHANNELS={
 '1423650434509180939':{title:'🏦 BANQUE — MON COMPTE ARK',description:'Consulte ton solde et ton compte ARK. Les informations personnelles sont visibles uniquement par toi.',buttons:[['balance','💰 Mon compte'],['history','📜 Historique'],['link','🔗 Lier mon compte']]},
 '1484160867770699776':{title:'🔨 ENCHÈRES PUBLIQUES — CMD EXTINCTION',description:'Les enchères sont ouvertes à la consultation de tous. Les mises et achats sont traités individuellement.',buttons:[['auctions','🔨 Voir les enchères'],['summary','🔄 Actualiser']]},
 '1435721400747819202':{title:'🎟️ LOTERIE — CMD EXTINCTION',description:'Consulte le jackpot, le prix du ticket et tes participations. Les achats sont privés et soumis à la disponibilité du service.',buttons:[['lottery','🎟️ Voir la loterie']]},
 '1421743545777131602':{title:'🎡 ROUE DE LA FORTUNE & CASINO',description:'Roue de la fortune officielle du marché ARK. Les tables gratuites de casino sont disponibles dans leur panneau séparé.',buttons:[['wheel','🎡 Voir la roue']]},
 '1424665585735827477':{title:'📦 OFFRES DES JOUEURS & BROCANTE',description:'Consulte les offres et objets proposés par les joueurs. Les transactions sont individuelles et vérifiées par le marché.',buttons:[['offers','📦 Voir les offres'],['shop','🛒 Boutique']]}
};
function channelPayload(channelId,d){
 const config=MARKET_CHANNELS[channelId];if(!config)return publicPayload(d);
 const components=[{type:1,components:config.buttons.map(([id,label])=>({type:2,style:id==='summary'?1:2,custom_id:prefix+id,label}))}];
 if(channelId==='1484160867770699776'){
 const items=Array.isArray(d?.items)?d.items:[];
 const fields=items.slice(0,20).map(r=>{const n=Number(r.endsAt);const t=Number.isFinite(n)&&n>0?Math.floor(n>1e12?n/1000:n):Math.floor(Date.parse(r.endsAt)/1000);return {name:('#'+r.id+' — '+esc(r.item)+' ×'+r.quantity).slice(0,256),value:[esc(r.map),'Vendeur : '+esc(r.seller),'Mise actuelle : **'+amount(r.currentBid)+' '+esc(r.currency)+'**','Prix de départ : '+amount(r.price)+' '+esc(r.currency),Number.isFinite(t)&&t>0?'Fin : <t:'+t+':R>':'Fin non renseignée'].join('\n').slice(0,1024)}});
 return {embeds:[{title:config.title,color:0xe9ad24,description:!d?.ok?'⚠️ Marché indisponible.':items.length?'Enchères réelles Shop & Auctions. Pour enchérir, ouvre la boutique en jeu sur la carte indiquée.':'Aucune enchère active actuellement.',fields:fields.slice(0,10),footer:{text:'CMD EXTINCTION • Actualisation toutes les 2 minutes'+(items.length>10?' • 10 premières enchères affichées':'')},timestamp:new Date().toISOString()}],components:[{type:1,components:[{type:2,style:1,custom_id:prefix+'auctions-refresh',label:'Actualiser les enchères'},{type:2,style:2,custom_id:prefix+'auctions',label:'Voir les enchères'}]}],allowedMentions:{parse:[]}};
 }
 const count=channelId==='1484160867770699776'?'Enchères actives : '+Number(d?.auctions||0):channelId==='1424665585735827477'?'Offres disponibles : '+Number(d?.offers||0):'';
 return {embeds:[{title:config.title,color:({'1423650434509180939':0xe9ad24,'1421743545777131602':0x18a879,'1424665585735827477':0x1689e8,'1435721400747819202':0xd946a0}[channelId]||0x7357d6),footer:{text:'CMD EXTINCTION ARK'},description:'**Astraeos • Ragnarok • Dragontopia**\n\n'+config.description+(count?'\n\n'+count:'')+'\\n\\nActualisation automatique toutes les deux minutes.',timestamp:new Date().toISOString()}],components,allowedMentions:{parse:[]}};
}
const guildId=()=>String(process.env.RCON_GUILD_ID||process.env.CMD_SEASON_GUILD_ID||'');
const panelKey=(guild,channel)=>'cmd_market_panel:'+guild+':'+channel;
// Never put a player's balance, mailbox, coordinates or linked account into a public message.
function publicPayload(d){
 const description=['Le marché de CMD EXTINCTION ARK — Astraeos, Ragnarok et Dragontopia.','Consulte les offres, enchères, la boutique et les récompenses. Ton compte et ta fiche tribu restent privés.',d?.ok?'Offres : '+Number(d.offers||0)+' · Enchères : '+Number(d.auctions||0):'⚠️ Marché temporairement indisponible.','Actualisation automatique toutes les deux minutes.'].join('\n\n');
 return {embeds:[{title:'CMD EXTINCTION ARK — SHOP & AUCTIONS',color:0x7357d6,description,timestamp:new Date().toISOString()}],components:panel(),allowedMentions:{parse:[]}};
}
const locks=new Map();
async function ensurePanel(client,channelId,create=true){
 const guild=guildId(),key=panelKey(guild,channelId);
 if(!guild||!/^\d{15,22}$/.test(channelId))throw Error('invalid channel');
 if(locks.has(key))return locks.get(key);
 const work=(async()=>{
  const channel=await client.channels.fetch(channelId);
  if(channel?.guildId!==guild||![0,5].includes(channel.type))throw Error('invalid channel');
  const r=await request('market',client.user.id,{op:channelId==='1484160867770699776'?'auctions':'summary'});
  const payload=channelPayload(channelId,r.data);
  const photoId=({'1423650434509180939':'1484159345900912670','1421743545777131602':'1587401680079687700'})[channelId];
  if(photoId)await require('./panel-photo').decorate(channel,photoId,payload).catch(e=>console.warn('Market panel photo',e.message));
  const old=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);
  let msg;
  if(old){try{msg=await channel.messages.fetch(old.value)}catch(e){if(Number(e.code)!==10008)throw e}}
  if(msg&&msg.author.id!==client.user.id)throw Error('invalid panel owner');
  if(msg)await msg.edit({...payload,attachments:[]});
  else if(create||old){msg=await channel.send(payload);await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',[key,msg.id]);}
  if(!msg)throw Error('panel not found');
  let pinned=msg.pinned===true;
  if(!pinned){try{await msg.pin();pinned=true}catch(e){console.warn('CMD Market panel pin unavailable',e.code||e.name)}}
  return {id:msg.id,url:msg.url,pinned};
 })();
 locks.set(key,work);
 try{return await work}finally{locks.delete(key)}
}
let refreshing=false;
async function refreshPanels(client){
 if(refreshing||!client?.isReady()||!guildId())return;
 refreshing=true;
 try{const pre='cmd_market_panel:'+guildId()+':';const saved=await db.all('SELECT key FROM ark_system WHERE key LIKE $1',[pre+'%']);for(const id of new Set([...Object.keys(MARKET_CHANNELS),...saved.map(row=>row.key.slice(pre.length))])){try{await ensurePanel(client,id,Object.hasOwn(MARKET_CHANNELS,id))}catch(e){console.warn('CMD Market panel refresh unavailable',id,e.code||e.message)}}}finally{refreshing=false}
}
const timers=new Map();
async function run(i,kind,body){
 let admin=i.memberPermissions?.has(PermissionFlagsBits.Administrator)===true;
 if(kind==='tribe'&&!admin&&i.guild){try{const roles=await i.guild.roles.fetch(),config=await require('./tribe-discord').configFor(i.guild.id,roles);const member=await i.guild.members.fetch({user:i.user.id,force:true});admin=config.roles.some(r=>r.manage&&member.roles.cache.has(r.id))}catch{}}
 return request(kind,i.user.id,body,{name:i.user.globalName||i.user.username,admin});
}
function resultPayload(d){const p={content:format(d).slice(0,1950),allowedMentions:{parse:[]}};if(d?.kind==='tribe'&&d.item.image){const m=d.item.image.match(/^data:image\/(png|jpeg|webp);base64,(.+)$/);if(m)p.files=[{attachment:Buffer.from(m[2],'base64'),name:'base.'+m[1]}]}return p}
const createButton={type:2,style:1,custom_id:prefix+'tribe-create',label:'Créer ma fiche tribu'};
function editButton(id){return {type:2,style:1,custom_id:prefix+'tribe-edit:'+id,label:'Modifier ma fiche'}}
async function tribeReply(i,d){
 if(d.kind==='tribeMine'&&d.items.length===1)d={kind:'tribe',ok:true,item:d.items[0]};
 if(d.kind==='tribe'){
  const r=d.item,p=require('./tribe-discord').payload(r),buttons=[];
  if(r.canEdit)buttons.push(editButton(r.id));
  const row=await db.one('SELECT value FROM ark_system WHERE key=$1',['cmd_tribe_discord:'+i.guildId+':'+r.id]).catch(()=>null);
  if(row){try{const channel=JSON.parse(row.value).channel;if(/^\d{15,22}$/.test(channel))buttons.push({type:2,style:5,label:'Ouvrir le salon tribu',url:'https://discord.com/channels/'+i.guildId+'/'+channel})}catch{}}
  buttons.push({type:2,style:5,label:'Capture et gestion sur CMD',url:PORTAL});
  p.components=[{type:1,components:buttons}];return p;
 }
 if(d.kind==='tribeMine'){const p=resultPayload(d);p.components=[{type:1,components:[createButton]},...d.items.slice(0,20).reduce((a,r,n)=>{if(n%5===0)a.push({type:1,components:[]});a.at(-1).components.push({type:2,style:2,custom_id:prefix+'tribe-view:'+r.id,label:r.name.slice(0,80)});return a},[])];return p}
 return resultPayload(d);
}
async function picture(file){
 if(!file)return undefined;
 if(file.size>1000000||!/^image\/(png|jpeg|webp)$/.test(file.contentType||''))throw Error('Capture PNG, JPEG ou WebP de 1 Mo maximum.');
 const u=new URL(file.url);if(u.protocol!=='https:'||!['cdn.discordapp.com','media.discordapp.net'].includes(u.hostname))throw Error('Source de capture non autorisée.');
 const r=await fetch(u,{redirect:'error',signal:AbortSignal.timeout(10000)});if(!r.ok)throw Error('Capture inaccessible.');
 const b=Buffer.from(await r.arrayBuffer());if(b.length>1000000)throw Error('Capture trop volumineuse.');
 return 'data:'+file.contentType+';base64,'+b.toString('base64');
}
async function handle(i){
 const isMarket=i.isChatInputCommand()&&Object.hasOwn(names,i.commandName),button=i.isButton()&&i.customId.startsWith(prefix),modal=i.isModalSubmit()&&(i.customId===prefix+'link-code'||i.customId.startsWith(prefix+'tribe-form:'));
 if(!isMarket&&!button&&!modal)return false;
 const guild=guildId();
 if(!guild||i.guildId!==guild){await i.reply({content:'Le marché CMD est réservé au Discord configuré.',flags:MessageFlags.Ephemeral});return true}
 if(button&&i.customId===prefix+'link'){await i.showModal({custom_id:prefix+'link-code',title:'Lier Shop & Auctions',components:[{type:1,components:[{type:4,custom_id:'code',label:'Code du jeu à six caractères',style:1,min_length:6,max_length:6,required:true}]}]});return true}
 if(isMarket&&i.commandName==='tribu-creer'){
  const o=i.options,selected=[1,2,3].map(n=>o.getUser('membre'+n)).filter(u=>u&&!u.bot&&u.id!==i.user.id).map(u=>({discordId:u.id,playerName:''}));
  await tribeForm.open(i,{op:'create',map:o.getString('carte')||'ASTRAEOS',name:o.getString('nom',true),playerName:o.getString('joueur')||'',members:[...new Map(selected.map(x=>[x.discordId,x])).values()]},o.getAttachment('capture'));return true;
 }
 if(button&&i.customId===prefix+'tribe-create'){await tribeForm.open(i,{op:'create',map:'ASTRAEOS'},null);return true}
 if(button&&i.customId.startsWith(prefix+'tribe-edit:')){await tribeForm.open(i,{op:'edit',id:i.customId.slice((prefix+'tribe-edit:').length)});return true}
 if(isMarket&&i.commandName==='tribu-modifier'&&i.options.data.every(x=>x.name==='fiche')){await tribeForm.open(i,{op:'edit',id:i.options.getString('fiche',true)});return true}
 await i.deferReply({flags:MessageFlags.Ephemeral});
 try{
  if(modal&&i.customId.startsWith(prefix+'tribe-form:')){const {body,attachment}=tribeForm.read(i);const image=await picture(attachment);if(image)body.image=image;const r=await run(i,'tribe',body);await i.editReply(await tribeReply(i,r.data));return true}
  if(modal){const r=await run(i,'market',{op:'link',code:i.fields.getTextInputValue('code')});await i.editReply(resultPayload(r.data));return true}
  if(isMarket&&i.commandName==='marche-installer-salons'){
   if(!i.memberPermissions?.has(PermissionFlagsBits.Administrator)){await i.editReply({content:'Réservé aux administrateurs.'});return true}
   const ok=[],failed=[];for(const [id,config] of Object.entries(MARKET_CHANNELS)){try{const p=await ensurePanel(i.client,id,true);ok.push(config.title+' : '+p.url)}catch(e){failed.push(config.title+' : '+(e.code||e.message))}}
   await i.editReply({content:'Panneaux installés : '+ok.length+'/5\\n'+ok.join('\\n')+(failed.length?'\\nÉchecs : '+failed.join(' ; '):''),allowedMentions:{parse:[]}});return true;
  }
  if(isMarket&&i.commandName==='marche-panneau'){
   if(!i.memberPermissions?.has(PermissionFlagsBits.ManageMessages)){await i.editReply({content:'Seuls les administrateurs et gestionnaires de messages peuvent publier le panneau.'});return true}
   const p=await ensurePanel(i.client,i.channelId);
   await i.editReply({content:'✅ Panneau permanent publié : '+p.url+(p.pinned?' (épinglé).':' — permission d’épingler manquante pour BOT ARK.'),allowedMentions:{parse:[]}});return true;
  }
  if(button&&i.customId===prefix+'auctions-refresh'){await ensurePanel(i.client,'1484160867770699776',true);await i.editReply({content:'Panneau des enchères actualisé.'});return true}
  if(button&&i.customId===prefix+'summary'){
   const refresh=async()=>{const r=await run(i,'market',{op:'summary'});await i.editReply({...resultPayload(r.data),components:panel()})};
   await refresh();
   const k=i.user.id;if(timers.has(k))clearInterval(timers.get(k));
   const start=Date.now();const timer=setInterval(()=>{if(Date.now()-start>720000){clearInterval(timer);timers.delete(k);return}refresh().catch(()=>{clearInterval(timer);timers.delete(k)})},120000);timer.unref();timers.set(k,timer);return true;
  }
  let kind='market',body={},op;
  if(button){op=i.customId.slice(prefix.length);if(op.startsWith('tribe-view:')){kind='tribe';body={op:'get',id:op.slice('tribe-view:'.length)}}else{if(op==='tribe'){kind='tribe';op='mine'}body={op}}}
  else if(i.commandName==='marche-lier')body={op:'link',code:i.options.getString('code',true)};
  else if(operations[i.commandName]){body={op:operations[i.commandName]};if(['buy','shopBuy','bid'].includes(body.op)){body.id=i.options.getInteger('numero',true);body.amount=body.op==='bid'?i.options.getNumber('montant',true):i.options.getInteger('quantite')||1}}
  else{
   kind='tribe';const o=i.options;const ids=()=>o.getString('fiche');
   switch(i.commandName){
   case 'tribu-creer':body={op:'create',map:o.getString('carte',true),name:o.getString('nom',true),playerName:o.getString('joueur')||''};break;
   case 'tribu-consulter':body=ids()?{op:'get',id:ids()}:{op:'mine'};break;
   case 'tribu-modifier':{
    const chef=o.getUser('chef');body={op:chef?'leader':'edit',id:ids()};
    if(chef){body.member=chef.id;break}
    const vals={name:o.getString('nom'),description:o.getString('description'),recruiting:o.getBoolean('recrute'),baseLat:o.getNumber('base-lat'),baseLon:o.getNumber('base-lon'),outLat:o.getNumber('avant-lat'),outLon:o.getNumber('avant-lon')};
    for(const [k,v] of Object.entries(vals))if(v!==null)body[k]=v;
    const image=await picture(o.getAttachment('capture'));if(image)body.image=image;break;
   }
   case 'tribu-membres':body={op:o.getString('action',true),id:ids(),member:o.getUser('membre')?.id,playerName:o.getString('joueur')||''};break;
   case 'tribu-recrutement':body=ids()?{op:'edit',id:ids(),...(o.getBoolean('recrute')===null?{}:{recruiting:o.getBoolean('recrute')})}:{op:'recruiting'};break;
   case 'tribu-supprimer':body={op:'delete',id:ids(),confirm:o.getBoolean('confirmer',true)};break;
   }
  }
  const r=await run(i,kind,body);const p=kind==='tribe'?await tribeReply(i,r.data):resultPayload(r.data);
  await i.editReply(p);return true;
 }catch(e){await i.editReply({content:'⚠️ '+((e.message?.startsWith('Capture')||e.message?.startsWith('Formulaire :'))?e.message:'Action non confirmée. Réessaie.'),allowedMentions:{parse:[]}});return true}
}
module.exports={commands,handle,request,format,refreshPanels,publicPayload,ensurePanel};
