const express=require('express'),session=require('express-session'),helmet=require('helmet'),crypto=require('crypto'),path=require('path');
const db=require('./db'),s=require('./service'),v=require('./validation'),bot=require('./bot'),nitrado=require('./nitrado'),vault=require('./crypto'),Store=require('./session'),premium=require('./premium'),fileValidator=require('./file-validator'),modules=require('./modules');
const {fail}=require('./errors');
const neuria=require('./neuria');
const rpDomain=require('./rp-worlds'),rp=rpDomain.create(db);
const hosting=require('./hosting-service.cjs').service(db,premium,vault);
const asyncRoute=fn=>(req,res,next)=>Promise.resolve().then(()=>fn(req,res,next)).catch(next);
const safeConfig=c=>{const {nitrado_token_enc,webhook_secret_hash,...safe}=c;return {...safe,nitradoConnected:Boolean(nitrado_token_enc),webhookReady:Boolean(webhook_secret_hash)}};
function verifyDiscordBridgeToken(token){
 const secret=String(process.env.DISCORD_BRIDGE_SECRET||'');if(secret.length<32)fail('discordError',503);
 const parts=String(token||'').split('.');if(parts.length!==2)fail('unauthorized',401);const [payload,sig]=parts;
 const expected=crypto.createHmac('sha256',secret).update(payload).digest('base64url'),a=Buffer.from(sig),b=Buffer.from(expected);if(a.length!==b.length||!crypto.timingSafeEqual(a,b))fail('unauthorized',401);
 let data;try{data=JSON.parse(Buffer.from(payload,'base64url').toString('utf8'))}catch{fail('unauthorized',401)}
 if(data?.v!==1||!data?.user?.id||!Array.isArray(data.guilds)||Number(data.exp)<Date.now())fail('expiredLink',401);
 data.guilds=data.guilds.filter(g=>/^\d{15,22}$/.test(String(g.id||''))).slice(0,100).map(g=>({id:String(g.id),name:String(g.name||g.id).slice(0,100),icon:g.icon?'https://cdn.discordapp.com/icons/'+g.id+'/'+g.icon+'.webp?size=128':null,owner:Boolean(g.owner),permissions:String(g.permissions||'0'),installed:false,memberCount:0,role:'admin'}));
 return data;
}
function isVerifiedCmdFounderDiscordId(v){const id=String(v||"");return /^\d{15,22}$/.test(id)&&new Set(["1397096854159622285",...String(process.env.CMD_FOUNDER_DISCORD_IDS||"").split(/[\s,;]+/)]).has(id)}
function app(){
 const app=express();app.set('trust proxy',1);app.use(helmet({contentSecurityPolicy:false}));app.use(express.json({limit:'6mb'}));
 app.use(session({secret:process.env.SESSION_SECRET,store:new Store(),resave:false,saveUninitialized:false,cookie:{httpOnly:true,sameSite:'lax',secure:process.env.NODE_ENV==='production',maxAge:365*86400000}}));
 app.use((req,res,next)=>{const shared=req.path.startsWith('/api/top-servers');if(req.path.startsWith('/api/'))res.set('Cache-Control','no-store');if(shared){res.set('Access-Control-Allow-Origin','*');res.set('Access-Control-Allow-Methods','GET,POST,OPTIONS');res.set('Access-Control-Allow-Headers','Content-Type, Authorization');if(req.method==='OPTIONS')return res.sendStatus(204)}if(!shared&&['POST','PATCH','PUT','DELETE'].includes(req.method)&&req.headers.origin){try{if(new URL(req.headers.origin).host!==req.get('host'))fail('forbidden',403)}catch(e){return next(e)}}next()});
 const route=(method,url,...handlers)=>app[method](url,...handlers.map(asyncRoute));
 const login=async(req,res,next)=>{if(!req.session.user)fail('unauthorized',401);if(req.session.role!=='owner'&&req.session.guildId&&Date.now()-(req.session.checkedAt||0)>300000){await bot.verify(req.session.guildId,req.session.user,req.session.role);req.session.checkedAt=Date.now()}next()};
 const staff=(req,res,next)=>{if(!['owner','admin'].includes(req.session.role))fail('forbidden',403);next()};
 const owner=(req,res,next)=>{if(req.session.role!=='owner')fail('forbidden',403);next()};
 const cmdMcpGuard=(req,res,next)=>{const secret=String(process.env.CMD_MCP_SECRET||''),supplied=String(req.get('x-cmd-mcp-secret')||'');if(secret.length<32||supplied.length!==secret.length)fail('unauthorized',401);if(!crypto.timingSafeEqual(Buffer.from(secret),Buffer.from(supplied)))fail('unauthorized',401);next()};
 const scope=(req,res,next)=>{const g=String(req.query.guild||req.body.guild||req.session.guildId||'');if(!g)fail('selectGuild');req.g=g;next()};
 const actor=req=>req.session.user;
 // RP data and transactions never cross the selected Discord community.
 const rpScope=async(req,res,next)=>{
  const g=String(req.query.guild||req.body?.guild||req.session.guildId||'');
  if(!/^\d{15,22}$/.test(g))fail('selectGuild',400);
  const owner=req.session.role==='owner';
  if(!owner&&String(req.session.guildId)!==g)fail('forbidden',403);
  const access=owner?'owner':await bot.guildAccess(g,req.session.user);
  if(!access)fail('forbidden',403);
  if(!await db.one('SELECT id FROM ark_guilds WHERE id=$1',[g]))fail('notFound',404);
  req.g=g;req.rpStaff=access==='owner'||access==='admin';
  req.rpActor=String(req.session.discordAccountUserId||req.session.user);
  next();
 };

 const hostingStaff=(req,res,next)=>{if(!req.rpStaff)fail('forbidden',403);next()};
 const attemptMap=new Map();function limit(req){const now=Date.now();const key=req.ip;let item=attemptMap.get(key);if(!item||now-item.at>900000)item={at:now,n:0};item.n++;attemptMap.set(key,item);if(item.n>12)fail('rateLimit',429);if(attemptMap.size>2000)for(const [key,item]of attemptMap)if(now-item.at>900000)attemptMap.delete(key)}
 const regenerate=req=>new Promise((resolve,reject)=>req.session.regenerate(e=>e?reject(e):resolve()));
 const save=req=>new Promise((resolve,reject)=>req.session.save(e=>e?reject(e):resolve()));
 route('post','/api/ai',async(req,res)=>{const result=await neuria.askNeuria(req.body);res.status(result.status).json(result.body)});
 for(const kind of ['market','tribe']){
  route('post','/api/cmd-'+kind,async(req,res)=>{
   const actor=String(req.session.discordAccountUserId||req.session.user||'');
   if(!/^\d{15,22}$/.test(actor))return res.status(401).json({ok:false,error:'Connecte ton compte Discord.'});
   let origin;try{origin=new URL(req.headers.origin||'')}catch{return res.status(403).json({ok:false,error:'Origine invalide.'})}
   if(origin.host!==req.get('host'))return res.status(403).json({ok:false,error:'Origine invalide.'});
   const body=req.body;if(!body||typeof body!=='object'||Array.isArray(body))return res.status(400).json({ok:false,error:'Données invalides.'});
   const result=await require('./cmd-market').request(kind,actor,body,{name:req.session.discordAccountName||req.session.name||'Discord',admin:false});
   res.status(result.status).json(result.data);
  });
 }
 route('get','/marche',async(req,res)=>{res.set('Cache-Control','no-store');res.sendFile(path.join(__dirname,'..','public','market.html'))});
 route('post','/api/cmd-pass-portal',async(req,res)=>{
  const key=String(process.env.CMD_PORTAL_API_KEY||''),got=String(req.headers.authorization||''),expected='Bearer '+key;
  if(key.length<32||got.length!==expected.length||!crypto.timingSafeEqual(Buffer.from(got),Buffer.from(expected)))return res.status(401).json({ok:false,error:'Non autorisé'});
  const g=String(process.env.RCON_GUILD_ID||''),user=String(req.body?.discordId||'');
  if(!/^\d{15,22}$/.test(g)||user&&!/^\d{15,22}$/.test(user))return res.status(400).json({ok:false,error:'Identité invalide'});
  try{const p=require('./pass-portal');if(req.body.action==='claim')return res.json(await p.claim(g,user,req.body));if(req.body.action==='status')return res.json(await p.snapshot(g,user));return res.status(400).json({ok:false,error:'Action invalide'});}catch(e){return res.status(409).json({ok:false,error:e?.message?.length<180?e.message:'Pass indisponible'});}
 });
 route('get','/health',async(req,res)=>{await db.one('SELECT 1');res.json({ok:true,app:'BOT ARK',database:'postgres',discord:bot.status().ready})});
 route('get','/auth/discord-account',async(req,res)=>{try{const bridge=new URL(process.env.DISCORD_ACCOUNT_BRIDGE_URL||'https://dashboard-production-e07b.up.railway.app/api/mod-auth/login');bridge.searchParams.set('bridge',req.protocol+'://'+req.get('host'));res.redirect(bridge.toString())}catch{res.redirect('/')}});
 route('get','/auth/discord-error',async(req,res)=>{const reasons={discordError:'La connexion Discord a rencontré un problème temporaire. Les paramètres de ton bot et tes données ont été conservés.',unauthorized:'Le lien de connexion Discord est invalide. Démarre une nouvelle connexion.',expiredLink:'Le lien de connexion a expiré. Recommence la connexion.',forbidden:'Ce compte Discord ne correspond pas à la session ouverte.'};const reason=String(req.query.reason||'discordError');const title=Object.hasOwn(reasons,reason)?reasons[reason]:reasons.discordError;res.set('Cache-Control','no-store');res.set('Referrer-Policy','no-referrer');res.set('Content-Security-Policy',"default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'");res.status(reason==='discordError'?503:401).type('html').send(`<!doctype html><html lang="fr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>BOT ARK — Connexion Discord</title><style>:root{color-scheme:dark}body{min-height:100dvh;margin:0;display:grid;place-items:center;background:radial-gradient(circle at 80% 10%,#15565a55,transparent 55%),linear-gradient(135deg,#07141c,#163542 60%,#102431);color:#edf9fc;font:16px/1.55 system-ui}main{width:min(520px,calc(100% - 42px));padding:clamp(24px,5vw,46px);border:1px solid #53e2d366;border-radius:20px;background:linear-gradient(145deg,#18313c,#0a1b24);box-shadow:0 22px 50px #0009,inset 0 1px #ffffff25}h1{margin:.3em 0}p{color:#cbdce2}nav{display:flex;flex-wrap:wrap;gap:12px;margin-top:25px}a{color:#efffff;text-decoration:none;padding:12px 16px;border:1px solid #53e2d3a9;border-radius:11px;background:linear-gradient(135deg,#1a777b,#15515f);box-shadow:inset 0 2px #ffffff29,0 5px 14px #0007}a:focus-visible{outline:2px solid #53e2d3;outline-offset:3px}</style></head><body><main><small>CMD BOT ARK · CONNEXION SÉCURISÉE</small><h1>Connexion Discord interrompue</h1><p>${title}</p><nav><a href="/auth/discord-account">Réessayer Discord</a><a href="/">Retour au Dashboard</a></nav></main></body></html>`)});
 route('get','/auth/discord-bridge',async(req,res)=>{try{const data=verifyDiscordBridgeToken(req.query.token);if(req.session.user&&req.session.user!=='owner'&&/^\d{15,22}$/.test(String(req.session.user))&&String(req.session.user)!==String(data.user.id))fail('forbidden',403);const existingOwner=req.session.user==='owner'&&req.session.role==='owner';const installed=bot.installedGuilds(),manageable=new Set(data.guilds.map(g=>String(g.id))),firstInstalled=installed.find(g=>manageable.has(String(g.id)))||null;if(!req.session.user)await regenerate(req);if(!existingOwner){req.session.user=String(data.user.id);req.session.name=String(data.user.name||'Discord').slice(0,100);req.session.role=isVerifiedCmdFounderDiscordId(data.user.id)?'owner':'admin'}req.session.discordAccountUserId=String(data.user.id);req.session.discordAccountName=String(data.user.name||'Discord').slice(0,100);req.session.discordAccountGuilds=data.guilds;req.session.discordAccountLinkedAt=Date.now();req.session.checkedAt=Date.now();if(firstInstalled)req.session.guildId=firstInstalled.id;await save(req);return res.redirect('/')}catch(err){if(res.headersSent)throw err;const allowed=new Set(['discordError','unauthorized','expiredLink','forbidden']);const reason=allowed.has(err?.code)?err.code:'discordError';if(err?.status>=500)console.warn('BOT ARK OAuth bridge unavailable:',reason);res.set('Cache-Control','no-store');return res.redirect(303,'/auth/discord-error?reason='+reason)}});
 route('get','/api/me',async(req,res)=>{const loggedIn=Boolean(req.session.user);let guilds=[];const linked=loggedIn&&Array.isArray(req.session.discordAccountGuilds)&&req.session.discordAccountGuilds.length?req.session.discordAccountGuilds:[];if(loggedIn){const installed=bot.installedGuilds(),live=new Map(installed.map(g=>[String(g.id),g]));if(linked.length&&(req.session.user==='owner'||!/^\d{15,22}$/.test(String(req.session.user))||String(req.session.user)===String(req.session.discordAccountUserId))){guilds=linked.map(g=>live.has(String(g.id))?{...g,...live.get(String(g.id)),installed:true,role:'admin'}:{...g,installed:false,memberCount:0,role:'admin'}).sort((a,b)=>a.name.localeCompare(b.name,'fr'))}else{guilds=req.session.role==='owner'?installed:await bot.accessibleGuilds(req.session.user);if(!guilds.length&&req.session.guildId){const row=await db.one('SELECT id,name FROM ark_guilds WHERE id=$1',[req.session.guildId]);if(row)guilds=[{...row,icon:null,installed:false,role:req.session.role}]}}}res.json({loggedIn,user:req.session.user||null,name:req.session.name||null,role:req.session.role||null,guildId:req.session.guildId||null,language:req.session.language||'fr',guilds,bot:bot.status(),discordLinked:Boolean(req.session.discordAccountLinkedAt),discordAccountUrl:'/auth/discord-account'})});
 route('post','/api/login',async(req,res)=>{limit(req);const {username,password}=req.body;const eq=(a,b)=>{const ah=s.sha(a||''),bh=s.sha(b||'');return crypto.timingSafeEqual(Buffer.from(ah),Buffer.from(bh))};if(typeof username!=='string'||typeof password!=='string'||!process.env.DASHBOARD_USER||!process.env.DASHBOARD_PASSWORD||!eq(username,process.env.DASHBOARD_USER)||!eq(password,process.env.DASHBOARD_PASSWORD))fail('invalidCredentials',401);await regenerate(req);Object.assign(req.session,{user:'owner',name:username,role:'owner'});await save(req);attemptMap.delete(req.ip);res.json({ok:true})});
 route('post','/api/discord-login',async(req,res)=>{limit(req);const token=v.text(100).parse(req.body.token);const row=await db.one('SELECT * FROM ark_login_links WHERE token_hash=$1 AND expires_at>$2',[s.sha(token),Date.now()]);if(!row)fail('expiredLink',401);await bot.verify(row.guild_id,row.user_id,row.role);const removed=await db.one('DELETE FROM ark_login_links WHERE token_hash=$1 RETURNING *',[row.token_hash]);if(!removed)fail('expiredLink',401);await regenerate(req);Object.assign(req.session,{user:row.user_id,name:row.name,role:isVerifiedCmdFounderDiscordId(row.user_id)?'owner':row.role,guildId:row.guild_id,checkedAt:Date.now()});await save(req);res.json({ok:true})});
 route('post','/api/logout',async(req,res)=>{await new Promise(r=>req.session.destroy(r));res.json({ok:true})});
 route('post','/api/language',async(req,res)=>{req.session.language=v.z.enum(v.languages).parse(req.body.language);await save(req);res.json({ok:true})});
 route('post','/api/guilds',login,owner,async(req,res)=>{const id=v.id.parse(req.body.id),name=v.text(100).parse(req.body.name);await s.guild(id,name);req.session.guildId=id;await save(req);res.json({ok:true})});
 route('post','/api/guild/select',login,async(req,res)=>{const id=v.id.parse(req.body.id);let row=await db.one('SELECT id FROM ark_guilds WHERE id=$1',[id]);if(!row){const live=bot.installedGuilds().find(g=>String(g.id)===String(id));if(live){await s.guild(id,live.name);row=await db.one('SELECT id FROM ark_guilds WHERE id=$1',[id])}}if(!row)fail('notFound',404);if(req.session.role!=='owner'){const access=await bot.guildAccess(id,req.session.user);if(!access)fail('forbidden',403);req.session.role=access}req.session.guildId=id;req.session.checkedAt=Date.now();await save(req);res.json({ok:true,role:req.session.role})});
 route('get','/api/state',login,scope,async(req,res)=>{res.json(await s.snapshot(req.g,actor(req),req.session.role!=='player'))});
 route('get','/api/reward-chest',login,scope,async(req,res)=>{if(req.session.role!=='owner'&&String(req.session.guildId)!==req.g)fail('forbidden',403);const user=actor(req);const items=await db.all("SELECT c.id,c.reward_id,c.status,c.created_at,c.delivered_at,r.title,r.description,r.tier,r.premium,r.kind FROM ark_reward_claims c JOIN ark_rewards r ON r.id=c.reward_id AND r.guild_id=c.guild_id WHERE c.guild_id=$1 AND c.user_id=$2 ORDER BY c.created_at DESC,c.id DESC LIMIT 200",[req.g,user]);res.json({items,pending:items.filter(i=>i.status==='pending').length})});
 route('get','/api/modules',login,scope,async(req,res)=>res.json(await modules.list(req.g)));
 route('get','/api/modules/:key',login,scope,async(req,res)=>res.json({module:await modules.get(req.g,req.params.key),records:await modules.records(req.g,req.params.key,100)}));
 route('post','/api/modules/:key',login,owner,scope,async(req,res)=>res.json(await modules.save(req.g,req.params.key,req.body||{})));
 route('get','/api/discord/channels',login,scope,async(req,res)=>res.json(await bot.guildChannels(req.g)));
 route('get','/api/discord/roles',login,scope,async(req,res)=>res.json(await bot.guildRoles(req.g)));
 route('post','/api/seasons',login,staff,scope,async(req,res)=>res.json(await s.createSeason(req.g,actor(req),req.body)));
 route('post','/api/seasons/:id/publish',login,staff,scope,async(req,res)=>{await s.publishSeason(req.g,actor(req),req.params.id);res.json({ok:true})});
 route('post','/api/seasons/:id/archive',login,staff,scope,async(req,res)=>{await s.archiveSeason(req.g,actor(req),req.params.id);res.json({ok:true})});
 route('post','/api/quests',login,staff,scope,async(req,res)=>res.json(await s.createQuest(req.g,actor(req),req.body)));
 route('post','/api/quests/:id/toggle',login,staff,scope,async(req,res)=>{const row=await db.one('UPDATE ark_quests SET enabled=NOT enabled WHERE guild_id=$1 AND id=$2 RETURNING id',[req.g,req.params.id]);if(!row)fail('notFound',404);res.json({ok:true})});
 route('post','/api/quests/:id/claim',login,scope,async(req,res)=>res.json(await s.claimQuest(req.g,actor(req),req.params.id,String(req.body.proof||''))));
 route('post','/api/claims/:id/review',login,staff,scope,async(req,res)=>{res.json(await s.reviewClaim(req.g,actor(req),req.params.id,v.z.boolean().parse(req.body.approve)))});
 route('post','/api/rewards',login,staff,scope,async(req,res)=>res.json(await s.createReward(req.g,actor(req),req.body)));
 route('post','/api/rewards/:id/claim',login,scope,async(req,res)=>{const claim=await s.claimReward(req.g,actor(req),req.params.id);let automatic=false;try{automatic=await bot.deliverRole(claim)}catch(e){await s.audit(req.g,'BOT ARK','reward.delivery_pending',{id:claim.id})}res.json({ok:true,automatic,coffre:claim.status==='coffre_pending'})});
 route('post','/api/reward-claims/:id/deliver',login,staff,scope,async(req,res)=>res.json(await s.deliverReward(req.g,actor(req),req.params.id)));
 route('post','/api/members/:id',login,staff,scope,async(req,res)=>{await s.updateMember(req.g,actor(req),req.params.id,req.body);res.json({ok:true})});
 route('post','/api/profile',login,scope,async(req,res)=>{const game=v.text(100).parse(req.body.game_id),platform=v.z.enum(['PC','Xbox','PlayStation']).parse(req.body.platform);await s.member(req.g,actor(req),req.session.name);await db.query('UPDATE ark_members SET game_id=$3,platform=$4,verified=false WHERE guild_id=$1 AND user_id=$2',[req.g,actor(req),game,platform]);res.json({ok:true})});
 route('post','/api/tickets',login,scope,async(req,res)=>{let row=await s.openTicket(req.g,actor(req),String(req.body.title||''));try{if(actor(req)!=='owner')row=await bot.createTicketChannel(row)}catch(e){await s.audit(req.g,'BOT ARK','ticket.channel_pending',{id:row.id})}res.json(row)});
 route('get','/api/tickets/:id',login,scope,async(req,res)=>{const row=await s.ticket(req.g,actor(req),req.params.id,req.session.role!=='player');const messages=await db.all('SELECT * FROM ark_ticket_messages WHERE ticket_id=$1 ORDER BY id',[row.id]);res.json({...row,messages})});
 route('post','/api/tickets/:id/message',login,scope,async(req,res)=>{const message=await s.ticketMessage(req.g,actor(req),req.session.name,req.params.id,String(req.body.body||''),req.session.role!=='player');const ticket=await s.ticket(req.g,actor(req),req.params.id,true);try{await bot.mirrorMessage(ticket,req.session.name,message.body)}catch(e){await s.audit(req.g,'BOT ARK','ticket.mirror_pending',{id:ticket.id})}res.json(message)});
 route('post','/api/tickets/:id/close',login,scope,async(req,res)=>{const row=await s.closeTicket(req.g,actor(req),req.params.id,req.session.role!=='player');await bot.closeTicketChannel(row).catch(()=>{});res.json({ok:true})});
 route('get','/api/economy',login,scope,async(req,res)=>res.json(await s.economy(req.g,actor(req))));
 route('post','/api/rp/profile',login,rpScope,async(req,res)=>res.json(await s.saveRpProfile(req.g,actor(req),req.body||{})));
 route('get','/api/rp/worlds',login,rpScope,async(req,res)=>res.json(await rp.list(req.g,req.rpStaff)));
 route('get','/api/rp/worlds/:map',login,rpScope,async(req,res)=>res.json(await rp.get(req.g,req.params.map,req.rpActor,req.rpStaff)));
 route('post','/api/rp/worlds/:map/config',login,rpScope,async(req,res)=>res.json(await rp.configure(req.g,req.params.map,req.body.label,req.body,req.rpActor,req.rpStaff)));
 route('post','/api/rp/worlds/:map/action',login,rpScope,async(req,res)=>res.json(await rp.act(req.g,req.params.map,req.rpActor,req.rpStaff,req.body||{})));
 route('post','/api/rp/worlds/:map/neuria',login,rpScope,async(req,res)=>{
  if(!req.rpStaff)fail('forbidden',403);
  const world=await rp.get(req.g,req.params.map,req.rpActor,true);
  if(!world.config.enabled||!world.config.modules.neuria||!world.config.modules.events)fail('NEURIA RP désactivée sur cette carte',409);
  const prompt=String(req.body.prompt||'').trim();if(!prompt||prompt.length>550)fail('Question invalide',400);
  const result=await neuria.askNeuria({message:'Propose un scénario fictif de Roleplay ARK pour la carte '+world.label+' (mode '+world.config.mode+'). Aucune action automatique en jeu. Demande du MJ : '+prompt,history:[]});
  res.status(result.status).json(result.body);
 });

 route('post','/api/economy/transfer',login,scope,async(req,res)=>res.json(await s.transferCredits(req.g,actor(req),String(req.body.userId||''),req.body.amount)));
 route('post','/api/economy/credit',login,staff,scope,async(req,res)=>res.json(await s.grantCredits(req.g,actor(req),String(req.body.userId||''),req.body.amount)));
 route('post','/api/shop/items',login,staff,scope,async(req,res)=>res.json(await s.addShopItem(req.g,actor(req),req.body)));
 route('post','/api/shop/:id/buy',login,scope,async(req,res)=>res.json(await s.buyShopItem(req.g,actor(req),req.params.id)));
 route('post','/api/lottery/ticket',login,scope,async(req,res)=>res.json(await s.lotteryTicket(req.g,actor(req))));
 route('post','/api/lottery/draw',login,staff,scope,async(req,res)=>res.json(await s.drawLottery(req.g,actor(req))));
 route('get','/api/minigames/:game',login,scope,async(req,res)=>res.json(await s.playMiniGame(req.g,actor(req),req.params.game)));
 route('post','/api/minigames/:game',login,scope,async(req,res)=>res.json(await s.playMiniGame(req.g,actor(req),req.params.game,req.body.answer)));
 route('get','/api/tribe-permissions',login,scope,async(req,res)=>{
   if(req.session.role!=='owner'&&String(req.session.guildId)!==req.g)fail('forbidden',403);
   res.json(await bot.tribePermissions(req.g,actor(req),req.session.role==='owner'));
  });
  route('post','/api/tribe-permissions',login,scope,async(req,res)=>{
   if(req.session.role!=='owner'&&String(req.session.guildId)!==req.g)fail('forbidden',403);
   const result=await bot.tribePermissions(req.g,actor(req),req.session.role==='owner',req.body);
   await s.audit(req.g,actor(req),'tribe.permissions.updated');res.json(result);
  });
 route('get','/settings/event-channels',login,async(req,res)=>res.type('html').send(require('./event-channels-page')()));
 route('get','/api/event-channels',login,staff,scope,async(req,res)=>{
  const channels=await bot.guildChannels(req.g);
  const row=await db.one('SELECT config FROM ark_guilds WHERE id=$1',[req.g]);
  res.json({channels,selected:row?.config?.event_channels||{},restartImageMessageId:row?.config?.restart_image_message_id||'',restartImageCustomizable:true});
 });
 route('post','/api/event-channels',login,staff,scope,async(req,res)=>{
  const allowed=['welcome','leave','logs','killfeed','build','alerts','restart'];
  const available=await bot.guildChannels(req.g);
  const ids=new Set((Array.isArray(available)?available:available.channels||[]).filter(c=>c.type===0||c.type===5).map(c=>String(c.id)));
  const selected={};
  for(const key of allowed){const id=String(req.body?.[key]||'').trim();if(id&&!ids.has(id))return res.status(400).json({error:'Salon non autorisé : '+key});selected[key]=id;}
  const imageId=String(req.body?.restartImageMessageId||'').trim();
  if(imageId&&!/^\\d{15,22}$/.test(imageId))return res.status(400).json({error:'ID du message image invalide'});
  await db.query('UPDATE ark_guilds SET config=config||$2::jsonb WHERE id=$1',[req.g,JSON.stringify({event_channels:selected,restart_image_message_id:imageId})]);
  await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO UPDATE SET value=EXCLUDED.value',
   ['ark_restart_notice:settings:'+req.g,JSON.stringify({channelId:selected.restart,imageMessageId:imageId})]);
  res.json({ok:true,selected});
 });
 const recurring=require('./recurring-messages.cjs').createStore(db);
 const recurringScope=async(req,res,next)=>{
  const guild=String(req.session.guildId||'');
  if(!/^\d{15,22}$/.test(guild)||req.query.guild&&String(req.query.guild)!==guild)fail('forbidden',403);
  const uid=String(req.session.discordAccountUserId||req.session.user||'');
  if(req.session.role!=='owner'&&!await bot.recurringFounder(guild,uid))fail('forbidden',403);
  if(!bot.installedGuilds().some(g=>String(g.id)===guild))fail('notFound',404);
  req.g=guild;next();
 };
 route('get','/api/recurring-messages',login,recurringScope,async(req,res)=>{
  if(req.query.image){const img=await recurring.getImage(req.g,String(req.query.image));if(!img)return res.sendStatus(404);const [,kind,bytes]=/^data:image\/(png|jpeg|gif|webp);base64,(.+)$/.exec(img);return res.type('image/'+kind).send(Buffer.from(bytes,'base64'));}
  const channels=(await bot.guildChannels(req.g)).filter(c=>[0,5].includes(c.type));res.json({guildId:req.g,channels,items:await recurring.list(req.g)});
 });
 route('post','/api/recurring-messages',login,recurringScope,async(req,res)=>{
  const body=req.body||{};
  if(body.action==='delete')await recurring.remove(req.g,String(body.id||''));
  else if(body.action==='publish')await recurring.publishNow(req.g,String(body.id||''));
  else if(body.action==='save')await recurring.save(req.g,body,(await bot.guildChannels(req.g)).filter(c=>[0,5].includes(c.type)));
  else fail('invalidInput',400);
  res.json({ok:true});
 });
 route('get','/api/settings',login,staff,scope,async(req,res)=>{const row=await db.one('SELECT config FROM ark_guilds WHERE id=$1',[req.g]);if(!row)fail('notFound',404);res.json(safeConfig(row.config))});
 route('post','/api/settings',login,staff,scope,async(req,res)=>{const input=v.settings.parse(req.body);const {nitrado_token,...config}=input;if(nitrado_token)config.nitrado_token_enc=vault.encrypt(nitrado_token);await db.query('UPDATE ark_guilds SET config=config||$2::jsonb WHERE id=$1',[req.g,JSON.stringify(config)]);await s.audit(req.g,actor(req),'settings.updated');res.json({ok:true})});
 route('post','/api/settings/webhook',login,staff,scope,async(req,res)=>{const token=crypto.randomBytes(32).toString('base64url');await db.query('UPDATE ark_guilds SET config=config||$2::jsonb WHERE id=$1',[req.g,JSON.stringify({webhook_secret_hash:s.sha(token)})]);await s.audit(req.g,actor(req),'webhook.rotated');res.json({secret:token,url:process.env.PUBLIC_BASE_URL+'/api/webhook/'+req.g})});
 route('post','/api/import/events',login,staff,scope,async(req,res)=>res.json(await s.ingest(req.g,actor(req),req.body.events)));
 route('post','/api/import/logs',login,staff,scope,async(req,res)=>res.json(await s.rawLogs(req.g,'import',req.body.text)));
 route('post','/api/webhook/:guild',async(req,res)=>{const id=v.id.parse(req.params.guild);const row=await db.one('SELECT config FROM ark_guilds WHERE id=$1',[id]);const supplied=s.sha(String(req.headers.authorization||'').replace(/^Bearer /,''));const expected=row?.config.webhook_secret_hash;if(!expected||!crypto.timingSafeEqual(Buffer.from(supplied),Buffer.from(expected)))fail('unauthorized',401);res.json(await s.ingest(id,'webhook',req.body.events))});
 route('get','/api/nitrado/services',login,staff,scope,async(req,res)=>res.json(await nitrado.services(req.g)));
 route('post','/api/nitrado/poll',login,staff,scope,async(req,res)=>res.json(await nitrado.poll(req.g)));
 route('get','/api/cmd-discord/guilds',cmdMcpGuard,async(req,res)=>res.json(await bot.adminGuilds()));
 route('get','/api/cmd-discord/invite',cmdMcpGuard,async(req,res)=>{const clientId=String(process.env.DISCORD_CLIENT_ID||'');if(!clientId)fail('misconfigured',503);const url=String(process.env.DISCORD_INVITE_URL||'')||('https://discord.com/oauth2/authorize?client_id='+encodeURIComponent(clientId)+'&permissions=8&integration_type=0&scope=bot%20applications.commands');res.json({bot:'ark',name:'BOT ARK',clientId,url})});
 route('get','/api/cmd-discord/structure',cmdMcpGuard,async(req,res)=>res.json(await bot.adminStructure(String(req.query.guildId||''))));
 route('get','/api/cmd-discord/messages',cmdMcpGuard,async(req,res)=>res.json(await bot.adminMessages(String(req.query.guildId||''),String(req.query.channelId||''),String(req.query.before||''),req.query.limit||100)));
 route('get','/api/cmd-discord/webhooks',cmdMcpGuard,async(req,res)=>res.json(await bot.adminWebhooks(String(req.query.guildId||''))));
 route('get','/api/cmd-discord/extras',cmdMcpGuard,async(req,res)=>res.json(await bot.adminExtras(String(req.query.guildId||''))));
 route('post','/api/cmd-discord/action',cmdMcpGuard,async(req,res)=>res.json(await bot.adminAction(req.body||{})));
 const topWrite=(req)=>{const supplied=String(req.headers.authorization||'').replace(/^Bearer\s+/i,'');return Boolean(process.env.TOP_SERVERS_WRITE_KEY&&supplied===process.env.TOP_SERVERS_WRITE_KEY)};
 async function reviewTable(){await db.query("CREATE TABLE IF NOT EXISTS cmd_top_reviews (server_id text NOT NULL, user_id text NOT NULL, author text NOT NULL, stars integer NOT NULL CHECK(stars BETWEEN 1 AND 5), comment text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY(server_id,user_id))")}
 route('get','/api/top-servers/:id/reviews',async(req,res)=>{if(!await s.topServerById(req.params.id))fail('notFound',404);await reviewTable();const rows=await db.query('SELECT author,stars,comment,updated_at FROM cmd_top_reviews WHERE server_id=$1 ORDER BY updated_at DESC LIMIT 100',[req.params.id]);const stats=await db.one('SELECT count(*)::int AS count,coalesce(avg(stars),0)::float AS average FROM cmd_top_reviews WHERE server_id=$1',[req.params.id]);res.json({reviews:rows.rows||rows,...stats})});
 route('post','/api/top-servers/:id/reviews',async(req,res)=>{if(!topWrite(req))fail('forbidden',403);if(!await s.topServerById(req.params.id))fail('notFound',404);const b=req.body||{},uid=String(b.user_id||''),author=String(b.author||'Joueur').slice(0,100),stars=Number(b.stars),comment=String(b.comment||'').trim();if(!uid||uid.length>100||!Number.isInteger(stars)||stars<1||stars>5||comment.length>1500)fail('invalidInput',400);await reviewTable();await db.query('INSERT INTO cmd_top_reviews(server_id,user_id,author,stars,comment) VALUES($1,$2,$3,$4,$5) ON CONFLICT(server_id,user_id) DO UPDATE SET author=excluded.author,stars=excluded.stars,comment=excluded.comment,updated_at=now()',[req.params.id,uid,author,stars,comment]);res.json({ok:true})});
 route('get','/api/top-servers',async(req,res)=>res.json(await s.topServers({game:req.query.game||'',q:req.query.q||'',sort:req.query.sort||'monthly',limit:req.query.limit||100})));
 route('get','/api/top-servers/:id',async(req,res)=>{const row=await s.topServerById(req.params.id);if(!row)fail('notFound',404);res.json(row)});
 route('get','/api/top-servers-manage',async(req,res)=>{if(!topWrite(req))fail('forbidden',403);res.json(await s.ownerTopServers(String(req.query.owner_user_id||'')))});
 route('post','/api/top-servers',async(req,res)=>{const ownerSession=req.session?.role==='owner';if(!ownerSession&&!topWrite(req))fail('forbidden',403);res.json(await s.saveTopServer(ownerSession?actor(req):'network',req.body||{}));});
 route('patch','/api/top-servers/:id',async(req,res)=>{if(!topWrite(req))fail('forbidden',403);res.json(await s.updateTopServer(String(req.body.owner_user_id||''),req.params.id,req.body||{}))});
 route('post','/api/top-servers/:id/remove',async(req,res)=>{if(!topWrite(req))fail('forbidden',403);res.json(await s.deleteTopServer(String(req.body?.owner_user_id||''),req.params.id))});
 route('delete','/api/top-servers/:id',async(req,res)=>{if(!topWrite(req))fail('forbidden',403);res.json(await s.deleteTopServer(String(req.body.owner_user_id||''),req.params.id))});
 route('post','/api/top-servers/:id/vote',async(req,res)=>res.json(await s.voteTopServer(req.params.id,req.ip,req.get('user-agent')||'',req.body?.user_id||'',req.body?.nickname||'')));
 route('post','/api/top-servers/:id/visit',async(req,res)=>res.json(await s.visitTopServer(req.params.id,req.ip,req.get('user-agent')||'')));
 route('post','/api/file-validator',login,staff,async(req,res)=>res.json(fileValidator.validateFile(String(req.body.filename||''),String(req.body.content||''))));
 route('get','/api/premium/plans',async(req,res)=>res.json({paypalUrl:premium.PAYPAL_URL,plans:premium.PLANS}));
 route('get','/api/premium',login,rpScope,async(req,res)=>res.json(await premium.status(req.g,actor(req))));
 route('post','/api/premium/payment-request',login,scope,async(req,res)=>res.json(await premium.requestPayment(req.g,actor(req),String(req.body.product||''),String(req.body.billing||''))));
 route('post','/api/premium/redeem',login,scope,async(req,res)=>res.json(await premium.redeem(req.g,actor(req),String(req.body.code||''))));
 route('post','/api/premium/servers',login,rpScope,hostingStaff,async(req,res)=>res.json(await hosting.register(req.g,actor(req),{provider:'nitrado',mode:'nitrado',name:req.body.label,nitradoId:req.body.serviceId,game:'ark'})));
 route('delete','/api/premium/servers/:id',login,rpScope,hostingStaff,async(req,res)=>res.json(await premium.removeServer(req.g,req.params.id)));
 route('get','/api/hosting',login,rpScope,hostingStaff,async(req,res)=>res.json(await hosting.list(req.g,actor(req))));
 route('post','/api/hosting/test',login,rpScope,hostingStaff,async(req,res)=>res.json(await hosting.check(req.g,req.body)));
 route('post','/api/hosting/register',login,rpScope,hostingStaff,async(req,res)=>res.json(await hosting.register(req.g,actor(req),req.body)));
 route('post','/api/hosting/:id/test',login,rpScope,hostingStaff,async(req,res)=>res.json(await hosting.retest(req.g,req.params.id)));
 route('post','/api/hosting/:id/restart',login,rpScope,hostingStaff,async(req,res)=>res.json(await hosting.restart(req.g,req.params.id,req.body?.confirm)));
 route('get','/api/tools/observed-map',login,scope,async(req,res)=>{if(req.session.role!=='owner'&&String(req.session.guildId)!==req.g)fail('forbidden',403);if(req.session.role!=='owner'&&req.session.role!=='admin')fail('forbidden',403);const serverId=String(req.query.serverId||'');if(!serverId)fail('selectServer');const rows=await db.all("SELECT payload,created_at,id FROM cmd_ephemeral_logs WHERE guild_id=$1 AND server_id=$2 AND kind IN ('movement','killfeed') ORDER BY created_at DESC LIMIT 1000",[req.g,serverId]);const events=rows.map(r=>({...r.payload,id:String(r.id),guildId:req.g,serverId,timestamp:new Date(r.created_at).getTime()}));res.json({points:require('../lib/cmd-observed-map').observedMap(events,{guildId:req.g,serverId}),source:'observed_logs'});});
 route('post','/api/tools/breeding',login,async(req,res)=>{try{const {inheritance,targetProbability}=require('../lib/cmd-breeding');const stats=inheritance(req.body||{});res.json({stats,probability:targetProbability(stats)});}catch(e){res.status(400).json({error:'invalid_breeding_input'});}});
 route('post','/api/tools/mutations',login,async(req,res)=>{try{res.json(require('../lib/cmd-mutations').mutationProbability(req.body||{}));}catch(e){res.status(400).json({error:'invalid_mutation_input'});}});
 route('get','/api/premium/admin',login,owner,scope,async(req,res)=>res.json(await premium.admin(req.g)));
 route('post','/api/premium/admin/code',login,owner,async(req,res)=>res.json(await premium.generateCode(actor(req),String(req.body.product||''),String(req.body.billing||''))));
 route('post','/api/premium/admin/approve/:id',login,owner,async(req,res)=>res.json(await premium.approvePayment(actor(req),req.params.id)));
 route('post','/api/setup/discord',login,owner,async(req,res)=>{const clientId=v.id.parse(req.body.clientId),token=v.text(300).parse(req.body.token);res.json(await bot.start({clientId,token}))});
 app.use(express.static(path.join(__dirname,'..','public'),{maxAge:'5m',etag:true}));
 app.use((err,req,res,next)=>{console.error('BOT ARK API :',err.code||err.name);if(res.headersSent)return next(err);const isValidation=err.name==='ZodError';const code=isValidation?(err.issues?.find(i=>i.code==='custom')?.message||'invalidInput'):err.status?err.code:'error';res.status(isValidation?400:err.status||500).json({error:code})});
 return app;
}
module.exports=app;

