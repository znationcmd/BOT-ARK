'use strict';
const db=require('./db'),{request}=require('./inventory'),passes=require('./map-pass');
const maps=['ASTRAEOS','RAGNAROK','DRAGONTOPIA'];
// Credit only consecutive successful observations, never an offline interval.
function start(env=process.env,call=request){
 const g=env.RCON_GUILD_ID;if(!/^\d{15,22}$/.test(g||''))return ()=>{};
 let stopped=false,timer;const previous=new Map();
 async function poll(){for(const map of maps){if(stopped)return;const prefix='RCON_'+map+'_',server={host:env[prefix+'HOST'],port:Number(env[prefix+'PORT']),password:env[prefix+'PASSWORD']||env.RCON_PASSWORD};if(!server.host||!server.port||!server.password){previous.delete(map);continue;}
 try{const raw=await call(server,'ListPlayers');if(typeof raw!=='string'||/error|failed|unknown command/i.test(raw))throw Error('poll failed');const ids=new Set(raw.split(/\r?\n/).map(x=>x.match(/^\s*\d+\.\s+.+,\s*([0-9a-f]{32})\s*$/i)?.[1]?.toLowerCase()).filter(Boolean));const now=Date.now(),slot=Math.floor(now/60000),prev=previous.get(map);previous.set(map,{ids,now,slot});if(!prev||now-prev.now<45000||now-prev.now>90000||slot<=prev.slot)continue;
 for(const id of ids){if(!prev.ids.has(id))continue;const m=await db.one('SELECT user_id FROM ark_members WHERE guild_id=$1 AND verified AND lower(game_id)=$2',[g,id]);if(m){const xp=Math.floor(slot*500/60)-Math.floor((slot-1)*500/60);await passes.earn(g,m.user_id,map,'rcon-minute:'+slot+':'+id,xp,now);await require('./common-pass-xp').earn(g,m.user_id,'play:'+slot+':'+m.user_id,xp,now);}}
 }catch(e){previous.delete(map);console.warn('ARK map XP poll',map,e.code||e.name);}
 }}
 async function run(){try{await poll()}finally{if(!stopped){timer=setTimeout(run,60000);timer.unref?.();}}}timer=setTimeout(run,1000);timer.unref?.();return ()=>{stopped=true;clearTimeout(timer);};
}
module.exports={start};
