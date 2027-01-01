'use strict';
function standings(matches,{guildId,seasonId}){
 if(!guildId||!seasonId)throw new Error('Invalid season');
 const rows=new Map(),seen=new Set();const row=id=>{if(!rows.has(id))rows.set(id,{playerId:id,played:0,wins:0,losses:0,points:0});return rows.get(id)};
 for(const m of matches){if(m.guildId!==guildId||m.seasonId!==seasonId||m.status!=='confirmed'||!m.id||seen.has(m.id))continue;if(!m.winnerId||!m.loserId||m.winnerId===m.loserId)throw new Error('Invalid match');seen.add(m.id);const w=row(m.winnerId),l=row(m.loserId);w.played++;w.wins++;w.points+=3;l.played++;l.losses++;}
 return [...rows.values()].sort((a,b)=>b.points-a.points||b.wins-a.wins||a.losses-b.losses||a.playerId.localeCompare(b.playerId));
}
module.exports={standings};
