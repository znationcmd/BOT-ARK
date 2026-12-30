'use strict';
const base=['5 breuvages médicinaux','20 viandes cuites','1 torche','1 gourde en polymère','1 pioche en métal'];
const milestones={
 COMMON:['250 lingots de métal','150 cristaux','10 croquettes exceptionnelles','3 Cryopods SCS','100 éléments','500 polymères','10 fondations en métal','1 selle de Rex','250 éléments','1 carabine à canon long'],
 ASTRAEOS:['20 essences Basic Omega','15 essences Beta et 5 Gamma Omega','250 lingots de métal','10 essences Delta et 5 Elite Omega','3 Cryopods SCS','5 essences Alpha et 2 Apex Omega','100 éléments','1 essence Ancient et 1 Endless Omega','10 Cryopods SCS','1 carabine à canon long'],
 RAGNAROK:['3 petites potions XP et 5 pâtes d’endurance Chaos','Forge et atelier Chaos','250 lingots de métal','Lit Chaos et 2 potions XP moyennes','3 Cryopods SCS','Œufs fécondés Ankylosaure Beta et Argentavis Beta','100 éléments','Ensemble volcanique complet · 5 pièces','10 Cryopods SCS','1 carabine à canon long'],
 DRAGONTOPIA:['150 cristaux','250 lingots de métal','10 croquettes exceptionnelles','3 Cryopods SCS','1 selle d’Argentavis','500 polymères','1 selle de Rex','10 Cryopods SCS','250 éléments','1 carabine à canon long']
};
function title(map,level){if(!Object.hasOwn(milestones,map)||!Number.isInteger(level)||level<1||level>100)throw Error('Niveau invalide');return level%10===0?milestones[map][level/10-1]:base[(level-1)%base.length];}
module.exports={title};
