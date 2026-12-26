import {DatabaseSync} from 'node:sqlite';
import {timingSafeEqual,randomUUID} from 'node:crypto';
import {join} from 'node:path';

const DISCORD=/^[0-9]{15,22}$/;
const MAPS=['ASTRAEOS','RAGNAROK','DRAGONTOPIA'];
const clean=(s,max=150)=>String(s??'').replace(/[\x00-\x1f\x7f]/g,' ').trim().slice(0,max);
const stamp=()=>Math.floor(Date.now()/1000);
const validId=s=>typeof s==='string'&&DISCORD.test(s);
const response=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'no-store'}});
const error=(message,status=400)=>response({ok:false,error:message},status);
const ok=(data={})=>response({ok:true,...data});
const money=n=>Number.isFinite(n)?Number(n.toFixed(2)):null;
const mapName=s=>{const n=String(s??'').toUpperCase().replace(/[^A-Z0-9]/g,'');return n.includes('ASTRAEOS')?'ASTRAEOS':n.includes('DRAGONTOPIA')?'DRAGONTOPIA':/RAGNAROK|RAGNAROCK|NAGNAROK|PRIMALCHAOS/.test(n)?'RAGNAROK':clean(s,80)};
function founders(env){let s=String(env.CMD_FOUNDER_DISCORD_IDS||'');try{let v=JSON.parse(s);if(Array.isArray(v))return new Set(v.filter(validId))}catch{}return new Set(s.split(/[\s,;]+/).filter(validId))}
function auth(req,env){const k=String(env.PORTAL_KEY||'');const a=Buffer.from(req.headers.get('authorization')||''),b=Buffer.from('Bearer '+k);return k.length>=32&&a.length===b.length&&timingSafeEqual(a,b)}
function hasTable(db,name){return !!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name)}
function transaction(db,fn){db.exec('BEGIN IMMEDIATE');try{const result=fn();db.exec('COMMIT');return result}catch(e){db.exec('ROLLBACK');throw e}}
const list=(db,sql,...params)=>db.prepare(sql).all(...params);
const one=(db,sql,...params)=>db.prepare(sql).get(...params);
const run=(db,sql,...params)=>db.prepare(sql).run(...params);
function nativeLink(db,actor){
 return one(db,"SELECT d.player,d.name,a.name AS account_name,a.coins,o.server,o.seen FROM discord_links d LEFT JOIN accounts a ON a.player=d.player LEFT JOIN online o ON o.player=d.player WHERE d.discord_id=? AND NOT EXISTS(SELECT 1 FROM discord_links x WHERE lower(x.player)=lower(d.player) AND x.discord_id<>d.discord_id)",actor);
}
const noLink=()=>error('Aucun compte Shop & Auctions lié et non conflictuel. Dans le jeu, ouvre Boutique → Envoyer des Coins → Lier Discord.',409);
const linkAttempts=new Map();
function limitLink(actor){const now=Date.now();for(const [id,v] of linkAttempts)if(v.until<=now)linkAttempts.delete(id);const a=linkAttempts.get(actor)||{until:now+600000,n:0};a.n++;linkAttempts.set(actor,a);return a.n<=5}
const shopLines=(db,kind)=>list(db,"SELECT id,seller_name,server,item_name,qty,price,price_item,cur_bid,ends_at,per_unit,buy_now FROM listings WHERE status='open' AND kind=? AND (kind='shop' OR ends_at>?) ORDER BY "+(kind==='shop'?'id DESC':'ends_at ASC')+" LIMIT 50",kind,stamp()).map(r=>({id:r.id,item:clean(r.item_name),quantity:r.qty,price:money(r.price),currency:r.price_item?clean(r.price_item.split(';')[1]||'Objets'):'Coins',map:mapName(r.server),seller:clean(r.seller_name),perUnit:!!r.per_unit,currentBid:kind==='auction'?money(r.cur_bid):null,endsAt:kind==='auction'?r.ends_at:null,buyNow:kind==='auction'?money(r.buy_now):null}));
function createMarket(db,env){
 return async(b,actor)=>{
  const op=b.op;
  if(!hasTable(db,'accounts'))return error('Le marché natif n’est pas encore initialisé.',503);
  if(op==='summary'){const l=nativeLink(db,actor);return ok({kind:op,player:l?clean(l.account_name||l.name):null,coins:l?money(l.coins):null,offers:one(db,"SELECT count(*) n FROM listings WHERE status='open' AND kind='shop'").n,auctions:one(db,"SELECT count(*) n FROM listings WHERE status='open' AND kind='auction' AND ends_at>?",stamp()).n,mail:l?one(db,'SELECT count(*) n FROM mailbox WHERE player=? AND claimed=0',l.player).n:null});}
  if(op==='offers'||op==='auctions')return ok({kind:op,items:shopLines(db,op==='offers'?'shop':'auction')});
  if(op==='shop')return ok({kind:op,items:list(db,"SELECT id,name,category,price,server,cooldown_min FROM adminshop WHERE active=1 AND server IN (SELECT server FROM adminshop_sync WHERE synced>?) ORDER BY server,category,name LIMIT 100",stamp()-7*86400).map(r=>({id:r.id,item:clean(r.name),category:clean(r.category),price:money(r.price),currency:'Coins',map:mapName(r.server),cooldown:r.cooldown_min}))});
  if(op==='wheel'){
   const r=one(db,'SELECT on_,price,pause,prizes FROM wheel WHERE id=1');if(!r)return error('Configuration de la roue non disponible.',503);
   const p=String(r.prizes||'').split('\n').filter(Boolean).map(s=>{const a=s.split('~~');return {item:clean(a[3]),weight:Math.max(0,Number(a[2])||0)}}).filter(x=>x.item&&x.weight>0);
   const total=p.reduce((n,x)=>n+x.weight,0);
   return ok({kind:op,enabled:!!r.on_,price:money(r.price),cooldown:r.pause,items:p.map(x=>({item:x.item,chance:money(x.weight/total*100)}))});
  }
  if(op==='lottery'){
   const r=one(db,'SELECT on_,status,round,ends_at,pot,price,last_name,last_pot FROM lotto WHERE id=1');if(!r)return error('Configuration de la loterie non disponible.',503);
   const l=nativeLink(db,actor);let tickets=null;if(l&&r.status==='open')tickets=one(db,'SELECT n FROM lotto_tickets WHERE round=? AND player=?',r.round,l.player)?.n??0;
   return ok({kind:op,enabled:!!r.on_,status:r.status,round:r.round,endsAt:r.ends_at,jackpot:money(r.pot),price:money(r.price),tickets,lastWinner:clean(r.last_name),lastPrize:money(r.last_pot)});
  }
  if(op==='link'){
   if(!limitLink(actor))return error('Trop de tentatives. Réessaie dans dix minutes.',429);
   const code=String(b.code||'').trim().toUpperCase();
   if(!/^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6}$/.test(code))return error('Code Shop & Auctions à six caractères invalide.');
   return transaction(db,()=>{
    const c=one(db,'SELECT player,name FROM link_codes WHERE code=? AND expires>?',code,stamp());
    if(!c)return error('Code inconnu ou expiré.',409);
    const old=one(db,'SELECT player FROM discord_links WHERE discord_id=?',actor);
    if(old&&old.player!==c.player)return error('Une liaison existe déjà. Aucun compte n’a été remplacé.',409);
    if(one(db,'SELECT 1 FROM discord_links WHERE lower(player)=lower(?) AND discord_id<>?',c.player,actor))return error('Ce personnage est déjà lié à un autre compte.',409);
    if(hasTable(db,'cmd_portal_verified_links')&&one(db,'SELECT 1 FROM cmd_portal_verified_links WHERE (discord_id=? AND player<>?) OR (lower(player)=lower(?) AND discord_id<>?)',actor,c.player,c.player,actor))return error('Liaison CMD existante protégée.',409);
    run(db,'INSERT INTO discord_links(discord_id,player,name,dname,created) VALUES(?,?,?,?,?) ON CONFLICT(discord_id) DO NOTHING',actor,c.player,c.name,clean(b.discordName)||'Discord',stamp());
    run(db,'DELETE FROM link_codes WHERE code=?',code);
    return ok({kind:'link',message:'Compte officiel Shop & Auctions associé : '+clean(c.name)+'.'});
   });
  }
  if(op==='unlink')return error('La liaison native peut aussi être utilisée par le Coffre. Pour ne pas dissocier tes récompenses, aucun compte n’est supprimé ici. Contacte le staff.',409);
  if(['buy','bid','shopBuy','spin','lotteryBuy'].includes(op))return error('Aucun Coin débité : le mod utilise une boîte aux lettres commune sans garantie de destination par carte. Effectue cette opération dans le jeu sur la carte voulue.',409);
  const l=nativeLink(db,actor);if(!l)return noLink();
  if(op==='balance'||op==='account')return ok({kind:'balance',player:clean(l.account_name||l.name),coins:money(l.coins),lastMap:mapName(l.server),online:!!l.server&&l.seen>stamp()-150,mapVerified:false});
  if(op==='history')return ok({kind:op,items:list(db,'SELECT created,kind,buyer,seller,buyer_name,seller_name,item_name,qty,price,currency FROM trades WHERE buyer=? OR seller=? ORDER BY id DESC LIMIT 50',l.player,l.player).map(r=>({date:r.created,type:r.kind,role:r.buyer===l.player?'Achat':'Vente',item:clean(r.item_name),quantity:r.qty,price:money(r.price),currency:clean(r.currency),other:clean(r.buyer===l.player?r.seller_name:r.buyer_name)}))});
  if(op==='mail')return ok({kind:op,items:list(db,'SELECT id,type,amount,item_name,note,created FROM mailbox WHERE player=? AND claimed=0 ORDER BY id DESC LIMIT 50',l.player).map(r=>({id:r.id,type:r.type,item:clean(r.item_name),quantity:r.amount,note:clean(r.note,250),date:r.created}))});
  return error('Action inconnue.',404);
 }
}
function createTribes(dir,env){
 let db;
 function open(){if(db)return db;db=new DatabaseSync(join(dir,'cmd-market-tribes.sqlite'));db.exec("PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000; CREATE TABLE IF NOT EXISTS tribes(id TEXT PRIMARY KEY,map TEXT NOT NULL,name TEXT NOT NULL,name_key TEXT NOT NULL,leader TEXT NOT NULL,description TEXT NOT NULL DEFAULT '',recruiting INTEGER NOT NULL DEFAULT 0,base_lat REAL,base_lon REAL,out_lat REAL,out_lon REAL,image TEXT NOT NULL DEFAULT '',updated INTEGER NOT NULL,UNIQUE(map,name_key)); CREATE TABLE IF NOT EXISTS tribe_members(tribe_id TEXT NOT NULL REFERENCES tribes(id) ON DELETE CASCADE,discord_id TEXT NOT NULL,player_name TEXT NOT NULL DEFAULT '',PRIMARY KEY(tribe_id,discord_id)); CREATE TABLE IF NOT EXISTS tribe_locations(tribe_id TEXT NOT NULL REFERENCES tribes(id) ON DELETE CASCADE,map TEXT NOT NULL,base_lat REAL,base_lon REAL,out_lat REAL,out_lon REAL,PRIMARY KEY(tribe_id,map)); INSERT OR IGNORE INTO tribe_locations(tribe_id,map,base_lat,base_lon,out_lat,out_lon) SELECT id,map,base_lat,base_lon,out_lat,out_lon FROM tribes;");return db;}
 const permission=(d,r,actor,admin)=>admin||r.leader===actor||!!one(d,'SELECT 1 FROM tribe_members WHERE tribe_id=? AND discord_id=?',r.id,actor);
 function full(d,r,actor,admin){const stored=list(d,'SELECT map,base_lat AS baseLat,base_lon AS baseLon,out_lat AS outLat,out_lon AS outLon FROM tribe_locations WHERE tribe_id=?',r.id);const locations=MAPS.map(map=>stored.find(x=>x.map===map)||{map,baseLat:null,baseLon:null,outLat:null,outLon:null});return {locations,id:r.id,map:r.map,name:r.name,leader:r.leader,description:r.description,recruiting:!!r.recruiting,baseLat:r.base_lat,baseLon:r.base_lon,outLat:r.out_lat,outLon:r.out_lon,image:r.image||null,updated:r.updated,canEdit:admin||r.leader===actor,members:list(d,'SELECT discord_id AS discordId,player_name AS playerName FROM tribe_members WHERE tribe_id=? ORDER BY discord_id',r.id)}}
 const coord=(x)=>x===null||x===''||x===undefined?null:typeof x==='number'&&Number.isFinite(x)&&x>=0&&x<=100?x:NaN;
 const imageValid=s=>{if(typeof s!=='string'||s.length>1400000)return false;if(!s)return true;const m=s.match(/^data:image\/(png|jpeg|webp);base64,([A-Za-z0-9+/=]+)$/);if(!m)return false;const b=Buffer.from(m[2],'base64');if(b.length>1000000||b.toString('base64')!==m[2])return false;return m[1]==='png'?b.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])):m[1]==='jpeg'?b[0]===255&&b[1]===216&&b[2]===255:b.subarray(0,4).toString()==='RIFF'&&b.subarray(8,12).toString()==='WEBP'};
 const memberMap=(d,id,map,except='')=>one(d,'SELECT 1 FROM tribe_members m JOIN tribes t ON t.id=m.tribe_id WHERE m.discord_id=? AND t.map=? AND t.id<>?',id,map,except);
 const locationInput=(b,map,legacy,d,id)=>{
  const present=b.locations===undefined?[]:b.locations;
  if(!Array.isArray(present)||present.length>3)return null;
  const seen=new Set(),out=[];
  for(const x of present){if(!x||!MAPS.includes(x.map)||seen.has(x.map))return null;seen.add(x.map);const prior=id?one(d,'SELECT base_lat AS baseLat,base_lon AS baseLon,out_lat AS outLat,out_lon AS outLon FROM tribe_locations WHERE tribe_id=? AND map=?',id,x.map):null;const c=['baseLat','baseLon','outLat','outLon'].map(k=>coord(x[k]===undefined?prior?.[k]:x[k]));if(c.some(Number.isNaN)||(c[0]===null)!==(c[1]===null)||(c[2]===null)!==(c[3]===null))return null;out.push({map:x.map,c})}
  if(!seen.has(map)&&legacy)out.push({map,c:legacy});
  return out;
 };
 const saveLocations=(d,id,locations)=>{for(const x of locations)run(d,'INSERT INTO tribe_locations(tribe_id,map,base_lat,base_lon,out_lat,out_lon) VALUES(?,?,?,?,?,?) ON CONFLICT(tribe_id,map) DO UPDATE SET base_lat=excluded.base_lat,base_lon=excluded.base_lon,out_lat=excluded.out_lat,out_lon=excluded.out_lon',id,x.map,...x.c)};
 const membersInput=b=>{
  if(b.members===undefined)return [];
  if(!Array.isArray(b.members)||b.members.length>30)return null;
  const seen=new Set(),out=[];
  for(const m of b.members){if(!m||!validId(m.discordId)||seen.has(m.discordId)||typeof m.playerName!=='string'||m.playerName.length>100)return null;seen.add(m.discordId);out.push({discordId:m.discordId,playerName:clean(m.playerName,100)})}
  return out;
 };
 const saveMembers=(d,id,members)=>{for(const m of members)run(d,'INSERT INTO tribe_members(tribe_id,discord_id,player_name) VALUES(?,?,?) ON CONFLICT(tribe_id,discord_id) DO UPDATE SET player_name=CASE WHEN excluded.player_name<>\'\' THEN excluded.player_name ELSE tribe_members.player_name END',id,m.discordId,m.playerName)};
 return async(b,actor)=>{
  const d=open(),admin=founders(env).has(actor)||b.verifiedAdmin===true,op=b.op;
  // Internal reconciliation is available only to the authenticated bot/server bridge,
  // never from the player-facing portal (which forces verifiedAdmin=false).
  if(op==='discord-sync-index'||op==='discord-sync-get'){
   if(b.verifiedAdmin!==true)return error('Accès de synchronisation refusé.',403);
   if(op==='discord-sync-index'){
    const cursor=String(b.cursor||'');if(cursor&&!/^[0-9a-f-]{36}$/.test(cursor))return error('Curseur invalide.');
    const found=list(d,'SELECT id,updated FROM tribes WHERE id>? ORDER BY id LIMIT 51',cursor);
    const items=found.slice(0,50);return ok({kind:'tribeSyncIndex',items,next:found.length>50?items.at(-1).id:null});
   }
   const id=String(b.id||'');if(!/^[0-9a-f-]{36}$/.test(id))return error('Identifiant de fiche requis.');
   const r=one(d,'SELECT * FROM tribes WHERE id=?',id);
   return r?ok({kind:'tribe',item:full(d,r,actor,true)}):error('Fiche introuvable.',404);
  }
  if(op==='recruiting')return ok({kind:'tribeRecruiting',items:list(d,'SELECT id,map,name,description FROM tribes WHERE recruiting=1 ORDER BY map,name LIMIT 100').map(r=>({id:r.id,map:r.map,name:r.name,description:r.description}))});
  if(op==='mine')return ok({kind:'tribeMine',items:list(d,'SELECT t.* FROM tribes t JOIN tribe_members m ON m.tribe_id=t.id WHERE m.discord_id=? ORDER BY t.map,t.name',actor).map(r=>full(d,r,actor,admin))});
  if(op==='create'){
   const map=String(b.map||'').toUpperCase(),name=clean(b.name,60);
   if(!MAPS.includes(map)||!name)return error('Carte et nom de tribu requis.');
   return transaction(d,()=>{
    if(memberMap(d,actor,map))return error('Tu appartiens déjà à une tribu sur cette carte.',409);
    if(one(d,'SELECT 1 FROM tribes WHERE name_key=?',name.toLocaleLowerCase('fr')))return error('Cette tribu existe déjà. Complète sa fiche pour les autres cartes.',409);
    const c=['baseLat','baseLon','outLat','outLon'].map(k=>coord(b[k]));
    if(c.some(Number.isNaN)||(c[0]===null)!==(c[1]===null)||(c[2]===null)!==(c[3]===null))return error('Coordonnées par paires entre 0 et 100.');
    const locations=locationInput(b,map,c);if(!locations)return error('Coordonnées des cartes invalides.');const primary=locations.find(x=>x.map===map)?.c||c;
    const image=b.image===undefined?'':b.image;if(!imageValid(image))return error('Image PNG, JPEG ou WebP de 1 Mo maximum.');
    const members=membersInput(b);if(!members)return error('Membres Discord invalides (30 maximum).');
    if(members.some(m=>memberMap(d,m.discordId,map)))return error('Un membre appartient déjà à une tribu sur cette carte.',409);
    const id=randomUUID();run(d,'INSERT INTO tribes(id,map,name,name_key,leader,description,recruiting,base_lat,base_lon,out_lat,out_lon,image,updated) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?)',id,map,name,name.toLocaleLowerCase('fr'),actor,clean(b.description,1000),b.recruiting===true?1:0,...primary,image,stamp());saveLocations(d,id,locations);
    run(d,'INSERT INTO tribe_members(tribe_id,discord_id,player_name) VALUES(?,?,?)',id,actor,clean(b.playerName,100));saveMembers(d,id,members);
    return ok({kind:'tribe',item:full(d,one(d,'SELECT * FROM tribes WHERE id=?',id),actor,admin)});
   });
  }
  const id=String(b.id||'');if(!/^[0-9a-f-]{36}$/.test(id))return error('Identifiant de fiche requis.');
  const r=one(d,'SELECT * FROM tribes WHERE id=?',id);if(!r||!permission(d,r,actor,admin))return error('Fiche introuvable ou accès refusé.',404);
  if(op==='get')return ok({kind:'tribe',item:full(d,r,actor,admin)});
  if(!admin&&r.leader!==actor)return error('Seul le chef ou un administrateur autorisé peut modifier cette fiche.',403);
  return transaction(d,()=>{
   if(op==='edit'){
    const name=b.name===undefined?r.name:clean(b.name,60),description=b.description===undefined?r.description:clean(b.description,1000),recruiting=b.recruiting===undefined?r.recruiting:b.recruiting===true?1:0;
    const c=['baseLat','baseLon','outLat','outLon'].map((k,i)=>b[k]===undefined?[r.base_lat,r.base_lon,r.out_lat,r.out_lon][i]:coord(b[k]));
    if(!name||c.some(Number.isNaN)||(c[0]===null)!==(c[1]===null)||(c[2]===null)!==(c[3]===null))return error('Nom requis et coordonnées par paires entre 0 et 100.');
    if(name.toLocaleLowerCase('fr')!==r.name_key&&one(d,'SELECT 1 FROM tribes WHERE name_key=? AND id<>?',name.toLocaleLowerCase('fr'),id))return error('Nom déjà utilisé sur cette carte.',409);
    const locations=locationInput(b,r.map,c,d,id);if(!locations)return error('Coordonnées des cartes invalides.');const primary=locations.find(x=>x.map===r.map)?.c||c;
    const image=b.image===undefined?r.image:b.image;if(!imageValid(image))return error('Image PNG, JPEG ou WebP de 1 Mo maximum.');
    const members=membersInput(b);if(!members)return error('Membres Discord invalides (30 maximum).');
    if(members.some(m=>memberMap(d,m.discordId,r.map,id)))return error('Un membre appartient déjà à une autre tribu sur cette carte.',409);
    saveMembers(d,id,members);saveLocations(d,id,locations);
    run(d,'UPDATE tribes SET name=?,name_key=?,description=?,recruiting=?,base_lat=?,base_lon=?,out_lat=?,out_lon=?,image=?,updated=MAX(updated+1,?) WHERE id=?',name,name.toLocaleLowerCase('fr'),description,recruiting,...primary,image,stamp(),id);
   }else if(op==='add'){
    if(!validId(b.member))return error('Identifiant Discord du membre invalide.');
    if(memberMap(d,b.member,r.map,id))return error('Ce membre appartient déjà à une tribu sur la carte.',409);
    run(d,'INSERT INTO tribe_members(tribe_id,discord_id,player_name) VALUES(?,?,?) ON CONFLICT(tribe_id,discord_id) DO UPDATE SET player_name=excluded.player_name',id,b.member,clean(b.playerName,100));
   }else if(op==='remove'){
    if(!validId(b.member)||b.member===r.leader)return error('Impossible de retirer le chef.');
    run(d,'DELETE FROM tribe_members WHERE tribe_id=? AND discord_id=?',id,b.member);
   }else if(op==='leader'){
    if(!validId(b.member)||!one(d,'SELECT 1 FROM tribe_members WHERE tribe_id=? AND discord_id=?',id,b.member))return error('Le nouveau chef doit être membre.');
    run(d,'UPDATE tribes SET leader=?,updated=MAX(updated+1,?) WHERE id=?',b.member,stamp(),id);
   }else if(op==='delete'){
    if(b.confirm!==true)return error('Confirmation de suppression requise.');
    run(d,'DELETE FROM tribes WHERE id=?',id);return ok({kind:'deleted',message:'Fiche supprimée.'});
   }else return error('Action inconnue.',404);
   if(op==='add'||op==='remove')run(d,'UPDATE tribes SET updated=MAX(updated+1,?) WHERE id=?',stamp(),id);
   return ok({kind:'tribe',item:full(d,one(d,'SELECT * FROM tribes WHERE id=?',id),actor,admin)});
  });
 };
}
export function createCmdMarket({db,dir,env=process.env}){
 const market=createMarket(db,env),tribes=createTribes(dir,env);
 return async req=>{
  if(req.method!=='POST')return error('Méthode refusée.',405);
  if(!auth(req,env))return error('Non autorisé.',401);
  let b;try{const raw=await req.text();if(raw.length>1500000)throw Error();b=JSON.parse(raw);if(!b||Array.isArray(b)||typeof b!=='object'||!validId(b.discordId))throw Error()}catch{return error('Données invalides.')}
  try{return await (new URL(req.url).pathname==='/api/cmd-tribe'?tribes:market)(b,b.discordId)}catch(e){console.error('CMD market operation failed',e?.code||e?.name);return error('Service indisponible. Aucune opération confirmée.',503)}
 };
}
