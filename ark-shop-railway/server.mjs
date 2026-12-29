import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import { timingSafeEqual } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import worker from './worker.mjs';
import {createClusterStatus} from './cluster-status.mjs';
import {createCmdMarket} from './cmd-market.mjs';
import {migrateCoffre} from './coffre-migrate.mjs';
import {createCoffre} from './coffre-runtime.mjs';

const dataDir=process.env.DATA_DIR||'/data';
fs.mkdirSync(dataDir,{recursive:true});
const db=new DatabaseSync(path.join(dataDir,'shop-auctions.sqlite'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
 // Inspect only aggregate counts, without changing either database or revealing player identities.
 for(const filename of ['shop-auctions.sqlite','shop.sqlite']){
   const file=path.join(dataDir,filename);
   if(!fs.existsSync(file)){console.log('[COINS_STORAGE]',JSON.stringify({file:filename,exists:false}));continue;}
   let reader;
   try{
     reader=new DatabaseSync(file,{readOnly:true});
     const has=name=>!!reader.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name);
     const stats=has('accounts')?reader.prepare("SELECT COUNT(*) AS accounts,COALESCE(SUM(CASE WHEN coins>0 THEN 1 ELSE 0 END),0) AS positive FROM accounts").get():{accounts:0,positive:0};
     const bookings=has('ledger')?reader.prepare("SELECT COUNT(*) AS n FROM ledger").get().n:null;
     console.log('[COINS_STORAGE]',JSON.stringify({file:filename,active:filename==='shop-auctions.sqlite',exists:true,...stats,bookings}));
     const tables=reader.prepare("SELECT name FROM sqlite_master WHERE type='table' AND (name LIKE 'cmd_coffre_%' OR name IN ('mailbox','discord_links','cmd_portal_verified_links','accounts')) ORDER BY name").all().map(({name})=>({name,rows:reader.prepare('SELECT COUNT(*) AS n FROM "'+name.replaceAll('"','""')+'"').get().n,columns:reader.prepare('PRAGMA table_info("'+name.replaceAll('"','""')+'")').all().map(c=>c.name)}));
     console.log('[COFFRE_STORAGE]',JSON.stringify({file:filename,tables}));
   }catch(e){console.log('[COINS_STORAGE]',JSON.stringify({file:filename,exists:true,readable:false}));}
   finally{reader?.close();}
 }

class D1Statement {
  constructor(sql, params=[]) {this.sql=sql;this.params=params;}
  bind(...params){return new D1Statement(this.sql,params);}
  stmt(){return db.prepare(this.sql);}
  async first(col){const r=this.stmt().get(...this.params)||null;return col&&r?r[col]:r;}
  async all(){const results=this.stmt().all(...this.params);return {results,success:true};}
  runSync(){const r=this.stmt().run(...this.params);return {success:true,meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};}
  async run(){return this.runSync();}
  async raw(){return this.stmt().all(...this.params).map(x=>Object.values(x));}
}
const DB={prepare(sql){return new D1Statement(sql);},async batch(stmts){db.exec('BEGIN IMMEDIATE');try{const results=[];for(const s of stmts)results.push(s.runSync());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}},async exec(sql){db.exec(sql);return {success:true};}};
const env={...process.env,DB};
const cmdMarket=createCmdMarket({db,dir:dataDir,env});
const cluster=createClusterStatus({db:DB,env});
await cluster.init();
cluster.start();
function portalAuthorized(headers){const key=String(env.PORTAL_KEY||'');const a=Buffer.from(headers.get('authorization')||'');const b=Buffer.from('Bearer '+key);return key.length>=32&&a.length===b.length&&timingSafeEqual(a,b);}
let coffre=null;
try { await migrateCoffre(db,dataDir); coffre=await createCoffre({db:DB,dir:dataDir,env:{...env,CMD_COFFRE_MODE:process.env.CMD_COFFRE_MODE||'paused',CMD_COFFRE_DISCORD_WEBHOOK:''}}); console.log('CMD COFFRE restored; mode='+ (process.env.CMD_COFFRE_MODE||'paused') + ''); } catch(e) { console.error('CMD COFFRE restoration blocked:',e.message); }
const shopKey=process.env.SHOP_KEY||'';
const legacyPin=process.env.ASTRAEOS_SHOP_PIN||'';
const legacyIP=process.env.ASTRAEOS_SHOP_IP||'';
const legacyHost=process.env.ASTRAEOS_SHOP_PUBLIC_HOST||'';
let pinWindow=0,pinFailures=0;
function legacyAuthorized(url,headers){
 if(!/^\d{6}$/.test(legacyPin)||!legacyIP||!legacyHost)return false;
 const route=url.split('?')[0].replace(/\/+$/,'')||'/';
 if(route==='/api'||route.startsWith('/api/')||route==='/bot'||route.startsWith('/bot/')||route==='/discord'||route.startsWith('/discord/')||route==='/admin/cmd'||route==='/admin/minprice/import')return false;
 if(headers.get('x-real-ip')!==legacyIP||headers.get('x-forwarded-host')!==legacyHost||headers.get('x-forwarded-proto')!=='https'||!/^ARKAscended\//.test(headers.get('user-agent')||''))return false;
 const t=Date.now();if(t-pinWindow>=60000){pinWindow=t;pinFailures=0;}
 if(pinFailures>=12)return false;
 const a=Buffer.from(headers.get('x-shop-key')||''),b=Buffer.from(legacyPin);
 if(a.length!==b.length||!timingSafeEqual(a,b)){pinFailures++;return false;}
 return true;
}
const port=Number(process.env.PORT||8080);
const server=createServer(async(req,res)=>{
 try{
  if(req.url==='/healthz'){res.writeHead(200,{'content-type':'text/plain'});res.end('OK');return;}
  const chunks=[];for await(const chunk of req){chunks.push(chunk);if(chunks.reduce((n,x)=>n+x.length,0)>5_000_000)throw Error('Request too large');}
  const host=req.headers.host||'localhost';
  const headers=new Headers();
  for(const [k,v] of Object.entries(req.headers))if(v!==undefined)headers.set(k,Array.isArray(v)?v.join(', '):v);
  if(headers.get('x-shop-key')!==shopKey && legacyAuthorized(req.url,headers))headers.set('x-shop-key',shopKey);
  const request=new Request('http://'+host+req.url,{method:req.method,headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
  const cmdPath=new URL(request.url).pathname;
  let response;
  if(cmdPath==='/api/portal/cluster') response=req.method!=='POST'?Response.json({ok:false},{status:405}):!portalAuthorized(headers)?Response.json({ok:false},{status:403}):Response.json(await cluster.snapshot());
  else if(cmdPath.startsWith('/api/portal/coffre/')) response=coffre?await coffre.handle(request):Response.json({ok:false,error:'Coffre en maintenance'},{status:503});
  else if(cmdPath==='/claim'&&req.method==='POST'&&shopKey&&headers.get('x-shop-key')===shopKey){
    if(!coffre) response=new Response('ERR|COFFRE_PAUSED|Maintenance',{status:503});
    else response=await coffre.gameClaim(Buffer.concat(chunks))||await worker.fetch(request,env,{waitUntil(p){Promise.resolve(p).catch(console.error);}});
  } else response=cmdPath==='/api/cmd-market'||cmdPath==='/api/cmd-tribe'?await cmdMarket(request):await worker.fetch(request,env,{waitUntil(p){Promise.resolve(p).catch(console.error);}});
  const output=Buffer.from(await response.arrayBuffer());
  if(shopKey&&headers.get('x-shop-key')===shopKey) await cluster.record(cmdPath,Buffer.concat(chunks),response.status,output).catch(()=>console.warn('CMD cluster record failed'));
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(output);
 }catch(e){console.error(e);res.writeHead(500);res.end('ERR|SERVER|'+String(e.message).slice(0,200));}
});
server.listen(port,'0.0.0.0',()=>console.log('ARK Shop Railway on '+port));



 // Independent coffre notifications; never changes gift or delivery state.
 if(process.env.CMD_COFFRE_DISCORD_WEBHOOK){
   let busy=false;
   const notify=async()=>{
     if(busy)return;busy=true;
     try{
       const url=new URL(process.env.CMD_COFFRE_DISCORD_WEBHOOK);
       if(url.origin!=='https://discord.com'||!/^\/api\/webhooks\/\d+\/[A-Za-z0-9_-]+$/.test(url.pathname))return;
       const send=async(title,description)=>{
         const res=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({username:'CMD EXTINCTION ARK • Coffre',allowed_mentions:{parse:[]},embeds:[{title,description,color:10181046,timestamp:new Date().toISOString()}]}),signal:AbortSignal.timeout(8000)});
         if(!res.ok)throw Error('Discord HTTP '+res.status);
       };
       db.exec('CREATE TABLE IF NOT EXISTS cmd_coffre_discord_cursor (id INTEGER PRIMARY KEY, last_event INTEGER NOT NULL)');
       let cursor=db.prepare('SELECT last_event FROM cmd_coffre_discord_cursor WHERE id=1').get();
       const exists=db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='cmd_coffre_events'").get();
       if(!cursor){
         const last=exists?db.prepare('SELECT COALESCE(MAX(id),0) AS n FROM cmd_coffre_events').get().n:0;
         await send('Connexion du coffre','Webhook opérationnel. '+(exists?'Journal du coffre détecté.':'Journal du coffre non détecté : notifications de récompenses en attente.'));
         db.prepare('INSERT OR IGNORE INTO cmd_coffre_discord_cursor VALUES(1,?)').run(last);
         cursor={last_event:last};console.log('CMD COFFRE Discord test sent');
       }
       if(!exists)return;
       const events=db.prepare("SELECT e.id,e.action,c.map,g.title FROM cmd_coffre_events e LEFT JOIN cmd_coffre_claims c ON c.id=e.claim LEFT JOIN cmd_coffre_gifts g ON g.id=c.gift WHERE e.id>? ORDER BY e.id LIMIT 20").all(cursor.last_event);
       for(const e of events){
         const titles={mailbox_staged:'Récompense réclamée',claim_response:'Réponse du jeu — réception à vérifier',confirmed:'Livraison confirmée'};
         if(titles[e.action])await send(titles[e.action],String(e.title||'Récompense').slice(0,200)+' • Carte : '+String(e.map||'Non renseignée'));
         db.prepare('UPDATE cmd_coffre_discord_cursor SET last_event=? WHERE id=1').run(e.id);
       }
     }catch(e){console.warn('CMD COFFRE Discord notification failed',e?.message?.startsWith('Discord HTTP ')?e.message:'database or network unavailable');}
     finally{busy=false;}
   };
   setTimeout(notify,3000);setInterval(notify,30000);
 }
