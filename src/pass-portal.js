'use strict';
const db=require('./db'),service=require('./service'),mapPass=require('./map-pass'),plan=require('./pass-reward-plan');
const names={ASTRAEOS:'Astraeos · Omega',RAGNAROK:'Ragnarok · Primal Chaos',DRAGONTOPIA:'Dragontopia · Shiny / Runic'};
async function init(){await db.query('CREATE TABLE IF NOT EXISTS ark_map_pass_claims(guild_id TEXT NOT NULL,user_id TEXT NOT NULL,map TEXT NOT NULL,cycle INTEGER NOT NULL,tier INTEGER NOT NULL,gift TEXT NOT NULL,PRIMARY KEY(guild_id,user_id,map,cycle,tier))');}
async function snapshot(g,user){
 await init();
 const season=await service.pass(g,user||'');
 const maps=await Promise.all(Object.entries(names).map(async([map,name])=>{
  const p=user?await mapPass.state(g,user,map):{...mapPass.cycle(map),xpTotal:0,level:0};
  const claims=user?await db.all('SELECT tier FROM ark_map_pass_claims WHERE guild_id=$1 AND user_id=$2 AND map=$3 AND cycle=$4',[g,user,map,p.id]):[];
  return {id:map,name,map,cycle:p.id,startsAt:new Date(p.start).toISOString(),endsAt:new Date(p.end).toISOString(),levels:p.levels,xp:user?p.xpTotal:null,level:user?p.level:null,active:Date.now()>=p.start&&Date.now()<p.end,tiers:Array.from({length:p.levels},(_,i)=>({tier:i+1,xp:(i+1)*p.xp,title:plan.title(map,i+1),claimed:claims.some(c=>c.tier===i+1),available:!!user&&p.level>=i+1}))};
 }));
 const s=season.season;
 return {ok:true,authenticated:!!user,tracks:[...maps,{id:'COMMON',name:s?.name||'Season Pass commun',cycle:s?.id||null,startsAt:s?.starts_at||null,endsAt:s?.ends_at||null,levels:100,xp:user?Number(season.xp):null,level:user?Math.min(100,season.tier):null,active:!!s,tiers:season.rewards.filter(r=>r.tier<=100).map(r=>({tier:r.tier,xp:r.tier*Number(s.xp_per_tier),id:r.id,title:r.title,premium:r.premium,kind:r.kind,claimed:!!r.claim_status,available:!!user&&r.unlocked&&r.kind==='manual'}))}]};
}
async function claim(g,user,b){
 if(!/^\d{15,22}$/.test(user||''))throw Error('Compte Discord requis');
 if(b.track==='COMMON'){
  const state=await service.pass(g,user),reward=state.rewards.find(r=>r.id===Number(b.id)&&r.tier<=100);
  if(!reward||!reward.unlocked||reward.kind!=='manual')throw Error('Récompense verrouillée ou non compatible.');
  if(!reward.claim_status)await service.claimReward(g,user,reward.id);
  return {ok:true,status:'coffre_pending'};
 }
 const map=String(b.track||''),tier=Number(b.tier);
 if(!Object.hasOwn(names,map)||!Number.isSafeInteger(tier)||tier<1||tier>100)throw Error('Palier invalide');
 const p=await mapPass.state(g,user,map);
 if(p.id!==Number(b.cycle)||p.level<tier||Date.now()<p.start||Date.now()>=p.end)throw Error('Palier verrouillé ou cycle terminé.');
 await init();
 const key=String(process.env.CMD_PORTAL_API_KEY||''),secret=String(process.env.CMD_COFFRE_SEASON_KEY||'');
 if(key.length<32||secret.length<32)throw Error('Connecteur coffre indisponible.');
 const prior=await db.one('SELECT gift FROM ark_map_pass_claims WHERE guild_id=$1 AND user_id=$2 AND map=$3 AND cycle=$4 AND tier=$5',[g,user,map,p.id,tier]);
 if(prior)return {ok:true,status:'in_coffre'};
 const r=await fetch('https://cmd-ark-shop-backend-production.up.railway.app/api/portal/coffre/map-pass-import',{method:'POST',headers:{Authorization:'Bearer '+key,'X-Coffre-Season-Key':secret,'Content-Type':'application/json'},body:JSON.stringify({guildId:g,discordId:user,map,cycle:p.id,tier,title:plan.title(map,tier)}),signal:AbortSignal.timeout(10000),redirect:'error'});
 const d=await r.json();if(!r.ok||!d.ok||typeof d.giftId!=='string')throw Error(d.error||'Coffre indisponible.');
 await db.query('INSERT INTO ark_map_pass_claims(guild_id,user_id,map,cycle,tier,gift) VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING',[g,user,map,p.id,tier,d.giftId]);
 return {ok:true,status:'in_coffre'};
}
module.exports={snapshot,claim};
