'use strict';
const db=require('./db');
const tracks=Object.freeze({ASTRAEOS:{days:30,levels:100,xp:1000},RAGNAROK:{days:30,levels:100,xp:1000},DRAGONTOPIA:{days:30,levels:100,xp:1000}});
const epoch=Date.UTC(2026,11,27,0,0,0);
function cycle(map,now=Date.now()){if(!Object.hasOwn(tracks,map))throw Error('invalid map');const t=tracks[map],duration=t.days*86400000,n=Math.max(0,Math.floor((now-epoch)/duration));return {...t,id:n+1,start:epoch+n*duration,end:epoch+(n+1)*duration};}
async function init(){await db.query(`CREATE TABLE IF NOT EXISTS ark_map_pass_progress(guild_id TEXT NOT NULL,user_id TEXT NOT NULL,map TEXT NOT NULL,cycle INTEGER NOT NULL,xp BIGINT NOT NULL DEFAULT 0 CHECK(xp>=0),PRIMARY KEY(guild_id,user_id,map,cycle)); CREATE TABLE IF NOT EXISTS ark_map_pass_events(guild_id TEXT NOT NULL,event_id TEXT NOT NULL,map TEXT NOT NULL,PRIMARY KEY(guild_id,event_id,map));`);}
async function state(g,user,map,now=Date.now()){const c=cycle(map,now);await init();const p=await db.one('SELECT xp FROM ark_map_pass_progress WHERE guild_id=$1 AND user_id=$2 AND map=$3 AND cycle=$4',[g,user,map,c.id]);const xp=Number(p?.xp||0);return {...c,xpTotal:xp,level:Math.min(c.levels,Math.floor(xp/c.xp))};}
// Only call from a trusted, map-verified server event ingestion path.
async function earn(g,user,map,eventId,xp,when=Date.now()){if(!eventId||!Number.isSafeInteger(xp)||xp<=0||xp>100000||!Number.isFinite(when)||when<epoch||when>Date.now()+60000)throw Error('invalid event');const c=cycle(map,when);await init();return db.tx(async()=>{const e=await db.one('INSERT INTO ark_map_pass_events(guild_id,event_id,map) VALUES($1,$2,$3) ON CONFLICT DO NOTHING RETURNING event_id',[g,eventId,map]);if(!e)return false;await db.query('INSERT INTO ark_map_pass_progress(guild_id,user_id,map,cycle,xp) VALUES($1,$2,$3,$4,$5) ON CONFLICT(guild_id,user_id,map,cycle) DO UPDATE SET xp=ark_map_pass_progress.xp+EXCLUDED.xp',[g,user,map,c.id,xp]);return true;});}
module.exports={cycle,state,earn};
