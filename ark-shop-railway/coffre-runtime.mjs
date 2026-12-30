import {randomUUID,createHash,timingSafeEqual} from 'node:crypto';
import {DatabaseSync,backup} from 'node:sqlite';
import {existsSync,mkdirSync,chmodSync,renameSync,unlinkSync} from 'node:fs';
import {join} from 'node:path';
import {rconRequest,playerIds} from './cluster-status.mjs';
import {redeemGift} from './coffre-engine.mjs';

const EOS=/^[0-9a-f]{32}$/i, DISCORD=/^\d{15,22}$/, GIFT=/^[A-Za-z0-9-]{1,80}$/;
const NOW=()=>Math.floor(Date.now()/1000);
const asText=(x,max=100)=>String(x??'').replace(/[|\r\n\x00-\x1f\x7f]/g,' ').trim().slice(0,max);
const result=(data,status=200)=>new Response(JSON.stringify(data),{status,headers:{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}});
const error=(message,status=400)=>result({ok:false,error:message},status);
const wire=(...fields)=>new Response(fields.join('|'),{headers:{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'}});
const asset=(dir,cls)=>'/Game/PrimalEarth/'+dir+'/'+cls+'.'+cls+'_C';
const res=x=>asset('CoreBlueprints/Resources','PrimalItemResource_'+x);
const weapon=x=>asset('CoreBlueprints/Weapons',x);
const consumable=x=>asset('CoreBlueprints/Items/Consumables','PrimalItemConsumable_'+x);
const saddle=x=>asset('CoreBlueprints/Items/Armor/Saddles','PrimalItemArmor_'+x);
const custom=(dir,cls)=>dir+'/'+cls+'.'+cls+'_C';

// Native ARK paths documented in the official ARK community wiki / ASA item spawn references; no mod creatures.
// ASA item catalogs (mod IDs 988797 and 932714), not the legacy ASE paths.
const omega=(name,dir,cls)=>({name,cls:custom('/ArkOmega/'+dir,cls),category:'ARK Omega',map:'ASTRAEOS'});
const chaos=(name,dir,cls)=>({name,cls:custom('/PrimalChaos/'+dir,cls),category:'Primal Chaos',map:'RAGNAROK'});
export const REWARDS=Object.freeze({
  omegaBasic:omega('Essence Basic Omega','Items/Essence','PrimalItem_BasicEssence'),
  omegaBeta:omega('Essence Beta Omega','Items/Essence','PrimalItem_BetaEssence'),
  omegaGamma:omega('Essence Gamma Omega','Items/Essence','PrimalItem_GammaEssence'),
  omegaDelta:omega('Essence Delta Omega','Items/Essence','PrimalItem_DeltaEssence'),
  omegaElite:omega('Essence Elite Omega','Items/Essence','PrimalItem_EliteEssence'),
  omegaAlpha:omega('Essence Alpha Omega','Items/Essence','PrimalItem_AlphaEssence'),
  omegaApex:omega('Essence Apex Omega','Items/Essence','PrimalItem_ApexEssence'),
  omegaAncient:omega('Essence Ancient Omega','Items/Essence','PrimalItem_AncientEssence'),
  omegaEndless:omega('Essence Endless Omega','Items/Essence','PrimalItem_EndlessEssence'),
  chaosXpSmall:chaos('Petite potion XP Chaos','3Items/XpPotions','PrimalItemConsumable_XPSmall'),
  chaosXpMedium:chaos('Potion XP moyenne Chaos','3Items/XpPotions','PrimalItemConsumable_XPMedium'),
  chaosStamina:chaos('Pâte d’endurance Chaos','3Items/StaminaPaste','PrimalItemConsumable_StaminaPaste'),
  chaosForge:chaos('Forge Chaos','2Structures/Forge','PrimalItemStructure_Forge_Chaos'),
  chaosSmithy:chaos('Atelier Chaos','2Structures/Smithy','PrimalItemStructure_AnvilBench_Chaos'),
  chaosBed:chaos('Lit Chaos','2Structures/Bed','PrimalItemStructure_Bed_Chaos'),
  chaosEggAnky:chaos('Œuf fécondé Ankylosaure Beta','1Dinos/1Toxic/Ankylosaurus','PrimalItemConsumable_Egg_Ankylo_Fertilized_Beta'),
  chaosEggArgent:chaos('Œuf fécondé Argentavis Beta','1Dinos/1Toxic/Argentavis','PrimalItemConsumable_Egg_Argent_Fertilized_Beta'),
  chaosBoots:chaos('Bottes volcaniques','5Armors/3Elemental','PrimalItemArmor_MetalBoots_Volcanic'),
  chaosGloves:chaos('Gants volcaniques','5Armors/3Elemental','PrimalItemArmor_MetalGloves_Volcanic'),
  chaosHelmet:chaos('Casque volcanique','5Armors/3Elemental','PrimalItemArmor_MetalHelmet_Volcanic'),
  chaosPants:chaos('Jambières volcaniques','5Armors/3Elemental','PrimalItemArmor_MetalPants_Volcanic'),
  chaosShirt:chaos('Plastron volcanique','5Armors/3Elemental','PrimalItemArmor_MetalShirt_Volcanic'),
  coins:{name:'Pièces Extinction',type:'coins'},
  stone:{name:'Pierre',cls:res('Stone'),category:'Ressources'},
  wood:{name:'Bois',cls:res('Wood'),category:'Ressources'},
  thatch:{name:'Chaume',cls:res('Thatch'),category:'Ressources'},
  fiber:{name:'Fibres',cls:res('Fibers'),category:'Ressources'},
  hide:{name:'Peau',cls:res('Hide'),category:'Ressources'},
  metal:{name:'Lingot de métal',cls:res('MetalIngot'),category:'Ressources'},
  crystal:{name:'Cristal',cls:res('Crystal'),category:'Ressources'},
  paste:{name:'Ciment',cls:res('ChitinPaste'),category:'Ressources'},
  pick:{name:'Pioche en métal',cls:weapon('PrimalItem_WeaponMetalPick'),category:'Équipements'},
  hatchet:{name:'Hache en métal',cls:weapon('PrimalItem_WeaponMetalHatchet'),category:'Équipements'},
  crossbow:{name:'Arbalète',cls:weapon('PrimalItem_WeaponCrossbow'),category:'Armes'},
  spyglass:{name:'Longue-vue',cls:asset('Test','PrimalItem_WeaponSpyglass'),category:'Équipements'},
  tranq:{name:'Flèche tranquillisante',cls:weapon('PrimalItemAmmo_ArrowTranq'),category:'Consommables'},
  narcotic:{name:'Narcotique',cls:consumable('Narcotic'),category:'Consommables'},
  heal:{name:'Breuvage médical',cls:consumable('HealSoup'),category:'Consommables'},
  bed:{name:'Lit simple',cls:asset('CoreBlueprints/Items/Structures/Misc','PrimalItemStructure_Bed_Simple'),category:'Structures'},
  element:{name:'Élément',cls:res('Element'),category:'Ressources'},
  polymer:{name:'Polymère',cls:res('Polymer'),category:'Ressources'},
  cryopod:{name:'Cryopod vide',cls:custom('/Game/Extinction/CoreBlueprints/Weapons','PrimalItem_WeaponEmptyCryopod'),category:'Équipements',single:true},
  scsCryo:{name:'Cryopod SCS (SCS Collection)',cls:custom('/SCS/SCSCryopod','PrimalItem_SCSCollection'),category:'SCS',single:true},
  spino:{name:'Selle de Spino',cls:saddle('SpinoSaddle'),category:'Selles'},
  rex:{name:'Selle de Rex',cls:saddle('RexSaddle'),category:'Selles'},
  yuty:{name:'Selle de Yutyrannus',cls:saddle('YutySaddle'),category:'Selles'},
  giga:{name:'Selle de Giganotosaure',cls:saddle('GigantSaddle'),category:'Selles'},
  argent:{name:'Selle d’Argentavis',cls:saddle('ArgentavisSaddle'),category:'Selles'},
  theri:{name:'Selle de Thérizinosaure',cls:saddle('TherizinosaurusSaddle'),category:'Selles'},
  dread:{name:'Selle plateforme de Dreadnoughtus',cls:custom('/Game/Extinction/CoreBlueprints/Items/Saddle','PrimalItemArmor_DreadSaddle_Platform'),category:'Selles'},
  raptor:{name:'Selle de raptor',cls:saddle('RaptorSaddle'),category:'Selles'},
  rocket:{name:'Lance-roquettes',cls:weapon('PrimalItem_WeaponRocketLauncher'),category:'Armes'},
  rifle:{name:'Carabine à canon long',cls:weapon('PrimalItem_WeaponOneShotRifle'),category:'Armes'},
  cake:{name:'Gâteau aux légumes sucrés',cls:consumable('SweetVeggieCake'),category:'Consommables'},
  canteen:{name:'Gourde en polymère',cls:consumable('CanteenCraftable'),category:'Équipements'},
  meat:{name:'Viande cuite',cls:consumable('CookedMeat'),category:'Consommables'},
  torch:{name:'Torche',cls:weapon('PrimalItem_WeaponTorch'),category:'Équipements'},
  fur:{name:'Plastron en fourrure',cls:asset('CoreBlueprints/Items/Armor/Fur','PrimalItemArmor_FurShirt'),category:'Armures'},
  kibble:{name:'Croquette exceptionnelle',cls:consumable('Kibble_Base_XLarge'),category:'Consommables'},
  eggRaptor:{name:'Œuf de raptor',cls:asset('Test','PrimalItemConsumable_Egg_Raptor'),category:'Consommables'},
  eggArgent:{name:'Œuf d’Argentavis',cls:asset('Test','PrimalItemConsumable_Egg_Argent'),category:'Consommables'},
  foundation:{name:'Fondation en métal',cls:asset('CoreBlueprints/Items/Structures/Metal','PrimalItemStructure_MetalFloor'),category:'Structures'}
});
const ENABLED=new Set(['omegaBasic','omegaBeta','omegaGamma','omegaDelta','omegaElite','omegaAlpha','omegaApex','omegaAncient','omegaEndless','chaosXpSmall','chaosXpMedium','chaosStamina','chaosForge','chaosSmithy','chaosBed','chaosEggAnky','chaosEggArgent','chaosBoots','chaosGloves','chaosHelmet','chaosPants','chaosShirt','stone','metal','crystal','paste','element','polymer','cryopod','scsCryo','spino','rex','yuty','giga','argent','theri','dread','raptor','rocket','rifle','cake','canteen','meat','torch','fur','kibble','eggRaptor','eggArgent','foundation','pick','crossbow','spyglass','tranq','narcotic','heal']);
const rw=(id,quantity=1)=>({id,quantity,quality:0});
const ADVENT=[
 ['500 lingots de métal',rw('metal',500)],['3 Cryopods SCS',rw('scsCryo',3)],['1 selle de Spino',rw('spino')],['300 pâtes de ciment',rw('paste',300)],['200 cristaux',rw('crystal',200)],['50 éléments',rw('element',50)],['1 longue-vue',rw('spyglass')],['1 lance-roquettes',rw('rocket')],['1 selle de Rex',rw('rex')],['20 breuvages médicinaux',rw('heal',20)],['1 selle de Yutyrannus',rw('yuty')],['500 polymères',rw('polymer',500)],['100 éléments',rw('element',100)],['1 selle de Giganotosaure',rw('giga')],['25 gâteaux aux légumes sucrés',rw('cake',25)],['1 selle d’Argentavis',rw('argent')],['1 carabine à canon long',rw('rifle')],['1 000 polymères',rw('polymer',1000)],['1 gourde en polymère',rw('canteen')],['1 selle de Thérizinosaure',rw('theri')],['2 000 lingots de métal',rw('metal',2000)],['10 Cryopods SCS',rw('scsCryo',10)],['250 éléments',rw('element',250)],['1 selle de Dreadnoughtus',rw('dread')]
];
const bt=(xp,title,...rewards)=>({xp,title,rewards});
const TRACKS=[
 {id:'principal',name:'Dragontopia · Classique',map:'DRAGONTOPIA',tiers:[
 bt(25,'5 breuvages médicinaux',rw('heal',5)),bt(45,'20 viandes cuites',rw('meat',20)),bt(75,'1 pioche en métal',rw('pick')),bt(95,'1 arbalète et 25 flèches tranquillisantes',rw('crossbow'),rw('tranq',25)),bt(115,'1 torche',rw('torch')),bt(150,'250 lingots de métal',rw('metal',250)),bt(175,'150 cristaux',rw('crystal',150)),bt(195,'1 plastron en fourrure',rw('fur')),bt(225,'10 croquettes exceptionnelles',rw('kibble',10)),bt(250,'1 œuf de raptor',rw('eggRaptor')),bt(275,'10 fondations en métal',rw('foundation',10)),bt(300,'1 selle de raptor',rw('raptor')),bt(340,'1 selle d’Argentavis',rw('argent')),bt(380,'1 œuf d’Argentavis',rw('eggArgent')),bt(425,'100 éléments',rw('element',100))]},
 {id:'chaos',name:'Ragnarok · Primal Chaos',map:'RAGNAROK',tiers:[
 bt(25,'3 petites potions XP et 5 pâtes d’endurance Chaos',rw('chaosXpSmall',3),rw('chaosStamina',5)),
 bt(75,'Forge et atelier Chaos',rw('chaosForge'),rw('chaosSmithy')),
 bt(150,'Lit Chaos et 2 potions XP moyennes',rw('chaosBed'),rw('chaosXpMedium',2)),
 bt(275,'Œufs fécondés Ankylosaure Beta et Argentavis Beta',rw('chaosEggAnky'),rw('chaosEggArgent')),
 bt(425,'Ensemble volcanique complet · 5 pièces',rw('chaosBoots'),rw('chaosGloves'),rw('chaosHelmet'),rw('chaosPants'),rw('chaosShirt'))]},

 {id:'nemesis',name:'Primal Nemesis',map:null,tiers:[bt(25,'1 pioche en métal',rw('pick')),bt(75,'150 lingots de métal',rw('metal',150)),bt(150,'150 cristaux',rw('crystal',150)),bt(275,'1 selle de Spino',rw('spino')),bt(425,'100 éléments',rw('element',100))]},
 {id:'omega',name:'Astraeos · ARK Omega Ascended',map:'ASTRAEOS',tiers:[
 bt(25,'20 essences Basic Omega',rw('omegaBasic',20)),
 bt(75,'15 essences Beta et 5 Gamma Omega',rw('omegaBeta',15),rw('omegaGamma',5)),
 bt(150,'10 essences Delta et 5 Elite Omega',rw('omegaDelta',10),rw('omegaElite',5)),
 bt(275,'5 essences Alpha et 2 Apex Omega',rw('omegaAlpha',5),rw('omegaApex',2)),
 bt(425,'1 essence Ancient et 1 Endless Omega',rw('omegaAncient'),rw('omegaEndless'))]},

 {id:'supreme',name:'ARK Supreme',map:null,tiers:[bt(25,'20 narcotiques',rw('narcotic',20)),bt(75,'1 arbalète',rw('crossbow')),bt(150,'10 croquettes exceptionnelles',rw('kibble',10)),bt(275,'1 selle de Rex',rw('rex')),bt(425,'150 éléments',rw('element',150))]},
 {id:'anunnaki',name:'Anunnaki Ascended',map:null,tiers:[bt(25,'1 torche',rw('torch')),bt(75,'150 cristaux',rw('crystal',150)),bt(150,'1 selle de raptor',rw('raptor')),bt(275,'1 selle d’Argentavis',rw('argent')),bt(425,'1 selle de Giganotosaure',rw('giga'))]},
 {id:'descended',name:'ARK Descended',map:null,tiers:[bt(25,'5 breuvages médicinaux',rw('heal',5)),bt(75,'250 lingots de métal',rw('metal',250)),bt(150,'10 fondations en métal',rw('foundation',10)),bt(275,'3 Cryopods SCS',rw('scsCryo',3)),bt(425,'150 éléments',rw('element',150))]},
 {id:'jurassic',name:'Jurassic Awakening',map:null,tiers:[bt(25,'20 viandes cuites',rw('meat',20)),bt(75,'1 pioche en métal',rw('pick')),bt(150,'1 gourde en polymère',rw('canteen')),bt(275,'1 plastron en fourrure',rw('fur')),bt(425,'1 selle de raptor',rw('raptor'))]}
];
const parisDate=t=>Object.fromEntries(new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Paris',year:'numeric',month:'numeric',day:'numeric'}).formatToParts(new Date(t*1000)).filter(x=>x.type!=='literal').map(x=>[x.type,Number(x.value)]));
const giftKey=(...parts)=>'award-'+createHash('sha256').update(parts.join('|')).digest('hex').slice(0,48);
const normalize=s=>String(s||'').normalize('NFKC').toLowerCase().replace(/’/g,"'").replace(/\s+/g,' ').trim();
const knownSeasonReward=title=>{
 const key=normalize(title),items=[...ADVENT.map(([title,r])=>({title,rewards:[r]})),...TRACKS.flatMap(t=>t.tiers)];
 const x=items.find(r=>normalize(r.title)===key||normalize(r.title).replace(/cryopods scs$/,'cryopods')===key);
 return x?.rewards||null;
};
const requiredMaps=rs=>[...new Set(rs.map(x=>REWARDS[x.id]?.map).filter(Boolean))];
const showRewards=rs=>rs.map(x=>({id:x.id,name:REWARDS[x.id]?.name||'Récompense incompatible',quantity:x.quantity,quality:x.quality||0}));
function validRewards(rewards){
  if(!Array.isArray(rewards)||!rewards.length||rewards.length>12)return null;
  const seen=new Set(),out=[];
  for(const x of rewards){
    if(!x||!Object.hasOwn(REWARDS,x.id)||!ENABLED.has(x.id)||seen.has(x.id)||!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>10000||!Number.isInteger(x.quality??0)||(x.quality??0)<0||(x.quality??0)>5)return null;
    if(REWARDS[x.id].single&&x.quantity>25)return null;
    if((x.quality??0)>0&&!['pick','hatchet','crossbow'].includes(x.id))return null;
    seen.add(x.id);out.push({id:x.id,quantity:x.quantity,quality:x.quality??0});
  }return requiredMaps(out).length>1?null:out;
}
const replaceCryos=rs=>Array.isArray(rs)?rs.map(r=>r?.id==='cryopod'?{...r,id:'scsCryo'}:r):rs;
const scsTitle=title=>title.replace(/\bcryopods?\b(?:(?: classiques?| vides?))?(?! SCS)/gi,'Cryopods SCS');
function itemDef(x){const r=REWARDS[x.id],name=r.name+' x'+x.quantity;
  if(x.id==='coins')return {type:'coins',amount:x.quantity,name:'coins',blob:''};
  const blob=x.quality>0?['I',r.cls,x.quantity,'1','0','0','','','','','',name,'',x.quality].join('|'):['S',r.cls,x.quantity,'100','0','0','','','','','',name,'0'].join('|');
  return {type:'adminshop',amount:1,name,blob};
}
export function clusterAdapter(env=process.env,call=rconRequest){
  const ids=[...new Set(['ASTRAEOS','RAGNAROK','DRAGONTOPIA',...Object.keys(env).filter(k=>/^RCON_[A-Z0-9_]+_HOST$/.test(k)).map(k=>k.slice(5,-5))])];
  const maps=ids.map(id=>({id,name:env['RCON_'+id+'_NAME']||id,host:env['RCON_'+id+'_HOST'],port:Number(env['RCON_'+id+'_PORT']),password:env['RCON_'+id+'_PASSWORD']||env.RCON_PASSWORD}));
  const configured=m=>!!(m.host&&Number.isInteger(m.port)&&m.port>0&&m.port<=65535&&m.password);
  async function findOnlinePlayer(playerId){
    if(!EOS.test(playerId))return {complete:false,matches:[]};
    const checks=await Promise.all(maps.map(async m=>{if(!configured(m))return null;try{const ids=playerIds(await call(m,'ListPlayers'));return ids===null?null:{id:m.id,match:ids.has(playerId.toLowerCase())};}catch{return null}}));
    return {complete:checks.every(x=>x!==null),matches:checks.filter(x=>x?.match).map(x=>({id:x.id}))};
  }
  function mapFromServer(server){const s=String(server).toUpperCase().replace(/[^A-Z0-9]+/g,' ');const found=maps.filter(m=>configured(m)&&(' '+s+' ').includes(' '+m.id.replace(/_/g,' ')+' '));return found.length===1?found[0].id:null;}
  return {findOnlinePlayer,mapFromServer,maps:maps.filter(configured).map(m=>({id:m.id,name:m.name}))};
}
async function safetyBackup(dir){
  if(!dir)return;
  const folder=join(dir,'coffre-backups');mkdirSync(folder,{recursive:true,mode:0o700});
  const dst=join(folder,'pre-coffre-scs-v5.sqlite');if(existsSync(dst))return;
  const tmp=dst+'.tmp';if(existsSync(tmp))unlinkSync(tmp);
  const source=new DatabaseSync(join(dir,'shop.sqlite'),{readOnly:true});
  try{await backup(source,tmp);chmodSync(tmp,0o600);const check=new DatabaseSync(tmp,{readOnly:true});try{if(check.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('backup integrity');}finally{check.close()}renameSync(tmp,dst);}
  finally{source.close()}
  console.log('CMD COFFRE backup SQLite verified');
}
export async function createCoffre({db,dir,env=process.env,cluster=clusterAdapter(env),clock=NOW}){
  await safetyBackup(dir);
  const scsMaps=new Set(String(env.CMD_COFFRE_SCS_MAPS||'ASTRAEOS,RAGNAROK,DRAGONTOPIA').split(',').map(s=>s.trim().toUpperCase()).filter(Boolean));
  const mapCompatible=(rs,id)=>cluster.maps.some(m=>m.id===id)&&requiredMaps(rs).every(m=>m===id)&&(!rs.some(r=>r.id==='scsCryo')||scsMaps.has(id));
  const mode=()=>env.CMD_COFFRE_MODE==='enabled';
  const founderSetting=String(env.CMD_FOUNDER_DISCORD_IDS||'');
  let founderTokens=founderSetting.split(/[\s,;]+/);
  if(founderSetting.trim().startsWith('['))try{const parsed=JSON.parse(founderSetting);if(Array.isArray(parsed))founderTokens=parsed.filter(x=>typeof x==='string');}catch{}
  const founders=new Set(founderTokens.filter(x=>DISCORD.test(x)));
  const pilotTarget=String(env.CMD_COFFRE_TEST_EOS||'').toLowerCase();
  console.log('CMD COFFRE configured founder count='+founders.size);
  await db.batch([
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_gifts(id TEXT PRIMARY KEY,title TEXT NOT NULL,rewards TEXT NOT NULL,audience TEXT NOT NULL,recipient TEXT NOT NULL DEFAULT '',map TEXT NOT NULL DEFAULT '',starts INTEGER NOT NULL,expires INTEGER NOT NULL,created INTEGER NOT NULL,created_by TEXT NOT NULL)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_claims(id TEXT PRIMARY KEY,gift TEXT NOT NULL,player TEXT NOT NULL,map TEXT NOT NULL,status TEXT NOT NULL,created INTEGER NOT NULL,updated INTEGER NOT NULL,receipt TEXT NOT NULL DEFAULT '',UNIQUE(gift,player))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_mail(mail_id INTEGER PRIMARY KEY,claim TEXT NOT NULL,ordinal INTEGER NOT NULL,state TEXT NOT NULL DEFAULT 'pending',sent_at INTEGER NOT NULL DEFAULT 0,UNIQUE(claim,ordinal))`),
    db.prepare(`CREATE INDEX IF NOT EXISTS cmd_coffre_claim_player ON cmd_coffre_claims(player,updated)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_events(id INTEGER PRIMARY KEY AUTOINCREMENT,claim TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,at INTEGER NOT NULL,note TEXT NOT NULL DEFAULT '')`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_program_awards(year INTEGER NOT NULL,player TEXT NOT NULL,program TEXT NOT NULL,award_key TEXT NOT NULL,gift TEXT NOT NULL,created INTEGER NOT NULL,PRIMARY KEY(year,player,program,award_key))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_map_xp(year INTEGER NOT NULL,player TEXT NOT NULL,map TEXT NOT NULL,source TEXT NOT NULL,xp INTEGER NOT NULL,created INTEGER NOT NULL,actor TEXT NOT NULL,PRIMARY KEY(year,player,map,source))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_season_imports(id TEXT PRIMARY KEY,guild TEXT NOT NULL,reward_id INTEGER NOT NULL,claim_id INTEGER NOT NULL,discord_id TEXT NOT NULL,player TEXT NOT NULL,title TEXT NOT NULL,gift TEXT NOT NULL DEFAULT '',created INTEGER NOT NULL,UNIQUE(guild,reward_id,player),UNIQUE(guild,claim_id))`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_advent_recovery(id TEXT PRIMARY KEY,year INTEGER NOT NULL,player TEXT NOT NULL,discord_id TEXT NOT NULL,created INTEGER NOT NULL,new_gifts INTEGER NOT NULL DEFAULT 0)`),
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_season_catalog(guild TEXT NOT NULL,reward_id INTEGER NOT NULL,rewards TEXT NOT NULL,actor TEXT NOT NULL,updated INTEGER NOT NULL,PRIMARY KEY(guild,reward_id))`)
  ]);
  // Process crash after reservation is never silently retried.
  await db.prepare("UPDATE cmd_coffre_claims SET status='verification_required',updated=? WHERE status='reserved'").bind(clock()).run();
  // Before the service accepts requests, atomically migrate each unsent gift.
  // Never rewrite sent, partially sent, uncertain or shared historical rewards.
  async function migrateScsGifts(){
    const candidates=(await db.prepare('SELECT * FROM cmd_coffre_gifts WHERE rewards LIKE ?').bind('%"cryopod"%').all()).results;
    let available=0,pending=0,protectedCount=0;
    for(const g of candidates){
      const old=JSON.parse(g.rewards),legacy=old.find(r=>r.id==='cryopod');
      if(!legacy)continue;
      const rs=validRewards(replaceCryos(old));
      if(!rs||(g.map&&!mapCompatible(rs,g.map))){protectedCount++;continue;}
      const cs=(await db.prepare("SELECT * FROM cmd_coffre_claims WHERE gift=?").bind(g.id).all()).results;
      const update=db.prepare("UPDATE cmd_coffre_gifts SET title=?,rewards=? WHERE id=? AND rewards=?").bind(scsTitle(g.title),JSON.stringify(rs),g.id,g.rewards);
      if(!cs.length){available+=(await update.run()).meta.changes;continue;}
      if(g.audience!=='one'||cs.length!==1||cs[0].status!=='awaiting_game_claim'||!mapCompatible(rs,cs[0].map)){protectedCount++;continue;}
      const c=cs[0],mail=(await db.prepare("SELECT m.mail_id,m.state,b.claimed,b.item_blob,b.player FROM cmd_coffre_mail m LEFT JOIN mailbox b ON b.id=m.mail_id WHERE m.claim=? ORDER BY m.ordinal").bind(c.id).all()).results;
      const legacyBlob=itemDef({...legacy,quantity:1}).blob;
      const rows=mail.filter(m=>m.item_blob===legacyBlob);
      if(!mail.length||mail.some(m=>m.state!=='pending'||m.claimed!==0||m.player!==c.player)||rows.length!==legacy.quantity){protectedCount++;continue;}
      const replacement=itemDef({id:'scsCryo',quantity:1,quality:0});
      await db.batch([update,...rows.map(m=>db.prepare("UPDATE mailbox SET item_name=?,item_blob=? WHERE id=? AND claimed=0 AND item_blob=?").bind(replacement.name,replacement.blob,m.mail_id,legacyBlob))]);
      pending++;
    }
    console.log('CMD COFFRE SCS migration: available='+available+' pending='+pending+' protected='+protectedCount);
  }
  await migrateScsGifts();
  const link=async discordId=>{
    if(!DISCORD.test(discordId))return null;
    const r=await db.prepare(`SELECT d.player,COALESCE(a.name,d.name) AS name,a.coins, CASE WHEN v.discord_id IS NOT NULL THEN 'portal_code' ELSE 'shop_code' END AS source FROM discord_links d LEFT JOIN cmd_portal_verified_links v ON v.discord_id=d.discord_id AND v.player=d.player LEFT JOIN accounts a ON a.player=d.player WHERE d.discord_id=? AND (v.discord_id IS NOT NULL OR (length(trim(d.dname))>0 AND a.player IS NOT NULL)) AND NOT EXISTS(SELECT 1 FROM discord_links x WHERE lower(x.player)=lower(d.player) AND x.discord_id<>d.discord_id) AND NOT EXISTS(SELECT 1 FROM cmd_portal_verified_links x WHERE (x.discord_id=d.discord_id AND x.player<>d.player) OR (lower(x.player)=lower(d.player) AND x.discord_id<>d.discord_id))`).bind(discordId).first();
    return r&&EOS.test(r.player)?r:null;
  };
  // Operator-authorized legacy Advent recovery. Exact, verified identity only.
  // Never clear a reservation, replace an existing gift or replay a mailbox response.
  async function recoverAdvent(logPending=false){
    if(!mode()||!env.CMD_COFFRE_ADVENT_RECOVERY)return null;
    let job;try{job=JSON.parse(env.CMD_COFFRE_ADVENT_RECOVERY)}catch{return null}
    if(!job||!GIFT.test(String(job.id||''))||!Number.isInteger(job.year)||!['discord-id','discord-name','game-name'].includes(job.kind)||typeof job.target!=='string'||!job.target.trim()||job.target.length>100)return null;
    const prior=await db.prepare("SELECT new_gifts FROM cmd_coffre_advent_recovery WHERE id=?").bind(job.id).first();
    if(prior)return prior;
    const t=clock(),d=parisDate(t);
    if(job.year<2020||job.year>d.year||(job.year===d.year&&(d.month<12||d.day<24)))return null;
    const value=job.target.trim().toLowerCase();
    let rows;
    if(job.kind==='discord-id'){
      if(!DISCORD.test(value))return null;
      rows=(await db.prepare("SELECT discord_id FROM discord_links WHERE discord_id=?").bind(value).all()).results;
    }else if(job.kind==='discord-name'){
      rows=(await db.prepare("SELECT discord_id FROM discord_links WHERE lower(trim(dname))=?").bind(value).all()).results;
    }else{
      rows=(await db.prepare("SELECT DISTINCT d.discord_id FROM discord_links d LEFT JOIN accounts a ON a.player=d.player LEFT JOIN cmd_portal_verified_links v ON v.discord_id=d.discord_id AND v.player=d.player WHERE lower(trim(a.name))=? OR lower(trim(d.name))=? OR lower(trim(v.name))=?").bind(value,value,value).all()).results;
    }
    // Even an ambiguous unverified record prevents an automatic assignment.
    if(rows.length!==1){if(logPending)console.log('CMD COFFRE Advent recovery pending: '+(rows.length===0?'target not linked':'ambiguous target'));return null}
    const actor=rows[0].discord_id,user=await link(actor);
    if(!user){if(logPending)console.log('CMD COFFRE Advent recovery pending: character link not verified');return null}
    const st=[db.prepare("INSERT OR IGNORE INTO cmd_coffre_advent_recovery(id,year,player,discord_id,created) VALUES(?,?,?,?,?)").bind(job.id,job.year,user.player,actor,t)];
    for(const [i,[name,reward]] of ADVENT.entries()){
      const day=i+1,key=String(day),id=giftKey(job.year,user.player,'advent',key),rs=validRewards([reward]);
      if(!rs)throw Error('Advent recovery reward invalid');
      // The job gate also prevents repeated execution if the name is later reassigned.
      st.push(db.prepare("INSERT OR IGNORE INTO cmd_coffre_program_awards(year,player,program,award_key,gift,created) SELECT ?,?,'advent',?,?,? WHERE EXISTS(SELECT 1 FROM cmd_coffre_advent_recovery WHERE id=? AND player=? AND discord_id=?)").bind(job.year,user.player,key,id,t,job.id,user.player,actor));
      st.push(db.prepare("INSERT OR IGNORE INTO cmd_coffre_gifts(id,title,rewards,audience,recipient,map,starts,expires,created,created_by) SELECT ?,?,?,'one',?,'',?,0,?,'legacy-advent-recovery' WHERE EXISTS(SELECT 1 FROM cmd_coffre_advent_recovery WHERE id=? AND player=? AND discord_id=?) AND EXISTS(SELECT 1 FROM cmd_coffre_program_awards WHERE year=? AND player=? AND program='advent' AND award_key=? AND gift=?)").bind(id,'Avent '+job.year+' - '+day+' décembre : '+name,JSON.stringify(rs),user.player,t,t,job.id,user.player,actor,job.year,user.player,key,id));
    }
    // No mailbox entries are created here. The ordinary redeem and verify pipeline remains mandatory.
    const writes=await db.batch(st);
    if(writes[0].meta.changes!==1)return null;
    const added=writes.filter((_,i)=>i>0&&i%2===0).reduce((n,r)=>n+r.meta.changes,0);
    await db.prepare("UPDATE cmd_coffre_advent_recovery SET new_gifts=? WHERE id=? AND player=?").bind(added,job.id,user.player).run();
    const counts=(await db.prepare("SELECT COUNT(*) AS total,SUM(c.id IS NULL) AS available,SUM(c.status='delivered') AS delivered,SUM(c.id IS NOT NULL AND c.status<>'delivered') AS pending FROM cmd_coffre_program_awards a JOIN cmd_coffre_gifts g ON g.id=a.gift LEFT JOIN cmd_coffre_claims c ON c.gift=g.id AND c.player=a.player WHERE a.year=? AND a.player=? AND a.program='advent'").bind(job.year,user.player).first());
    console.log('CMD COFFRE Advent recovery committed: new='+added+' total='+counts.total+' available='+Number(counts.available||0)+' delivered='+Number(counts.delivered||0)+' pending='+Number(counts.pending||0));
    return {new_gifts:added};
  }
  const decode=g=>({...g,rewards:JSON.parse(g.rewards)});
  const store={
    async getEligibleGift(player,gift){
      const t=clock();
      const g=await db.prepare(`SELECT g.* FROM cmd_coffre_gifts g WHERE g.id=? AND g.starts<=? AND (g.expires=0 OR g.expires>?) AND (g.audience='all' OR g.recipient=?) AND NOT EXISTS(SELECT 1 FROM cmd_coffre_claims c WHERE c.player=? AND c.gift=g.id)`).bind(gift,t,t,player,player).first();
      return g?decode(g):null;
    },
    async reserveOnce({playerId,giftId,mapId}){
      const id=randomUUID(),t=clock();
      const r=await db.prepare(`INSERT OR IGNORE INTO cmd_coffre_claims(id,gift,player,map,status,created,updated) SELECT ?,g.id,?,?,'reserved',?,? FROM cmd_coffre_gifts g WHERE g.id=? AND g.starts<=? AND (g.expires=0 OR g.expires>?) AND (g.audience='all' OR g.recipient=?)`).bind(id,playerId,mapId,t,t,giftId,t,t,playerId).run();
      return r.meta.changes===1?{id}:null;
    },
    async releaseUnsent(id){await db.prepare("DELETE FROM cmd_coffre_claims WHERE id=? AND status='reserved' AND NOT EXISTS(SELECT 1 FROM cmd_coffre_mail WHERE claim=?)").bind(id,id).run();},
    async markUncertain(id){await db.prepare("UPDATE cmd_coffre_claims SET status='verification_required',updated=? WHERE id=? AND status<>'delivered'").bind(clock(),id).run();},
    async markDelivered(id,receipt){await db.prepare("UPDATE cmd_coffre_claims SET status='delivered',updated=?,receipt=? WHERE id=?").bind(clock(),asText(receipt,300),id).run();}
  };
  const delivery={
    async isCompatible(gift,map){return (!gift.map||gift.map===map.id)&&!!validRewards(gift.rewards)&&mapCompatible(gift.rewards,map.id);},
    async send({gift,playerId,map,idempotencyKey:id}){
      const t=clock(),st=[];
      const reservation=await db.prepare("SELECT id FROM cmd_coffre_claims WHERE id=? AND player=? AND map=? AND status='reserved'").bind(id,playerId,map.id).first();
      if(!reservation)throw Error('Reservation no longer valid');
      // No direct RCON GiveItemToPlayer: it needs an implant ID. Use the actual
      // Shop & Auctions mailbox schema; each native claim is map-bound below.
      const pieces=gift.rewards.flatMap(x=>REWARDS[x.id].single?Array.from({length:x.quantity},()=>({...x,quantity:1})): [x]);
      for(const [i,x] of pieces.entries()){
        const a=itemDef(x);
        st.push(db.prepare("INSERT INTO mailbox(player,type,amount,item_name,item_blob,note,created) VALUES(?,?,?,?,?,?,?)").bind(playerId,a.type,a.amount,a.name,a.blob,'COFFRE EXTINCTION - '+map.id,t));
        st.push(db.prepare("INSERT INTO cmd_coffre_mail(mail_id,claim,ordinal) VALUES(last_insert_rowid(),?,?)").bind(id,i));
      }
      st.push(db.prepare("UPDATE cmd_coffre_claims SET status='awaiting_game_claim',updated=? WHERE id=? AND status='reserved'").bind(t,id));
      st.push(db.prepare("INSERT INTO cmd_coffre_events(claim,actor,action,at) VALUES(?,?,'mailbox_staged',?)").bind(id,'system',t));
      await db.batch(st);
      console.log('CMD COFFRE staged map='+map.id+' rewards='+gift.rewards.length);
      return {queued:true};
    }
  };
  async function list(player){
    const t=clock();
    const available=(await db.prepare(`SELECT g.id,g.title,g.rewards,g.map,g.starts,g.expires FROM cmd_coffre_gifts g WHERE (g.audience='all' OR g.recipient=?) AND g.starts<=? AND (g.expires=0 OR g.expires>?) AND NOT EXISTS(SELECT 1 FROM cmd_coffre_claims c WHERE c.gift=g.id AND c.player=?) ORDER BY g.created DESC LIMIT 100`).bind(player,t,t,player).all()).results.map(g=>({...g,rewards:showRewards(JSON.parse(g.rewards))}));
    const history=(await db.prepare(`SELECT c.id,c.gift,c.map,c.status,c.created,c.updated,g.title,g.rewards,(SELECT count(*) FROM cmd_coffre_mail m WHERE m.claim=c.id) total,(SELECT count(*) FROM cmd_coffre_mail m WHERE m.claim=c.id AND m.state='sent') sent FROM cmd_coffre_claims c JOIN cmd_coffre_gifts g ON g.id=c.gift WHERE c.player=? ORDER BY c.created DESC LIMIT 100`).bind(player).all()).results.map(g=>({...g,rewards:showRewards(JSON.parse(g.rewards)),canConfirm:g.status==='verification_required'&&g.total>0&&g.sent===g.total}));
    const seasonPending=(await db.prepare("SELECT id,title,reward_id,created FROM cmd_coffre_season_imports WHERE player=? AND gift='' ORDER BY created DESC LIMIT 100").bind(player).all()).results;
    return {available,history,seasonPending};
  }
  async function programState(player){
    const t=clock(),d=parisDate(t);
    const awards=(await db.prepare("SELECT program,award_key,gift FROM cmd_coffre_program_awards WHERE year=? AND player=?").bind(d.year,player).all()).results;
    const claimed=awards.filter(x=>x.program==='advent').map(x=>Number(x.award_key));
    const active=d.month===12;
    const earned=(await db.prepare("SELECT c.map,count(*) n FROM cmd_coffre_program_awards a JOIN cmd_coffre_claims c ON c.gift=a.gift AND c.player=a.player WHERE a.year=? AND a.player=? AND a.program='advent' AND c.status='delivered' GROUP BY c.map").bind(d.year,player).all()).results;
    const added=(await db.prepare("SELECT map,SUM(xp) xp FROM cmd_coffre_map_xp WHERE year=? AND player=? GROUP BY map").bind(d.year,player).all()).results;
    let extraMaps={};try{extraMaps=JSON.parse(env.CMD_COFFRE_TRACK_MAPS||'{}')}catch{}
    const definitions=TRACKS.map(track=>({...track,map:track.map??(typeof extraMaps?.[track.id]==='string'?extraMaps[track.id]:null)})).filter(track=>track.map&&cluster.maps.some(m=>m.id===track.map));
    // One pass per configured map; a future map defaults to verified vanilla items.
    const tracks=cluster.maps.map(m=>{
      const track=definitions.find(t=>t.map===m.id)||{id:'classic-'+m.id,name:m.name+' · Classique',map:m.id,tiers:TRACKS[0].tiers};
      const xp=15*Number(earned.find(x=>x.map===m.id)?.n||0)+Number(added.find(x=>x.map===m.id)?.xp||0);
      return {id:track.id,name:track.name,map:m.id,xp,enabled:true,tiers:track.tiers.map(tier=>({xp:tier.xp,title:tier.title,rewards:showRewards(tier.rewards),claimed:awards.some(x=>x.program==='battle'&&x.award_key===m.id+':'+track.id+':'+tier.xp),available:xp>=tier.xp&&mapCompatible(tier.rewards,m.id)}))}
    });
    const pending=(await db.prepare("SELECT id,title,reward_id,created FROM cmd_coffre_season_imports WHERE player=? AND gift='' ORDER BY created DESC LIMIT 100").bind(player).all()).results;
    const n=await db.prepare("SELECT count(*) n FROM cmd_coffre_gifts g WHERE (g.audience='all' OR g.recipient=?) AND g.starts<=? AND (g.expires=0 OR g.expires>?) AND NOT EXISTS(SELECT 1 FROM cmd_coffre_claims c WHERE c.player=? AND c.gift=g.id)").bind(player,t,t,player).first();
    return {ok:true,year:d.year,month:d.month,day:d.day,active,advent:ADVENT.map(([title,r],i)=>({day:i+1,title,rewards:showRewards([r]),claimed:claimed.includes(i+1),available:active&&d.day>=i+1})),tracks,seasonPending:pending,availableCount:n.n};
  }
  async function grantProgram(actor,user,b){
    const state=await programState(user.player),year=state.year;
    let key,title,rewards,map='';
    if(b.program==='advent'){
      if(!state.active||!Number.isInteger(b.day)||b.day<1||b.day>24||state.day<b.day)return error('Case pas encore disponible.',409);
      key=String(b.day);const day=ADVENT[b.day-1];title='Avent '+year+' - '+b.day+' décembre : '+day[0];rewards=[day[1]];
    }else if(b.program==='battle'){
      const track=state.tracks.find(x=>x.id===b.track),tier=track?.tiers.find(x=>x.xp===b.xp);
      if(!tier||!track.enabled||!tier.available)return error('Palier verrouillé ou carte non configurée.',409);
      key=track.map+':'+track.id+':'+tier.xp;title='Battle Pass '+track.name+' - '+tier.title;map=track.map||'';
      rewards=(TRACKS.find(t=>t.id===track.id)||TRACKS[0]).tiers.find(t=>t.xp===tier.xp).rewards;
    }else return error('Programme inconnu');
    const id=giftKey(year,user.player,b.program,key),t=clock(),valid=validRewards(rewards);
    if(!valid)return error('Récompense non disponible',409);
    await db.batch([
      db.prepare("INSERT OR IGNORE INTO cmd_coffre_program_awards(year,player,program,award_key,gift,created) VALUES(?,?,?,?,?,?)").bind(year,user.player,b.program,key,id,t),
      db.prepare("INSERT OR IGNORE INTO cmd_coffre_gifts(id,title,rewards,audience,recipient,map,starts,expires,created,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id,title,JSON.stringify(valid),'one',user.player,map,t,0,t,actor)
    ]);
    console.log('CMD COFFRE program entitlement '+b.program+' recorded');
    return result({ok:true,giftId:id,status:'in_coffre',program:await programState(user.player)});
  }
  async function programXp(actor,b){
    const user=await link(String(b.targetDiscordId||''));if(!user)return error('Personnage non lié',404);
    if(b.verified!==true||!['vote','event'].includes(b.source))return error('Activité vérifiée requise');
    const t=clock(),d=parisDate(t),map=String(b.map||'');if(!cluster.maps.some(m=>m.id===map))return error('Carte invalide',409);
    const r=await db.prepare("INSERT OR IGNORE INTO cmd_coffre_map_xp(year,player,map,source,xp,created,actor) VALUES(?,?,?,?,?,?,?)").bind(d.year,user.player,map,b.source,b.source==='vote'?25:50,t,actor).run();
    return result({ok:true,added:r.meta.changes===1});
  }
  async function mapPassImport(actor,user,b){
    const guild=String(b.guildId||''),map=String(b.map||''),cycle=Number(b.cycle),tier=Number(b.tier),title=asText(b.title,100);
    const current=Math.max(0,Math.floor((clock()*1000-Date.UTC(2026,11,27))/(30*86400000)))+1;
    if(guild!==env.CMD_SEASON_GUILD_ID||!DISCORD.test(guild)||!['ASTRAEOS','RAGNAROK','DRAGONTOPIA'].includes(map)||!Number.isSafeInteger(cycle)||cycle<1||cycle!==current||!Number.isSafeInteger(tier)||tier<1||tier>100||!title)return error('Pass de combat invalide',403);
    const rs=validRewards(replaceCryos(knownSeasonReward(title)));
    if(!rs||!mapCompatible(rs,map)||!cluster.maps.some(m=>m.id===map))return error('Récompense incompatible ou non configurée',409);
    const id=giftKey('map-pass-v1',guild,map,cycle,tier,user.player),t=clock();
    await db.prepare('CREATE TABLE IF NOT EXISTS cmd_coffre_map_pass_imports (id TEXT PRIMARY KEY,guild TEXT NOT NULL,map TEXT NOT NULL,cycle INTEGER NOT NULL,tier INTEGER NOT NULL,actor TEXT NOT NULL,player TEXT NOT NULL,UNIQUE(guild,map,cycle,tier,actor),UNIQUE(guild,map,cycle,tier,player))').run();
    await db.prepare('INSERT OR IGNORE INTO cmd_coffre_map_pass_imports(id,guild,map,cycle,tier,actor,player) VALUES(?,?,?,?,?,?,?)').bind(id,guild,map,cycle,tier,actor,user.player).run();
    const reservation=await db.prepare('SELECT actor,player FROM cmd_coffre_map_pass_imports WHERE id=?').bind(id).first();
    if(!reservation||reservation.actor!==actor||reservation.player!==user.player)return error('Récompense déjà liée à un autre compte, contrôle manuel requis',409);
    await db.prepare("INSERT OR IGNORE INTO cmd_coffre_gifts(id,title,rewards,audience,recipient,map,starts,expires,created,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id,'Battle Pass '+map+' · Cycle '+cycle+' · Niveau '+tier+' : '+title,JSON.stringify(rs),'one',user.player,map,t,0,t,'map-pass-bridge').run();
    const gift=await db.prepare("SELECT recipient,map FROM cmd_coffre_gifts WHERE id=?").bind(id).first();
    if(!gift||gift.recipient!==user.player||gift.map!==map)return error('Contrôle manuel requis',409);
    return result({ok:true,giftId:id,status:'in_coffre'});
  }
  async function seasonImport(actor,user,b){
    const guild=String(b.guildId||''),rewardId=b.rewardId,claimId=b.claimId,title=asText(b.title,100);
    if(guild!==env.CMD_SEASON_GUILD_ID||!DISCORD.test(guild)||!Number.isSafeInteger(rewardId)||rewardId<1||!Number.isSafeInteger(claimId)||claimId<1||!title)return error('Season Pass invalide',403);
    const t=clock(),id=giftKey('season',guild,rewardId,user.player);
    // A reconciled or relinked external claim cannot generate a second reward.
    const prior=await db.prepare("SELECT * FROM cmd_coffre_season_imports WHERE guild=? AND (claim_id=? OR (reward_id=? AND player=?))").bind(guild,claimId,rewardId,user.player).first();
    if(prior&&(prior.player!==user.player||prior.discord_id!==actor||prior.reward_id!==rewardId||prior.claim_id!==claimId))return error('Récompense de saison déjà associée, contrôle manuel requis',409);
    await db.prepare("INSERT OR IGNORE INTO cmd_coffre_season_imports(id,guild,reward_id,claim_id,discord_id,player,title,created) VALUES(?,?,?,?,?,?,?,?)").bind(id,guild,rewardId,claimId,actor,user.player,title,t).run();
    const row=await db.prepare("SELECT * FROM cmd_coffre_season_imports WHERE id=?").bind(id).first();
    if(!row)return error('Contrôle manuel requis',409);
    if(!row.gift){
      const config=await db.prepare("SELECT rewards FROM cmd_coffre_season_catalog WHERE guild=? AND reward_id=?").bind(guild,rewardId).first();
      const rs=validRewards(replaceCryos(config?JSON.parse(config.rewards):knownSeasonReward(row.title)));
      if(!rs||!cluster.maps.some(m=>mapCompatible(rs,m.id)))return result({ok:true,status:'pending_catalog'});
      await db.batch([
        db.prepare("INSERT OR IGNORE INTO cmd_coffre_gifts(id,title,rewards,audience,recipient,map,starts,expires,created,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id,'Season Pass - '+(rs.some(r=>r.id==='scsCryo')?scsTitle(row.title):row.title),JSON.stringify(rs),'one',user.player,requiredMaps(rs)[0]||'',t,0,t,'season-bridge'),
        db.prepare("UPDATE cmd_coffre_season_imports SET gift=? WHERE id=? AND gift=''").bind(id,id)
      ]);
      console.log('CMD COFFRE season entitlement imported');
    }
    const claim=await db.prepare("SELECT status FROM cmd_coffre_claims WHERE gift=? AND player=?").bind(id,user.player).first();
    return result({ok:true,status:claim?.status==='delivered'?'delivered':claim?.status||'in_coffre'});
  }
  async function seasonMap(actor,b){
    const guild=String(env.CMD_SEASON_GUILD_ID||''),rewardId=b.rewardId,rs=validRewards(replaceCryos(b.rewards));
    if(!DISCORD.test(guild)||!Number.isSafeInteger(rewardId)||rewardId<1||!rs)return error('Configuration invalide');
    if(!await db.prepare("SELECT 1 AS found FROM cmd_coffre_season_imports WHERE guild=? AND reward_id=?").bind(guild,rewardId).first())return error('Récompense de saison inconnue',404);
    await db.prepare("INSERT INTO cmd_coffre_season_catalog(guild,reward_id,rewards,actor,updated) VALUES(?,?,?,?,?) ON CONFLICT(guild,reward_id) DO UPDATE SET rewards=excluded.rewards,actor=excluded.actor,updated=excluded.updated").bind(guild,rewardId,JSON.stringify(rs),actor,clock()).run();
    return result({ok:true});
  }
  async function createGift(actor,body){
    const rewards=validRewards(replaceCryos(body.rewards)),title=rewards?.some(r=>r.id==='scsCryo')?scsTitle(asText(body.title,100)):asText(body.title,100),now=clock();
    const starts=body.starts===undefined?now:Number(body.starts),expires=body.expires===undefined?0:Number(body.expires);
    if(!rewards||!title||!Number.isSafeInteger(starts)||starts<now-60||!Number.isSafeInteger(expires)||expires<0||(expires&&expires<=starts))return error('Cadeau ou dates invalides');
    let recipient='',audience=body.audience==='all'?'all':'one';
    if(audience==='one'){const user=await link(String(body.targetDiscordId||''));if(!user)return error('Compte destinataire non lié',404);recipient=user.player;}
    const required=requiredMaps(rewards)[0]||'',map=String(body.map||required);if(required&&map!==required)return error('Récompense réservée à '+required);if(map&&!cluster.maps.some(x=>x.id===map))return error('Carte inconnue');if(!cluster.maps.some(m=>(!map||m.id===map)&&mapCompatible(rewards,m.id)))return error('Aucune carte compatible avec cette récompense');
    const id=randomUUID();
    await db.prepare("INSERT INTO cmd_coffre_gifts(id,title,rewards,audience,recipient,map,starts,expires,created,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id,title,JSON.stringify(rewards),audience,recipient,map,starts,expires,now,actor).run();
    return result({ok:true,id,title,rewards:showRewards(rewards),starts,expires,audience});
  }
  async function createTest(discordId,player){
    const id='test-stone-'+createHash('sha256').update(player).digest('hex').slice(0,24),t=clock();
    await db.prepare("INSERT OR IGNORE INTO cmd_coffre_gifts(id,title,rewards,audience,recipient,map,starts,expires,created,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(id,'Test Astraeos - 10 pierres',JSON.stringify([{id:'stone',quantity:10,quality:0}]),'one',player,'ASTRAEOS',t,0,t,discordId).run();
    return id;
  }
  async function seedTarget(actor,user,loc){
    if(!mode()||env.CMD_COFFRE_TEST!=='1'||!EOS.test(pilotTarget)||!user||user.player.toLowerCase()!==pilotTarget)return false;
    if(!loc.complete||loc.matches.length!==1||loc.matches[0].id!=='ASTRAEOS')return false;
    const id=await createTest(actor,user.player);
    if(env.CMD_COFFRE_MOD_TEST==='1'){const testId='test-omega-'+createHash('sha256').update(user.player).digest('hex').slice(0,24),t=clock();await db.prepare("INSERT OR IGNORE INTO cmd_coffre_gifts(id,title,rewards,audience,recipient,map,starts,expires,created,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(testId,'Test Omega - 1 essence Basic',JSON.stringify([rw('omegaBasic')]),'one',user.player,'ASTRAEOS',t,0,t,actor).run();}
    if(env.CMD_COFFRE_SCS_TEST==='1'&&scsMaps.has('ASTRAEOS')){
      const testId='test-scs-'+createHash('sha256').update(user.player).digest('hex').slice(0,24),t=clock();
      await db.prepare("INSERT OR IGNORE INTO cmd_coffre_gifts(id,title,rewards,audience,recipient,map,starts,expires,created,created_by) VALUES(?,?,?,?,?,?,?,?,?,?)").bind(testId,'Test SCS - 1 Cryopod SCS',JSON.stringify([rw('scsCryo')]),'one',user.player,'ASTRAEOS',t,0,t,actor).run();
      console.log('CMD COFFRE SCS pilot ensured on ASTRAEOS');
    }
    console.log('CMD COFFRE targeted pilot gift ensured on ASTRAEOS');
    return Boolean(id);
  }
  async function seedTest(){
    await recoverAdvent(true);
    if(!mode()||env.CMD_COFFRE_TEST!=='1')return;
    if(pilotTarget){
      if(!EOS.test(pilotTarget))return;
      const candidates=(await db.prepare("SELECT discord_id FROM discord_links WHERE lower(player)=?").bind(pilotTarget).all()).results;
      if(candidates.length!==1){console.log('CMD COFFRE targeted pilot: no unique link');return;}
      const actor=candidates[0].discord_id,user=await link(actor);
      if(!user){console.log('CMD COFFRE targeted pilot: no verified link');return;}
      const loc=await cluster.findOnlinePlayer(user.player);
      if(!await seedTarget(actor,user,loc))console.log('CMD COFFRE targeted pilot: waiting for player on ASTRAEOS');
      return;
    }
    const eligible=[];
    for(const id of founders){const user=await link(id);if(!user)continue;const found=await cluster.findOnlinePlayer(user.player);if(found.complete&&found.matches.length===1&&found.matches[0].id==='ASTRAEOS')eligible.push([id,user.player]);}
    if(eligible.length===1){await createTest(...eligible[0]);console.log('CMD COFFRE test gift ready for verified founder on ASTRAEOS');}
    else console.log('CMD COFFRE test gift not seeded: unique founder on ASTRAEOS not verified');
  }
  async function notifyDiscord(status,claim,actor){
    try{
      const url=new URL(env.CMD_COFFRE_DISCORD_WEBHOOK||'');
      if(url.origin!=='https://discord.com'||!/^\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(url.pathname))return;
      const gift=await db.prepare("SELECT title FROM cmd_coffre_gifts WHERE id=?").bind(claim.gift).first();
      const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'CMD EXTINCTION ARK • Coffre',allowed_mentions:{parse:[]},embeds:[{title:status==='delivered'?'Livraison confirmée':status==='verification_required'?'Livraison à vérifier':'Récompense réclamée',description:String(gift?.title||'Récompense').slice(0,200),fields:[{name:'Carte',value:String(claim.map||'En attente'),inline:true},{name:'Compte Discord',value:String(actor),inline:true}],color:status==='delivered'?3066993:3447003,timestamp:new Date().toISOString()}]}),signal:AbortSignal.timeout(5000)});
      if(!response.ok)console.warn('CMD COFFRE Discord notification HTTP '+response.status);
    }catch{console.warn('CMD COFFRE Discord notification unavailable')}
  }
  async function confirm(id,actor,player,admin=false){
    if(!GIFT.test(id))return error('Identifiant invalide');
    const c=await db.prepare("SELECT * FROM cmd_coffre_claims WHERE id=?").bind(id).first();
    if(!c||(!admin&&c.player!==player))return error('Récupération inconnue',404);
    if(c.status==='delivered')return result({ok:true,status:'delivered'});
    const n=await db.prepare("SELECT count(*) total,SUM(state='sent') sent FROM cmd_coffre_mail WHERE claim=?").bind(id).first();
    if(!n.total||n.sent!==n.total||c.status!=='verification_required')return error('Livraison complète non enregistrée',409);
    const t=clock();
    const r=await db.batch([
      db.prepare("UPDATE cmd_coffre_claims SET status='delivered',updated=?,receipt=? WHERE id=? AND status='verification_required'").bind(t,admin?'admin-confirmed':'player-confirmed',id),
      db.prepare("INSERT INTO cmd_coffre_events(claim,actor,action,at) SELECT ?,?,'confirmed',? WHERE changes()=1").bind(id,actor,t)
    ]);if(r[0].meta.changes===1)await notifyDiscord('delivered',c,actor);return result({ok:true,status:r[0].meta.changes===1?'delivered':'already_confirmed'});
  }
  async function handle(request){
    if(request.method!=='POST')return error('Méthode refusée',405);
    const secret=String(env.PORTAL_KEY||''),got=Buffer.from(request.headers.get('authorization')||''),expected=Buffer.from('Bearer '+secret);
    if(secret.length<32||got.length!==expected.length||!timingSafeEqual(got,expected))return error('Non autorisé',401);
    if(!mode())return error('Coffre en maintenance',503);
    let b;try{const raw=await request.text();if(raw.length>4096)throw Error();b=JSON.parse(raw)}catch{return error('Données invalides');}
    const actor=String(b?.discordId||'');if(!DISCORD.test(actor))return error('Compte Discord invalide');
    const admin=founders.has(actor),route=new URL(request.url).pathname.split('/').at(-1);
    if(route==='admin'){
      if(!admin)return error('Permission fondateur requise',403);
      const gifts=(await db.prepare("SELECT id,title,audience,recipient,map,starts,expires,created,rewards FROM cmd_coffre_gifts ORDER BY created DESC LIMIT 100").all()).results.map(g=>({...g,recipient:undefined,rewards:showRewards(JSON.parse(g.rewards))}));
      const claims=(await db.prepare("SELECT c.id,c.gift,c.map,c.status,c.updated,c.receipt,g.title,(SELECT count(*) FROM cmd_coffre_mail m WHERE m.claim=c.id) total,(SELECT count(*) FROM cmd_coffre_mail m WHERE m.claim=c.id AND m.state='sent') sent FROM cmd_coffre_claims c JOIN cmd_coffre_gifts g ON g.id=c.gift ORDER BY c.updated DESC LIMIT 100").all()).results;
      const seasonPending=(await db.prepare("SELECT reward_id,title,count(*) n FROM cmd_coffre_season_imports WHERE gift='' GROUP BY reward_id,title ORDER BY reward_id LIMIT 100").all()).results;
      return result({ok:true,gifts,claims,seasonPending,maps:cluster.maps,catalog:Object.entries(REWARDS).filter(([id])=>ENABLED.has(id)&&id!=='cryopod').map(([id,r])=>({id,name:r.name,category:r.category||'Monnaie',map:r.map||''}))});
    }
    if(route==='create'){if(!admin)return error('Permission fondateur requise',403);return createGift(actor,b);}
    if(route==='program-xp'){if(!admin)return error('Permission fondateur requise',403);return programXp(actor,b);}
    if(route==='season-map'){if(!admin)return error('Permission fondateur requise',403);return seasonMap(actor,b);}
    if(route==='season-import'||route==='map-pass-import'){
      const key=String(env.CMD_COFFRE_SEASON_KEY||''),got=Buffer.from(request.headers.get('x-coffre-season-key')||''),exp=Buffer.from(key);
      if(key.length<32||got.length!==exp.length||!timingSafeEqual(got,exp))return error('Non autorisé',401);
    }
    if(route==='admin-confirm'){if(!admin||b.verified!==true)return error('Vérification manuelle requise',403);return confirm(String(b.claimId||''),actor,null,true);}
    const user=await link(actor);
    if(!user){
      const native=await db.prepare('SELECT 1 AS found FROM discord_links WHERE discord_id=?').bind(actor).first();
      if(route==='list')console.log('CMD COFFRE link check: '+(native?'native link needs verification or has conflict':'no native link for authenticated Discord'));
      return error(native?'Liaison ARK présente mais non confirmée ou conflictuelle. Vérifie ton personnage dans Mes comptes liés.':'Discord connecté. Aucun personnage ARK lié à ce compte. Dans Mes comptes liés, valide le code à six caractères du jeu.',409);
    }
    if(route==='programs'||route==='list')await recoverAdvent();
    if(route==='programs')return result(await programState(user.player));
    if(route==='program-claim')return grantProgram(actor,user,b);
    if(route==='season-import')return seasonImport(actor,user,b);
    if(route==='map-pass-import')return mapPassImport(actor,user,b);
    if(route==='list')console.log('CMD COFFRE link check: verified '+user.source);
    if(route==='list'){
      // Map is obtained live by RCON; never trust the cached game heartbeat as proof.
      const loc=await cluster.findOnlinePlayer(user.player);
      await seedTarget(actor,user,loc);
      return result({ok:true,admin,playerName:user.name,coins:user.coins,map:loc.complete&&loc.matches.length===1?loc.matches[0].id:null,locationStatus:loc.complete?(loc.matches.length===1?'online':loc.matches.length?'ambiguous':'offline'):'unconfirmed',...await list(user.player)});
    }
    if(route==='starter-pilot'){
      if(!mode())return error('Coffre en maintenance',503);
      const loc=await cluster.findOnlinePlayer(user.player);
      if(!loc.complete||loc.matches.length!==1||loc.matches[0].id!=='ASTRAEOS')return error('Connecte ton personnage sur Astraeos pour tester la livraison.',409);
      const giftId=await createTest(actor,user.player);
      return result({ok:true,giftId,map:'ASTRAEOS',testOnly:true,message:'Test de livraison : 10 pierres. Aucun starter consommé.'});
    }
    if(route==='test'){
      if(!admin)return error('Permission fondateur requise',403);
      return result({ok:true,giftId:await createTest(actor,user.player)});
    }
    if(route==='redeem'){
      if(!GIFT.test(String(b.giftId||'')))return error('Cadeau invalide');
      const out=await redeemGift({playerId:user.player,giftId:b.giftId,store,cluster,delivery});
      if(['awaiting_game_claim','verification_required','delivered'].includes(out.status)){try{const claim=await db.prepare("SELECT gift,map FROM cmd_coffre_claims WHERE gift=? AND player=?").bind(b.giftId,user.player).first();if(claim)await notifyDiscord(out.status,claim,actor);}catch{console.warn('CMD COFFRE notification lookup failed')}}
      return result({ok:true,...out});
    }
    if(route==='confirm'){if(b.received!==true)return error('Confirme la réception effective');return confirm(String(b.claimId||''),actor,user.player);}
    return error('Route inconnue',404);
  }
  // Existing game request /claim. Ordinary Shop & Auctions mail falls through.
  // For gift mail, never use upstream same-map retry, which could give a duplicate.
  async function gameClaim(body){
    if(!Buffer.isBuffer(body))return null;
    const f=body.toString('utf8').split('|');
    const id=Number(f[0]);if(!Number.isSafeInteger(id)||id<1)return null;
    const mail=await db.prepare("SELECT m.state,m.claim,c.player,c.map,c.status FROM cmd_coffre_mail m JOIN cmd_coffre_claims c ON c.id=m.claim WHERE m.mail_id=?").bind(Number(id)).first();
    if(!mail)return null;
    if(!mode())return wire('ERR','COFFRE_PAUSED','Coffre en maintenance');
    if(f.length<3||f.length>4||!EOS.test(f[1])||f[1]!==mail.player)return wire('ERR','CLAIMED','Cadeau indisponible');
    if(mail.state!=='pending'||!['awaiting_game_claim','verification_required'].includes(mail.status))return wire('ERR','CLAIMED','Ne pas retenter: verification requise');
    if(cluster.mapFromServer(f[2])!==mail.map)return wire('ERR','MAP','Cadeau reserve sur '+mail.map);
    const loc=await cluster.findOnlinePlayer(mail.player);
    if(!loc.complete||loc.matches.length!==1||loc.matches[0].id!==mail.map)return wire('ERR','MAP','Carte non confirmee; reessaie sans changer de carte');
    const data=await db.prepare("SELECT type,amount,item_name,item_blob FROM mailbox WHERE id=? AND player=? AND claimed=0").bind(Number(id),mail.player).first();
    if(!data)return wire('ERR','CLAIMED','Verification requise');
    const t=clock();
    const changes=await db.batch([
      db.prepare("UPDATE mailbox SET claimed=1,claimed_at=?,claimed_on=? WHERE id=? AND player=? AND claimed=0").bind(t,asText(f[2],500),Number(id),mail.player),
      db.prepare("UPDATE cmd_coffre_mail SET state='sent',sent_at=? WHERE mail_id=? AND state='pending' AND changes()=1").bind(t,Number(id)),
      db.prepare("UPDATE cmd_coffre_claims SET status='verification_required',updated=? WHERE id=? AND changes()=1").bind(t,mail.claim),
      db.prepare("INSERT INTO cmd_coffre_events(claim,actor,action,at) SELECT ?,'game','claim_response',? WHERE changes()=1").bind(mail.claim,t)
    ]);
    if(changes[0].meta.changes!==1||changes[1].meta.changes!==1)return wire('ERR','CLAIMED','Verification requise');
    console.log('CMD COFFRE game claim response on '+mail.map+'; actual inventory confirmation required');
    return wire('OK',data.type,data.amount,asText(data.item_name,500),data.item_blob);
  }
  return {handle,gameClaim,seedTest};
}
