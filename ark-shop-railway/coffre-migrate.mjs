import {DatabaseSync,backup} from 'node:sqlite';
import {join} from 'node:path';
import {existsSync,mkdirSync} from 'node:fs';
export async function migrateCoffre(db,dir){
 const old=join(dir,'shop.sqlite');
 if(!existsSync(old))throw Error('Missing historical database');
 const tables=['cmd_coffre_gifts','cmd_coffre_claims','cmd_coffre_mail','cmd_coffre_events','cmd_coffre_program_awards','cmd_coffre_map_xp','cmd_coffre_season_imports','cmd_coffre_advent_recovery','cmd_coffre_season_catalog','cmd_portal_verified_links','discord_links','mailbox'];
 const q=s=>'"'+s.replaceAll('"','""')+'"';
 db.exec('CREATE TABLE IF NOT EXISTS cmd_coffre_restore_marker(id INTEGER PRIMARY KEY)');
 if(db.prepare('SELECT id FROM cmd_coffre_restore_marker WHERE id=1').get())return;
 const folder=join(dir,'coffre-backups');mkdirSync(folder,{recursive:true,mode:0o700});
 const dst=join(folder,'pre-restore-active-'+Date.now()+'.sqlite');
 await backup(db,dst);
 const check=new DatabaseSync(dst,{readOnly:true});try{if(check.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Backup integrity failure');}finally{check.close();}
 const source=new DatabaseSync(old,{readOnly:true});
 try{
 source.exec('BEGIN');
 if(source.prepare('PRAGMA quick_check').get().quick_check!=='ok')throw Error('Source integrity failure');
 db.exec('BEGIN IMMEDIATE');
 try{
 const activeIds=new Set(db.prepare('SELECT player FROM accounts').all().map(r=>r.player));
 for(const r of source.prepare('SELECT player FROM accounts').all())if(!activeIds.has(r.player))throw Error('Account mismatch');
 for(const name of tables){
 const schema=source.prepare("SELECT sql FROM sqlite_master WHERE type='table' AND name=?").get(name);
 if(!schema?.sql)throw Error('Missing source table '+name);
 if(!db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?").get(name))db.exec(schema.sql);
 if(db.prepare('SELECT COUNT(*) n FROM '+q(name)).get().n!==0)throw Error('Nonempty destination '+name);
 const cols=source.prepare('PRAGMA table_info('+q(name)+')').all().map(x=>x.name);
 const dest=db.prepare('PRAGMA table_info('+q(name)+')').all().map(x=>x.name);
 if(cols.length!==dest.length||cols.some(c=>!dest.includes(c)))throw Error('Schema mismatch '+name);
 const list=cols.map(q).join(',');
 const insert=db.prepare('INSERT INTO '+q(name)+'('+list+') VALUES('+cols.map(()=>'?').join(',')+')');
 for(const row of source.prepare('SELECT '+list+' FROM '+q(name)).iterate())insert.run(...cols.map(c=>row[c]));
 }
 db.exec('CREATE TABLE IF NOT EXISTS cmd_coffre_discord_cursor(id INTEGER PRIMARY KEY,last_event INTEGER NOT NULL)');
 db.exec('INSERT INTO cmd_coffre_discord_cursor VALUES(1,(SELECT COALESCE(MAX(id),0) FROM cmd_coffre_events)) ON CONFLICT(id) DO UPDATE SET last_event=excluded.last_event');
 if(db.prepare('PRAGMA foreign_key_check').all().length)throw Error('Foreign key mismatch');
 db.exec('INSERT INTO cmd_coffre_restore_marker VALUES(1); COMMIT');
 console.log('CMD COFFRE historical migration committed');
 }catch(e){db.exec('ROLLBACK');throw e;}
 }finally{source.close();}
}
