'use strict';
// Dedicated, authenticated idempotent bridge. The existing reward claim is
// the authority; the backend owns delivery and requires a verified ARK link.
const API='https://cmd-ark-shop-backend-production.up.railway.app/api/portal/coffre/season-import';
const validId=x=>/^\d{15,22}$/.test(String(x||''));
function config(env=process.env){
 const guild=String(env.CMD_COFFRE_SEASON_GUILD_ID||''),key=String(env.CMD_PORTAL_API_KEY||''),seasonKey=String(env.CMD_COFFRE_SEASON_KEY||'');
 return validId(guild)&&key.length>=32&&seasonKey.length>=32?{guild,key,seasonKey}:null;
}
function claimStatus(g,user,reward,env=process.env){
 const c=config(env);
 return c&&g===c.guild&&validId(user)&&reward.kind==='manual'?'coffre_pending':'pending';
}
async function sync(db,c,fetcher=fetch){
 const rows=await db.all("SELECT c.id,c.reward_id,c.user_id,r.title FROM ark_reward_claims c JOIN ark_rewards r ON r.id=c.reward_id AND r.guild_id=c.guild_id WHERE c.guild_id=$1 AND c.status IN ('coffre_pending','coffre_queued') AND r.kind='manual' ORDER BY random() LIMIT 30",[c.guild]);
 let queued=0,delivered=0;
 for(const row of rows){
  try{
   const response=await fetcher(API,{method:'POST',headers:{Authorization:'Bearer '+c.key,'X-Coffre-Season-Key':c.seasonKey,'Content-Type':'application/json'},body:JSON.stringify({guildId:c.guild,discordId:row.user_id,rewardId:Number(row.reward_id),claimId:Number(row.id),title:row.title}),redirect:'error',signal:AbortSignal.timeout(8000)});
   if(!response.ok)continue;
   const d=await response.json();if(!d.ok)continue;
   if(d.status==='delivered'){
    await db.query("UPDATE ark_reward_claims SET status='delivered',delivered_at=NOW() WHERE guild_id=$1 AND id=$2 AND status IN ('coffre_pending','coffre_queued')",[c.guild,row.id]);delivered++;
   }else if(['pending_catalog','in_coffre','awaiting_game_claim','verification_required','reserved'].includes(d.status)){
    await db.query("UPDATE ark_reward_claims SET status='coffre_queued' WHERE guild_id=$1 AND id=$2 AND status='coffre_pending'",[c.guild,row.id]);queued++;
   }
  }catch{/* Retry only the idempotent bridge, never an actual delivery. */}
 }
 return {queued,delivered};
}
function start(db,env=process.env){
 const c=config(env);if(!c)return ()=>{};
 let stopped=false,timer;
 const run=async()=>{if(stopped)return;try{const result=await sync(db,c);if(result.delivered)console.log('CMD COFFRE Season Pass confirmations synchronized:',result.delivered)}catch(e){console.error('CMD COFFRE Season Pass sync:',e.code||e.name)}finally{if(!stopped){timer=setTimeout(run,20000);timer.unref?.()}}};
 timer=setTimeout(run,1500);timer.unref?.();
 console.log('CMD COFFRE Season Pass bridge ready');
 return ()=>{stopped=true;clearTimeout(timer)};
}
module.exports={start,sync,claimStatus,config};
