const net = require('node:net');
const maps = ['DRAGONTOPIA', 'ASTRAEOS'];

function request(server, command) {
  return new Promise((resolve, reject) => {
    const socket = net.createConnection({host:server.host,port:server.port});
    const timer = setTimeout(() => finish(Error('timeout')), 8000);
    let incoming = Buffer.alloc(0), authenticated = false;
    function finish(error, reply) {
      clearTimeout(timer);
      socket.destroy();
      if (error) reject(error); else resolve(reply);
    }
    function send(id,type,value) {
      const buf = Buffer.alloc(Buffer.byteLength(value)+14);
      buf.writeInt32LE(buf.length-4);
      buf.writeInt32LE(id,4);
      buf.writeInt32LE(type,8);
      buf.write(value,12);
      socket.write(buf);
    }
    socket.once('error',finish);
    socket.once('close',()=>finish(Error('closed')));
    socket.once('connect',()=>send(1,3,server.password));
    socket.on('data',chunk=>{
      incoming = Buffer.concat([incoming,chunk]);
      while(incoming.length>=4) {
        const size=incoming.readInt32LE();
        if(size<10 || size>65536) return finish(Error('frame'));
        if(incoming.length<size+4) return;
        const frame=incoming.subarray(4,size+4);
        incoming=incoming.subarray(size+4);
        const id=frame.readInt32LE(), type=frame.readInt32LE(4);
        if(id===-1) return finish(Error('auth'));
        if(!authenticated && id===1 && type===2) {
          authenticated=true;
          send(2,2,command);
        } else if(authenticated && id===2 && type===0) {
          return finish(null,frame.toString('utf8',8,size-2).trim());
        }
      }
    });
  });
}

function destination(row, rules, lists) {
  const reward=rules.items?.[row.reward_id];
  const eos=row.game_id.toLowerCase();
  if(!/^[a-f0-9]{32}$/.test(eos) || !reward ||
     typeof reward.path!=='string' || !/^\/[A-Za-z0-9_/-]+\/(PrimalItem[A-Za-z0-9_]+)\.\1$/.test(reward.path) ||
     !Number.isInteger(reward.quantity) || reward.quantity<1 || reward.quantity>30000) return;
  const online=maps.filter(map=>lists[map].split(/\r?\n/).some(line=>{
    const match=line.match(/^\s*\d+\.\s+.+,\s*([a-f0-9]{32})\s*$/i);
    return match && match[1].toLowerCase()===eos;
  }));
  if(online.length!==1) return;
  const map=online[0], player=rules.players?.[eos]?.[map];
  if(typeof player!=='string' || !/^[1-9]\d{0,9}$/.test(player) || Number(player)>4294967295) return;
  return {map, command:'GiveItemToPlayer '+player+' "Blueprint\''+reward.path+'\'" '+reward.quantity+' 0 0'};
}

async function tick(db,servers,rules,call=request) {
  const rows=await db.all(
    "SELECT c.id,c.reward_id,m.game_id FROM ark_reward_claims c "+
    "JOIN ark_members m ON m.guild_id=c.guild_id AND m.user_id=c.user_id "+
    "JOIN ark_rewards r ON r.guild_id=c.guild_id AND r.id=c.reward_id "+
    "WHERE c.guild_id=$1 AND c.status='pending' AND m.verified AND m.game_id IS NOT NULL "+
    "AND r.kind<>'role' AND c.created_at >= $2 ORDER BY c.id",
    [rules.guild,rules.since]);
  if(!rows.length) return;
  const lists={};
  await Promise.all(maps.map(async map=>{
    lists[map]=await call(servers[map],'ListPlayers');
    if(!/^(?:No Players Connected[.!]?|\s*\d+\.\s+.+,\s*[a-f0-9]{32}\s*)$/i.test(lists[map].split(/\r?\n/)[0]) ||
      /[\r\n]/.test(lists[map].trim()) && !lists[map].trim().split(/\r?\n/).every(x=>/^\s*\d+\.\s+.+,\s*[a-f0-9]{32}\s*$/i.test(x))) throw Error('list');
  }));
  for(const row of rows) {
    const target=destination(row,rules,lists);
    if(!target) continue;
    const locked=await db.one("UPDATE ark_reward_claims c SET status='rcon_review' FROM ark_members m WHERE c.id=$1 AND c.guild_id=$2 AND c.status='pending' AND m.guild_id=c.guild_id AND m.user_id=c.user_id AND m.verified AND m.game_id=$3 RETURNING c.id",[row.id,rules.guild,row.game_id]);
    if(!locked) continue;
    console.log('RCON inventaire à contrôler',row.id,target.map);
    await call(servers[target.map],target.command);
    // ASA can return an empty response even on failure. Never retry ambiguous grants.
    break;
  }
}

function start(db,env=process.env) {
  const servers={};
  for(const map of maps) {
    const key='RCON_'+map+'_';
    const host=env[key+'HOST'],port=Number(env[key+'PORT']),password=env[key+'PASSWORD'] || env.RCON_PASSWORD;
    if(!host || !port || !password) return;
    servers[map]={host,port,password};
  }
  let stopped=false,timer;
  async function run(){
    try {
      const rules=JSON.parse(env.RCON_REWARDS_JSON||'{}');
      if(rules.guild && Number.isFinite(Date.parse(rules.since))) await tick(db,servers,rules);
      else if(!timer) await Promise.all(maps.map(async map=>{
        await request(servers[map],'ListPlayers');
        console.log('RCON réponse reçue',map);
      }));
    } catch { console.warn('RCON : vérifier connexion, configuration et envois en attente'); }
    if(!stopped) timer=setTimeout(run,30000);
  }
  run();
  return ()=>{stopped=true; clearTimeout(timer)};
}
module.exports={start,tick,destination,request};
