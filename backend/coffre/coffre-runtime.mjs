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
// Native blueprint candidates. Pilot allows only stone until real inventory validation.
export const REWARDS=Object.freeze({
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
  bed:{name:'Lit simple',cls:asset('CoreBlueprints/Items/Structures/Misc','PrimalItemStructure_Bed_Simple'),category:'Structures'}
});
const showRewards=rs=>rs.map(x=>({id:x.id,name:REWARDS[x.id]?.name||'Récompense incompatible',quantity:x.quantity,quality:x.quality||0}));
function validRewards(rewards){
  if(!Array.isArray(rewards)||!rewards.length||rewards.length>12)return null;
  const seen=new Set(),out=[];
  for(const x of rewards){
    if(!x||!Object.hasOwn(REWARDS,x.id)||!['stone'].includes(x.id)||seen.has(x.id)||!Number.isInteger(x.quantity)||x.quantity<1||x.quantity>10000||!Number.isInteger(x.quality??0)||(x.quality??0)<0||(x.quality??0)>5)return null;
    if((x.quality??0)>0&&!['pick','hatchet','crossbow'].includes(x.id))return null;
    seen.add(x.id);out.push({id:x.id,quantity:x.quantity,quality:x.quality??0});
  }return out;
}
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
  const dst=join(folder,'pre-coffre-v1.sqlite');if(existsSync(dst))return;
  const tmp=dst+'.tmp';if(existsSync(tmp))unlinkSync(tmp);
  const source=new DatabaseSync(join(dir,'shop.sqlite'),{readOnly:true});
  try{await backup(source,tmp);chmodSync(tmp,0o600);const check=new DatabaseSync(tmp,{readOnly:true});try{if(check.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('backup integrity');}finally{check.close()}renameSync(tmp,dst);}
  finally{source.close()}
  console.log('CMD COFFRE backup SQLite verified');
}
export async function createCoffre({db,dir,env=process.env,cluster=clusterAdapter(env),clock=NOW}){
  await safetyBackup(dir);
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
    db.prepare(`CREATE TABLE IF NOT EXISTS cmd_coffre_events(id INTEGER PRIMARY KEY AUTOINCREMENT,claim TEXT NOT NULL,actor TEXT NOT NULL,action TEXT NOT NULL,at INTEGER NOT NULL,note TEXT NOT NULL DEFAULT '')`)
  ]);
  // Process crash after reservation is never silently retried.
  await db.prepare("UPDATE cmd_coffre_claims SET status='verification_required',updated=? WHERE status='reserved'").bind(clock()).run();
  const link=async discordId=>{
    if(!DISCORD.test(discordId))return null;
    const r=await db.prepare(`SELECT d.player,COALESCE(a.name,d.name) AS name,a.coins, CASE WHEN v.discord_id IS NOT NULL THEN 'portal_code' ELSE 'shop_code' END AS source FROM discord_links d LEFT JOIN cmd_portal_verified_links v ON v.discord_id=d.discord_id AND v.player=d.player LEFT JOIN accounts a ON a.player=d.player WHERE d.discord_id=? AND (v.discord_id IS NOT NULL OR (length(trim(d.dname))>0 AND a.player IS NOT NULL)) AND NOT EXISTS(SELECT 1 FROM discord_links x WHERE lower(x.player)=lower(d.player) AND x.discord_id<>d.discord_id) AND NOT EXISTS(SELECT 1 FROM cmd_portal_verified_links x WHERE (x.discord_id=d.discord_id AND x.player<>d.player) OR (lower(x.player)=lower(d.player) AND x.discord_id<>d.discord_id))`).bind(discordId).first();
    return r&&EOS.test(r.player)?r:null;
  };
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
    async isCompatible(gift,map){return (!gift.map||gift.map===map.id)&&!!validRewards(gift.rewards)&&cluster.maps.some(m=>m.id===map.id);},
    async send({gift,playerId,map,idempotencyKey:id}){
      const t=clock(),st=[];
      const reservation=await db.prepare("SELECT id FROM cmd_coffre_claims WHERE id=? AND player=? AND map=? AND status='reserved'").bind(id,playerId,map.id).first();
      if(!reservation)throw Error('Reservation no longer valid');
      // No direct RCON GiveItemToPlayer: it needs an implant ID. Use the actual
      // Shop & Auctions mailbox schema; each native claim is map-bound below.
      for(const [i,x] of gift.rewards.entries()){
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
    return {available,history};
  }
  async function createGift(actor,body){
    const rewards=validRewards(body.rewards),title=asText(body.title,100),now=clock();
    const starts=body.starts===undefined?now:Number(body.starts),expires=body.expires===undefined?0:Number(body.expires);
    if(!rewards||!title||!Number.isSafeInteger(starts)||starts<now-60||!Number.isSafeInteger(expires)||expires<0||(expires&&expires<=starts))return error('Cadeau ou dates invalides');
    let recipient='',audience=body.audience==='all'?'all':'one';
    if(audience==='one'){const user=await link(String(body.targetDiscordId||''));if(!user)return error('Compte destinataire non lié',404);recipient=user.player;}
    const map=String(body.map||'');if(map&&!cluster.maps.some(x=>x.id===map))return error('Carte inconnue');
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
    console.log('CMD COFFRE targeted pilot gift ensured on ASTRAEOS');
    return Boolean(id);
  }
  async function seedTest(){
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
    ]);return result({ok:true,status:r[0].meta.changes===1?'delivered':'already_confirmed'});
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
      return result({ok:true,gifts,claims,maps:cluster.maps,catalog:Object.entries(REWARDS).filter(([id])=>id==='stone').map(([id,r])=>({id,name:r.name,category:r.category||'Monnaie'}))});
    }
    if(route==='create'){if(!admin)return error('Permission fondateur requise',403);return createGift(actor,b);}
    if(route==='admin-confirm'){if(!admin||b.verified!==true)return error('Vérification manuelle requise',403);return confirm(String(b.claimId||''),actor,null,true);}
    const user=await link(actor);
    if(!user){
      const native=await db.prepare('SELECT 1 AS found FROM discord_links WHERE discord_id=?').bind(actor).first();
      if(route==='list')console.log('CMD COFFRE link check: '+(native?'native link needs verification or has conflict':'no native link for authenticated Discord'));
      return error(native?'Liaison ARK présente mais non confirmée ou conflictuelle. Vérifie ton personnage dans Mes comptes liés.':'Discord connecté. Aucun personnage ARK lié à ce compte. Dans Mes comptes liés, valide le code à six caractères du jeu.',409);
    }
    if(route==='list')console.log('CMD COFFRE link check: verified '+user.source);
    if(route==='list'){
      // Map is obtained live by RCON; never trust the cached game heartbeat as proof.
      const loc=await cluster.findOnlinePlayer(user.player);
      await seedTarget(actor,user,loc);
      return result({ok:true,admin,playerName:user.name,coins:user.coins,map:loc.complete&&loc.matches.length===1?loc.matches[0].id:null,locationStatus:loc.complete?(loc.matches.length===1?'online':loc.matches.length?'ambiguous':'offline'):'unconfirmed',...await list(user.player)});
    }
    if(route==='test'){
      if(!admin)return error('Permission fondateur requise',403);
      return result({ok:true,giftId:await createTest(actor,user.player)});
    }
    if(route==='redeem'){
      if(!GIFT.test(String(b.giftId||'')))return error('Cadeau invalide');
      const out=await redeemGift({playerId:user.player,giftId:b.giftId,store,cluster,delivery});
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
