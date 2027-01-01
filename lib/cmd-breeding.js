'use strict';
// Mendelian inheritance for ASA breeding. Mutation odds are deliberately not inferred from server settings.
function inheritance({mother,father,higherChance=0.55}){
 if(!mother||!father||!Number.isFinite(higherChance)||higherChance<0||higherChance>1)throw Error('Invalid parents or probability');
 const keys=Object.keys(mother);if(!keys.length||keys.length!==Object.keys(father).length)throw Error('Matching stat sets required');
 return keys.map(stat=>{const a=mother[stat],b=father[stat];if(!Object.hasOwn(father,stat)||!Number.isSafeInteger(a)||!Number.isSafeInteger(b)||a<0||b<0)throw Error('Invalid inherited stat points');return {stat,high:Math.max(a,b),low:Math.min(a,b),highProbability:a===b?1:higherChance};});
}
function targetProbability(stats){return stats.reduce((p,s)=>p*s.highProbability,1);}
module.exports={inheritance,targetProbability};
