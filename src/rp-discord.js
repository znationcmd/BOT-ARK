'use strict';
const {SlashCommandBuilder,PermissionFlagsBits:P,MessageFlags}=require('discord.js');
const db=require('./db'),service=require('./service'),domain=require('./rp-worlds'),rp=domain.create(db);
const map=o=>o.setName('carte').setDescription('Identifiant de la carte RP (ex. ASTRAEOS)').setRequired(true).setMaxLength(48);
const str=(o,n,d,required=true,max=1500)=>o.setName(n).setDescription(d).setRequired(required).setMaxLength(max);
function commands(){
 const cmd=new SlashCommandBuilder().setName('rp').setDescription('EXTINCTION RP — mode Roleplay par carte').setDMPermission(false);
 const sub=(n,d,fn)=>cmd.addSubcommand(s=>fn(s.setName(n).setDescription(d)));
 sub('mondes','Lister les cartes RP disponibles',s=>s);
 sub('identite','Créer ou modifier ton identité RP',s=>s.addStringOption(map).addStringOption(o=>str(o,'nom','Nom RP',true,60)).addStringOption(o=>str(o,'origine','Origine fictive',false,100)).addStringOption(o=>str(o,'bio','Biographie RP',false,500)));
 // Preserve the two legacy global RP subcommands; the handler below leaves them
 // to discord-tools.js, while the per-map identity uses /rp fiche.
 sub('profil','Voir un profil classique',s=>s.addUserOption(o=>o.setName('joueur').setDescription('Joueur').setRequired(false)));
 sub('configurer','Configurer ton profil classique',s=>s.addStringOption(o=>str(o,'metier','Métier',true,60)).addStringOption(o=>str(o,'faction','Faction',false,60)).addStringOption(o=>str(o,'bio','Bio RP',false,300)));
 sub('fiche','Consulter ton identité et ta banque RP sur une carte',s=>s.addStringOption(map));
 sub('metier','Choisir un métier configuré sur la carte',s=>s.addStringOption(map).addStringOption(o=>str(o,'nom','Nom du métier',true,48)));
 sub('salaire','Recevoir ton salaire quotidien RP',s=>s.addStringOption(map));
 sub('payer','Payer un autre personnage de cette carte',s=>s.addStringOption(map).addUserOption(o=>o.setName('joueur').setDescription('Joueur Discord').setRequired(true)).addIntegerOption(o=>o.setName('montant').setDescription('Crédits RP').setRequired(true).setMinValue(1).setMaxValue(1000000000)));
 sub('registre','Consulter les dossiers RP visibles',s=>s.addStringOption(map).addStringOption(o=>{str(o,'type','Type de dossier',false,30);return o.addChoices(...Object.entries(domain.LABELS).map(([value,name])=>({name,value})));}));
 sub('dossier','Créer un dossier RP : royaume, justice, territoire, offre, événement…',s=>s.addStringOption(map).addStringOption(o=>{str(o,'type','Type de dossier',true,30);return o.addChoices(...Object.entries(domain.LABELS).map(([value,name])=>({name,value})));}).addStringOption(o=>str(o,'titre','Titre du dossier',true,120)).addStringOption(o=>str(o,'details','Description RP',true,1500)).addStringOption(o=>str(o,'cible','ID du royaume pour adhésion/diplomatie',false,36)).addIntegerOption(o=>o.setName('montant').setDescription('Récompense du contrat ou prix de l’offre').setRequired(false).setMinValue(0).setMaxValue(1000000000)).addStringOption(o=>str(o,'date','Date ISO avec fuseau pour un événement',false,40)));
 sub('accepter','Accepter un contrat disponible',s=>s.addStringOption(map).addStringOption(o=>str(o,'id','ID du dossier',true,36)));
 sub('preuve','Transmettre ta preuve pour validation',s=>s.addStringOption(map).addStringOption(o=>str(o,'id','ID du contrat',true,36)).addStringOption(o=>str(o,'preuve','Preuve ou description',true,1500)));
 sub('acheter','Payer une offre du marché RP — livraison manuelle',s=>s.addStringOption(map).addStringOption(o=>str(o,'id','ID de l’offre',true,36)));
 sub('valider','Valider ou refuser un dossier RP (staff)',s=>s.addStringOption(map).addStringOption(o=>str(o,'id','ID du dossier',true,36)).addBooleanOption(o=>o.setName('accepter').setDescription('Valider le dossier ?').setRequired(true)).addStringOption(o=>str(o,'note','Motif ou décision RP',false,800)));
 return [cmd];
}
const safe=s=>String(s??'').replace(/[\x60*_~<>@]/g,'').slice(0,160);
function staff(i){return i.guild?.ownerId===i.user.id||i.memberPermissions?.has(P.Administrator)||i.memberPermissions?.has(P.ManageGuild);}
async function handle(i){
 if(!i.isChatInputCommand?.()||i.commandName!=='rp')return false;
 if(!i.guildId||['profil','configurer'].includes(i.options.getSubcommand(false)))return false;
 await i.deferReply({flags:MessageFlags.Ephemeral});
 const g=i.guildId,u=i.user.id,admin=Boolean(staff(i));
 try{
  await service.guild(g,i.guild.name);
  const c=i.options.getSubcommand(),mapKey=i.options.getString('carte'),get=n=>i.options.getString(n);let out;
  if(c==='mondes'){
   const {worlds}=await rp.list(g,admin);
   out=worlds.length?worlds.map(w=>'**'+safe(w.label)+'** — `'+w.key+'` · '+(w.config.enabled?'RP actif':'RP désactivé')).join('\n'):'Aucune carte RP active. Le fondateur peut en activer une dans le dashboard.';
  }else if(c==='fiche'||c==='registre'){
   const world=await rp.get(g,mapKey,u,admin);
   if(!world.config.enabled)out='RP désactivé pour '+world.label+'.';
   else if(c==='fiche'){
    const p=world.profile;
    out='**'+safe(world.label)+' • EXTINCTION RP**\n'+(p?'Nom : '+safe(p.name)+'\nMétier : '+safe(p.job)+'\nBanque : '+p.balance+' '+safe(world.config.currency):'Aucune identité. Utilise /rp identite.')+'\nMétiers : '+Object.keys(world.config.jobs).map(safe).join(', ');
   }else{
    const kind=get('type'),rows=world.records.filter(r=>!kind||r.kind===kind).slice(0,9);
    out=rows.length?rows.map(r=>'**'+safe(r.title)+'** · '+safe(domain.LABELS[r.kind])+' · '+r.status+'\n`'+r.id+'`'+(r.amount?' · '+r.amount+' '+safe(world.config.currency):'')).join('\n'):'Aucun dossier visible.';
    out+='\nListe complète dans le dashboard → RP.';
   }
  }else{
   const input={identite:{action:'identity',name:get('nom'),origin:get('origine'),bio:get('bio')},metier:{action:'job',job:get('nom')},salaire:{action:'salary'},payer:{action:'pay',to:i.options.getUser('joueur')?.id,amount:i.options.getInteger('montant')},dossier:{action:'create',kind:get('type'),title:get('titre'),details:get('details'),target:get('cible'),amount:i.options.getInteger('montant'),at:get('date')},accepter:{action:'accept',id:get('id')},preuve:{action:'proof',id:get('id'),proof:get('preuve')},acheter:{action:'buy',id:get('id')},valider:{action:'review',id:get('id'),approve:i.options.getBoolean('accepter'),note:get('note')}}[c];
   const r=await rp.act(g,mapKey,u,admin,input||{});
   out='✅ Action RP enregistrée.'+(r.record?'\nDossier : **'+safe(r.record.title)+'**\nStatut : '+r.record.status+'\nID : `'+r.record.id+'`':'')+(r.balance!==undefined?'\nSolde RP : '+r.balance:'');
   if(c==='acheter')out+='\nPaiement RP effectué ; la remise en jeu reste manuelle.';
  }
  await i.editReply({content:String(out).slice(0,1950),allowedMentions:{parse:[]}});
 }catch(e){await i.editReply({content:'⚠️ '+(e.status?safe(e.message):'Action RP indisponible. Réessaie.'),allowedMentions:{parse:[]}});}
 return true;
}
module.exports={commands,handle};
