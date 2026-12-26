const test=require('node:test'),assert=require('node:assert/strict'),form=require('../src/tribe-form');
test('map fields parse decimal comma and distinguish base from outpost',()=>{assert.deepEqual(form.location('Base : 45,5 / 70\nAvant-poste : 11 / 22','ASTRAEOS'),{map:'ASTRAEOS',baseLat:45.5,baseLon:70,outLat:11,outLon:22});assert.deepEqual(form.location('Avant-poste : -','RAGNAROK'),{map:'RAGNAROK',outLat:null,outLon:null});assert.throws(()=>form.location('Base : 101 / 20','ASTRAEOS'));assert.equal(form.location('','DRAGONTOPIA'),null)});
test('player rows distinguish real Discord IDs and names',()=>{const id='111111111111111111',other='222222222222222222';assert.deepEqual(form.playerRows('Moi | Ghost\n<@'+other+'> | Mimi',id),[{discordId:id,playerName:'Ghost'},{discordId:other,playerName:'Mimi'}]);assert.throws(()=>form.playerRows('Mimi',id))});

test('native member selector uses Discord user component, keeps coordinates and rejects nonmembers',async()=>{
 const actor='111111111111111111',other='222222222222222222',guild='333333333333333333';let modal;
 const i={user:{id:actor},guildId:guild,showModal:async p=>{modal=p}};
 await form.open(i,{op:'edit',id:'existing'});assert.equal(modal.components.length,5);assert.equal(modal.components[0].type,18);assert.equal(modal.components[0].component.type,5);assert.equal(modal.components[0].component.required,false);
 const fields={getSelectedUsers:()=>new Map([[other,{id:other,bot:false}]]),getSelectedMembers:()=>new Map([[other,{}]]),getTextInputValue:k=>k==='ASTRAEOS'?'Base : 20 / 30':''};
 const result=form.read({...i,customId:modal.custom_id,fields});assert.deepEqual(result.body.members,[{discordId:other,playerName:''}]);assert.equal(result.body.locations[0].baseLat,20);
 await form.open(i,{op:'edit',id:'existing'});assert.throws(()=>form.read({...i,customId:modal.custom_id,fields:{...fields,getSelectedMembers:()=>new Map()}}));
 await form.open(i,{op:'create',map:'ASTRAEOS'});assert.equal(modal.components[0].component.custom_id,'name');assert.equal(form.read({...i,customId:modal.custom_id,fields:{getTextInputValue:k=>k==='name'?'Les Impossibles':''}}).body.name,'Les Impossibles');
});
