import { DatabaseSync } from 'node:sqlite';
import { createServer } from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import worker from './worker.mjs';

const dataDir=process.env.DATA_DIR||'/data';
fs.mkdirSync(dataDir,{recursive:true});
const db=new DatabaseSync(path.join(dataDir,'shop-auctions.sqlite'));
db.exec('PRAGMA journal_mode=WAL; PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON;');
class D1Statement {
  constructor(sql, params=[]) {this.sql=sql;this.params=params;}
  bind(...params){return new D1Statement(this.sql,params);}
  stmt(){return db.prepare(this.sql);}
  async first(col){const r=this.stmt().get(...this.params)||null;return col&&r?r[col]:r;}
  async all(){const results=this.stmt().all(...this.params);return {results,success:true};}
  async run(){const r=this.stmt().run(...this.params);return {success:true,meta:{changes:Number(r.changes),last_row_id:Number(r.lastInsertRowid)}};}
  async raw(){return this.stmt().all(...this.params).map(x=>Object.values(x));}
}
const DB={prepare(sql){return new D1Statement(sql);},async batch(stmts){db.exec('BEGIN IMMEDIATE');try{const results=[];for(const s of stmts)results.push(await s.run());db.exec('COMMIT');return results;}catch(e){db.exec('ROLLBACK');throw e;}},async exec(sql){db.exec(sql);return {success:true};}};
const env={...process.env,DB};
const port=Number(process.env.PORT||8080);
const server=createServer(async(req,res)=>{
 try{
  if(req.url==='/healthz'){res.writeHead(200,{'content-type':'text/plain'});res.end('OK');return;}
  const chunks=[];for await(const chunk of req){chunks.push(chunk);if(chunks.reduce((n,x)=>n+x.length,0)>5_000_000)throw Error('Request too large');}
  const host=req.headers.host||'localhost';
  const request=new Request('http://'+host+req.url,{method:req.method,headers:req.headers,body:['GET','HEAD'].includes(req.method)?undefined:Buffer.concat(chunks)});
  const response=await worker.fetch(request,env,{waitUntil(p){Promise.resolve(p).catch(console.error);}});
  res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
 }catch(e){console.error(e);res.writeHead(500);res.end('ERR|SERVER|'+String(e.message).slice(0,200));}
});
server.listen(port,'0.0.0.0',()=>console.log('ARK Shop Railway on '+port));
