'use strict';
const test=require('node:test'),assert=require('node:assert/strict');
const q=require('../src/serenity-quests'),art=require('../src/quest-card-art');
test('all configured quests, hidden information redacted and 15 per page',()=>{
 const fixture='[SerenityQuestSystem]\nLockedQuests=Hide\n'+Array.from({length:215},(_,i)=>'Quest'+(i+1)+'=Id=q'+i+'|Title=Test '+i+'|Obj=Harvest|Target=Metal|Count=20|Reward=XP:50'+(i===1?'|Hidden=1|CompletionMessage=SECRET':i===2?'|Requires=q1|HideReward=1':i===3?'|Status=Inactive':'')).join('\n');
 const p=q.parseIni(fixture);
 assert.equal(p.catalog.length,215);assert.equal(p.quests.length,212);assert.equal(p.catalog[1].title,'Quête secrète');assert.equal(p.catalog[2].title,'Test 2');assert.equal(p.catalog[2].status,'Prérequis de progression');assert.match(p.catalog[2].reward,/masquées/);assert.equal(p.catalog[3].status,'Désactivée');assert.doesNotMatch(JSON.stringify(p),/SECRET/);
 assert.equal(q.pageOf(p,1).rows.length,15);assert.equal(q.pageOf(p,2).rows[0].ordinal,16);assert.equal(q.pageOf(p,15).rows.length,5);assert.equal(q.pageOf(p,16).page,15);
 assert.equal(q.pagesControl('ASTRAEOS',1,15)[0].components[0].disabled,true);
});
test('banner and one public map button',()=>{for(const m of ['ASTRAEOS','RAGNAROK','DRAGONTOPIA']){const p=q.panel(m);assert.equal(p.flags,32768);assert.equal(p.components[0].components[2].components.length,1);assert.equal(p.files.length,1);}});
test('different illustrated quest cards and three-card sheet',async()=>{const p=q.parseIni('[SerenityQuestSystem]\nQuest1=Id=a|Title=Metal|Obj=Harvest|Target=Metal|Count=20|Reward=XP:20\nQuest2=Id=b|Title=Hunt|Obj=Kill|Target=Rex|Count=2|Reward=XP:30');const [a,b]=await Promise.all(p.catalog.map(r=>art.renderCard('ASTRAEOS',r)));assert.notDeepEqual(a,b);const s=await art.renderSheet('ASTRAEOS',p.catalog);const m=await require('sharp')(s).metadata();assert.equal(m.width,1100);assert.equal(m.height,646);});

test('open page 1, navigate page 2 and close in same public map message',async()=>{
 const fixture='[SerenityQuestSystem]\n'+Array.from({length:16},(_,i)=>'Quest'+(i+1)+'=Id=q'+i+'|Title=Test '+i+'|Obj=Harvest|Target=Metal|Count=20|Reward=XP:50').join('\n');
 await q.refresh(async()=>[{map:'ASTRAEOS',ini:fixture}]);
 const edits=[],acks=[],followups=[];
 const bot={user:{id:'bot'}};
 const message={id:'map-message',author:{id:'bot'},flags:{has:()=>false},components:q.panel('ASTRAEOS').components,edit:async function(payload){edits.push(payload);this.components=payload.components;return this;}};
 const build=id=>({client:bot,message,guildId:'1413520544657313904',channelId:'1520214979838476460',customId:id,isButton:()=>true,deferUpdate:async()=>acks.push(id),followUp:async p=>followups.push(p),reply:async p=>followups.push(p)});
 await q.handle(build('ark-native-quests:ASTRAEOS'));
 const first=edits[1].components[0].components;assert.equal(first[2].components[0].custom_id,'ark-native-quests:ASTRAEOS:close');assert.match(first[3].content,/Page 1\/2/);assert.equal(first[4].components[2].disabled,false);assert.equal(edits[1].files.length,7);assert.equal(edits[0].components[0].components[2].components[0].disabled,true);
 assert.equal(acks.length,1);assert.equal(followups.length,0);
 await q.handle(build('ark-native-quests:ASTRAEOS:2:next'));
 assert.match(edits[3].components[0].components[3].content,/Page 2\/2/);
 assert.equal(edits[3].components[0].components[4].components[2].disabled,true);
 await q.handle(build('ark-native-quests:ASTRAEOS:close'));
 assert.equal(edits[4].components[0].components.length,3);assert.equal(acks.length,3);assert.equal(followups.length,0);
});
