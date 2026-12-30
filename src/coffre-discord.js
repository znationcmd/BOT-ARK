const {SlashCommandBuilder,PermissionFlagsBits,ButtonBuilder,ButtonStyle,ActionRowBuilder,MessageFlags}=require('discord.js');
const NAMES=new Set(['coffre','recuperer','solde','cadeau','cadeauall','historique']);
const b=(name,description)=>new SlashCommandBuilder().setName(name).setDescription(description).setDMPermission(false);
const title=o=>o.setName('titre').setDescription('Titre du cadeau').setRequired(true).setMaxLength(100);
const qty=o=>o.setName('quantite').setDescription('Quantité de pierres (phase de test)').setRequired(true).setMinValue(1).setMaxValue(10000);
function commands(){return [
 b('coffre','Afficher tes cadeaux Extinction et ta carte détectée'),
 b('recuperer','Réserver un cadeau Extinction sur ta carte').addStringOption(o=>o.setName('id').setDescription('Identifiant du cadeau (sinon affiche le coffre)').setMaxLength(80)),
 b('solde','Afficher ton solde réel de pièces Shop & Auctions'),
 b('historique','Afficher les récupérations et confirmations du coffre'),
 b('cadeau','Créer un cadeau pour un joueur lié').setDefaultMemberPermissions(PermissionFlagsBits.Administrator).addUserOption(o=>o.setName('joueur').setDescription('Destinataire').setRequired(true)).addStringOption(title).addIntegerOption(qty),
 b('cadeauall','Créer un cadeau pour tous les joueurs liés').setDefaultMemberPermissions(PermissionFlagsBits.Administrator).addStringOption(title).addIntegerOption(qty)
]}
const status={awaiting_game_claim:'📬 Ouvre la boîte aux lettres en jeu.',verification_required:'⚠️ Vérification requise, aucune nouvelle tentative.',delivered:'✅ Réception confirmée.',unavailable:'Déjà réservé, récupéré ou expiré.',location_unconfirmed:'Carte non confirmée. Connecte-toi au jeu.',incompatible:'Cadeau incompatible avec cette carte.',location_changed:'Carte changée pendant la vérification.',already_reserved_or_claimed:'Cadeau déjà réservé ou récupéré.'};
const apiBase='https://cmd-ark-shop-backend-production.up.railway.app/api/portal/coffre/';
async function api(action,id,body={}){
 const key=process.env.CMD_PORTAL_API_KEY||'';if(key.length<32)throw Error('Backend Coffre non configuré.');
 const res=await fetch(apiBase+action,{method:'POST',headers:{Authorization:'Bearer '+key,'Content-Type':'application/json'},body:JSON.stringify({...body,discordId:id}),redirect:'error',signal:AbortSignal.timeout(30000)});
 const data=await res.json().catch(()=>({}));if(!res.ok||!data.ok)throw Error(data.error||'Coffre temporairement indisponible.');return data;
}
const fmt=g=>(g.rewards||[]).map(r=>r.quantity+' × '+r.name).join(' · ');
const clip=s=>s.length>1900?s.slice(0,1890)+'…':s;
const button=(label,action,id,style=ButtonStyle.Primary)=>new ActionRowBuilder().addComponents(new ButtonBuilder().setCustomId('coffre:'+action+':'+id).setLabel(label).setStyle(style));
async function show(i,history=false){
 const d=await api('list',i.user.id);
 const lines=['🎁 COFFRE EXTINCTION','Carte : '+(d.map||'non confirmée')+' · Pièces : '+(d.coins??'—')];
 const rows=[],items=history?d.history:d.available;
 for(const g of items.slice(0,history?5:4)){lines.push('',g.title,fmt(g));if(history){lines.push(g.map+' — '+(status[g.status]||g.status));if(g.canConfirm)rows.push(button('Confirmer réception','confirm',g.id,ButtonStyle.Success))}else{if(g.map)lines.push('Carte compatible : '+g.map);rows.push(button('Récupérer : '+g.title.slice(0,45),'redeem',g.id));}}
 if(!history&&items.length){rows.unshift(button('🎁 Tout récupérer','all','personal',ButtonStyle.Success));if(items.length>4)lines.push('+'+(items.length-4)+' autres cadeaux disponibles via Tout récupérer.');}
 if(!items.length)lines.push(history?'Aucune récupération.':'Aucun cadeau disponible.');
 if(!history&&d.seasonPending?.length)lines.push('Season Pass : '+d.seasonPending.length+' récompense(s) en attente de configuration.');
 lines.push('Site : https://cmd-ark-portail-production.up.railway.app/coffre');
 return i.editReply({content:clip(lines.join('\n')),components:rows.slice(0,5),allowedMentions:{parse:[]}});
}
async function onInteraction(i){
 const isButton=i.isButton()&&i.customId.startsWith('coffre:');
 if(!isButton&&(!i.isChatInputCommand()||!NAMES.has(i.commandName)))return false;
 await i.deferReply({flags:MessageFlags.Ephemeral});
 const reply=content=>i.editReply({content,allowedMentions:{parse:[]}});
 try{
  if(!i.guildId||i.guildId!==process.env.RCON_GUILD_ID){await reply('Le coffre est réservé au Discord CMD EXTINCTION ARK.');return true}
  if(isButton){const [,action,id]=i.customId.split(':');
   if(action==='open'){await show(i);return true}
   if(action==='all'){const d=await api('list',i.user.id);if(!d.map){await reply(status.location_unconfirmed);return true}const gifts=(d.available||[]).filter(g=>!g.map||String(g.map).toUpperCase()===String(d.map).toUpperCase());const counts={};for(const g of gifts){try{const current=await api('list',i.user.id);if(current.map!==d.map){counts.location_changed=(counts.location_changed||0)+1;break}const result=await api('redeem',i.user.id,{giftId:g.id});counts[result.status]=(counts[result.status]||0)+1;}catch(e){counts.error=(counts.error||0)+1;break}}await reply('🎁 **Récupération groupée — '+d.map+'**\n'+(Object.entries(counts).map(([k,n])=>n+' × '+(status[k]|| (k==='error'?'Interruption : vérifie ton coffre avant de réessayer.':k))).join('\n')||'Aucun cadeau compatible.'));return true}
   if(action==='redeem'){const d=await api('redeem',i.user.id,{giftId:id});await reply(status[d.status]||d.status);return true}
   if(action==='confirm'){const d=await api('confirm',i.user.id,{claimId:id,received:true});await reply(status[d.status]||'Confirmation enregistrée.');return true}
   await reply('Bouton invalide.');return true
  }
  switch(i.commandName){
   case 'coffre':await show(i);break;
   case 'historique':await show(i,true);break;
   case 'solde':{const d=await api('list',i.user.id);await reply('💰 Solde réel : '+(d.coins??'non disponible')+' pièces.');break}
   case 'recuperer':{const id=i.options.getString('id');if(!id){await show(i);break}const d=await api('redeem',i.user.id,{giftId:id});await reply(status[d.status]||d.status);break}
   case 'cadeau':case 'cadeauall':{
    const founders=new Set(String(process.env.CMD_FOUNDER_DISCORD_IDS||'').split(/[\s,;]+/));
    if(!founders.has(i.user.id)||!i.memberPermissions?.has(PermissionFlagsBits.Administrator)){await reply('Permission fondateur requise.');break}
    const all=i.commandName==='cadeauall',d=await api('create',i.user.id,{title:i.options.getString('titre',true),audience:all?'all':'one',targetDiscordId:all?'':i.options.getUser('joueur',true).id,rewards:[{id:'stone',quantity:i.options.getInteger('quantite',true)}]});
    await reply('Cadeau créé : '+d.title+' ('+d.id+'). Livraison après récupération en jeu.');break
   }
  }
 }catch(e){await reply(String(e.message||'Coffre indisponible.').slice(0,500));}
 return true;
}
async function publishPanel(client){
 const channel=await client.channels.fetch('1586758277868556308');
 if(!channel?.isTextBased()||channel.guildId!==process.env.RCON_GUILD_ID)return;
 const payload={content:'🎁 **COFFRE CMD EXTINCTION ARK**\nOuvre ton coffre personnel pour consulter et récupérer tes récompenses. Chaque joueur dispose de son propre accès.',components:[button('🎁 Ouvrir mon coffre','open','personal')],allowedMentions:{parse:[]}};
 const messages=await channel.messages.fetch({limit:50});
 const existing=messages.find(m=>m.author.id===client.user.id&&m.components.some(r=>r.components.some(b=>b.customId==='coffre:open:personal')));
 if(existing)await existing.edit(payload);else await channel.send(payload);
}
module.exports={commands,onInteraction,publishPanel};
