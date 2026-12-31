'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const q=require('../src/serenity-quests');
test('read only documented ini section and hide secret information',()=>{
 const f=q.parseIni('\uFEFF[ServerSettings]\nServerAdminPassword=SECRET\nQuest1=Id=x|Title=Not a quest\n[SerenityQuestSystem]\nLockedQuests=Hide\nQuest1=Id=a|Title=Metal|Obj=Harvest|Target=PrimalItemResource_Metal|Count=50|Reward=XP:500|CompletionMessage=SECRET\nQuest2=Id=b|Title=Secret|Hidden=1|Reward=XP:20\nQuest3=Id=c|Title=Inactive|Status=Inactive\nQuest4=Id=d|Title=Chapter|Requires=a\nQuest5=Id=e|Title=Temple|Obj=Reach|Target=45,62,50,Temple|HideReward=1|Reward=Item:Secret:1\n[Other]\nQuest6=Id=y|Title=Other');
 assert.equal(f.total,5);assert.equal(f.quests.length,2);
 assert.equal(f.quests[0].reward,'500 XP');assert.match(f.quests[0].objectives[0],/50/);
 assert.equal(f.quests[1].reward,'Récompenses masquées par le mod');assert.doesNotMatch(JSON.stringify(f),/SECRET|45,62|Secret|Inactive|Chapter/);
});
test('one button per map',()=>{for(const m of ['ASTRAEOS','RAGNAROK','DRAGONTOPIA']){const p=q.panel(m);assert.equal(p.components[0].components.length,1);assert.equal(p.components[0].components[0].custom_id,'ark-native-quests:'+m);}});
