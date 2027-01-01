'use strict';
// Estimate mutation outcomes from explicitly supplied, server-specific probabilities.
function mutationProbability({eligibleParents,rolls,probability,offspring=1}){
 if(!Number.isInteger(eligibleParents)||eligibleParents<0||eligibleParents>2||!Number.isSafeInteger(rolls)||rolls<1||rolls>100||!Number.isFinite(probability)||probability<0||probability>1||!Number.isSafeInteger(offspring)||offspring<1)throw Error('Invalid mutation parameters');
 const perRoll=probability*eligibleParents/2;
 const perOffspring=-Math.expm1(rolls*Math.log1p(-perRoll));
 return {perOffspring,atLeastOne:-Math.expm1(offspring*rolls*Math.log1p(-perRoll)),expectedMutatedOffspring:offspring*perOffspring};
}
module.exports={mutationProbability};
