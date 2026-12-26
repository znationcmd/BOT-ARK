import test from 'node:test';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdtemp,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createServer} from 'node:net';
import {once} from 'node:events';

test('Coins: concurrent duplicate requests and one-time sync adoption', async (t) => {
  const temp=await mkdtemp(join(tmpdir(),'ark-shop-test-'));
  const socket=createServer();
  socket.listen(0,'127.0.0.1');
  await once(socket,'listening');
  const port=socket.address().port;
  await new Promise(resolve=>socket.close(resolve));
  const child=spawn(process.execPath,[new URL('./server.mjs',import.meta.url).pathname],{
    env:{PATH:process.env.PATH,DATA_DIR:temp,SHOP_KEY:'local-test-only',PORT:String(port)},
    stdio:['ignore','ignore','pipe']
  });
  let errors='';
  child.stderr.on('data',data=>{errors+=data;});
  t.after(async()=>{if(child.exitCode===null){child.kill();await once(child,'exit');}await rm(temp,{recursive:true,force:true});});
  const base='http://127.0.0.1:'+port;
  async function q(path,body) {
    const r=await fetch(base+path,{method:body===undefined?'GET':'POST',headers:{'X-Shop-Key':'local-test-only'},body});
    assert.equal(r.status,200,await r.clone().text());
    return r.text();
  }
  for(let i=0;i<80;i++){try{if(await q('/healthz')==='OK')break;}catch{}await new Promise(r=>setTimeout(r,25));}
  assert.match(await q('/ping'),/^OK\|shopauctions\|8\|/);
  assert.match(await q('/coins/sync','test-a|Tester|0|Astraeos'),/^OK\|0\|/);
  const responses=await Promise.all(Array.from({length:200},(_,i)=>q('/coins/delta','test-a|Tester|5|Test|test-a-'+i%100)));
  assert.ok(responses.every(r=>r.startsWith('OK|')),errors);
  assert.equal((await q('/coins?player=test-a')).split('|')[1],'500');
  assert.match(await q('/coins/sync','test-a|Tester|0|Astraeos'),/^OK\|500\|/);
  assert.match(await q('/coins/delta','test-b|Tester2|100|Start|test-b-1'),/^OK\|100/);
  assert.match(await q('/coins/sync','test-b|Tester2|500|RagnarokWP'),/^OK\|500\|/);
  assert.match(await q('/coins/sync','test-b|Tester2|999|RagnarokWP'),/^OK\|500\|/);
  assert.match(await q('/coins/delta','test-b|Tester2|-501|Test|test-b-2'),/^ERR\|NOCOINS\|500/);
  assert.equal((await q('/coins?player=test-b')).split('|')[1],'500');
  // The game can send a stale cloud zero after a successful start reward booking.
  assert.match(await q('/coins/delta','test-c|Tester3|500|Start|test-c-reward'),/^OK\|500/);
  assert.match(await q('/coins/sync','test-c|Tester3|0|Dragontopia'),/^OK\|500\|/);
  assert.match(await q('/coins/delta','test-c|Tester3|500|Start|test-c-reward'),/^OK\|500/);
  assert.equal((await q('/coins?player=test-c')).split('|')[1],'500');
  assert.match(await q('/online','Dragontopia|test-c|1|0||0'),/^OK\|/);
});
