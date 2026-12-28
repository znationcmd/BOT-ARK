'use strict';
const {createHash}=require('node:crypto');
const hash=value=>createHash('sha256').update(value).digest('hex');
const normalize=value=>String(value).trim().replace(/\s+/g,' ');
// Unreal logs commonly use [YYYY.MM.DD-HH.MM.SS:mmm].
// Also accept ISO-style dates; retain the fractional time when present.
function logTimestamp(line){
 const m=String(line).match(/(?:^|[\s\[])((?:19|20)\d{2})[./-](\d{2})[./-](\d{2})[T_\s-](\d{2})[.:](\d{2})[.:](\d{2})(?:[.:,](\d{1,6}))?/);
 if(!m)return null;
 return m.slice(1,4).join('-')+'T'+m.slice(4,7).join(':')+(m[7]?'.'+m[7].padEnd(3,'0'):'');
}
function compatible(a,b){
 if(!a||!b)return true;
 return a===b||((!a.includes('.')||!b.includes('.'))&&a.slice(0,19)===b.slice(0,19));
}
let tableReady;
function init(db){
 if(!tableReady)tableReady=db.query('CREATE TABLE IF NOT EXISTS ark_admin_log_deliveries (event_key text PRIMARY KEY, created_at timestamptz NOT NULL DEFAULT now())').catch(e=>{tableReady=null;throw e;});
 return tableReady;
}
// One instance per service per poll; match occurrences across files, never
// suppress repeated commands in the same file solely because their text matches.
function createAdminDeduper(db,serviceId){
 const seen=new Map(),counts=new Map();
 return {
  async claim(file,line,kind,value){
   const event=hash(JSON.stringify([kind,normalize(value)]));
   const stamp=logTimestamp(line);
   const countKey=JSON.stringify([file,event,stamp]);
   const ordinal=(counts.get(countKey)||0)+1;
   counts.set(countKey,ordinal);
   const records=seen.get(event)||[];
   const duplicate=records.some(r=>r.file!==file&&r.ordinal===ordinal&&compatible(r.stamp,stamp));
   records.push({file,stamp,ordinal});
   seen.set(event,records);
   if(duplicate)return false;
   // A dated event can also be replayed by another poll or process. The
   // database claim is atomic across deployments; it contains hashes only.
   if(!stamp)return true;
   await init(db);
   const key=hash(JSON.stringify([serviceId,event,stamp,ordinal]));
   const row=await db.one('INSERT INTO ark_admin_log_deliveries(event_key) VALUES($1) ON CONFLICT DO NOTHING RETURNING event_key',[key]);
   return Boolean(row);
  }
 };
}
module.exports={createAdminDeduper,logTimestamp};
