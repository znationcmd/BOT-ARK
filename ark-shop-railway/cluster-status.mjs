import {createConnection} from 'node:net';

const MAPS=[{id:'ASTRAEOS',name:'Astraeos'},{id:'DRAGONTOPIA',name:'Dragontopia'},{id:'RAGNAROK',name:'Ragnarok'}];
const nowSeconds=()=>Math.floor(Date.now()/1000);
const asName=value=>String(value||'').trim().replace(/[\x00-\x1f\x7f|]/g,' ').slice(0,100);
const matches=(server,map)=>{const s=server.toUpperCase().replace(/[^A-Z0-9]+/g,' ');return new RegExp('(^| )'+map.id+'( |$)').test(s);};
const EOS=/^[0-9a-f]{32}$/i;
const LINK_CODE=/^OK\|([ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6})$/;
const PRIVATE_LINK_COMMAND=/^ServerChatTo "[0-9a-f]{32}" CMD EXTINCTION ARK : Code de liaison [ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{6} \(10 min max\)\. Saisis-le sur Mon compte\.$/;
// Permit only fixed read-only checks or a narrowly formatted private link message.
export function rconRequest(server,command='ListPlayers'){
  if(typeof command!=='string'||(!['ListPlayers','ScriptCommand ShopStatus','ScriptCommand ShopSettings show'].includes(command)&&(!PRIVATE_LINK_COMMAND.test(command)||/[\r\n]/.test(command))))return Promise.reject(Error('unsupported command'));
  return new Promise((resolve,reject)=>{
    const socket=createConnection({host:server.host,port:server.port});
    let done=false,authenticated=false,incoming=Buffer.alloc(0);
    const timer=setTimeout(()=>finish(Error('timeout')),8000);
    function finish(error,reply){if(done)return;done=true;clearTimeout(timer);socket.destroy();error?reject(error):resolve(reply);}
    function send(id,type,value){
      const size=Buffer.byteLength(value);const buf=Buffer.alloc(size+14);
      buf.writeInt32LE(size+10);buf.writeInt32LE(id,4);buf.writeInt32LE(type,8);buf.write(value,12,'utf8');socket.write(buf);
    }
    socket.once('error',()=>finish(Error('connection')));
    socket.once('close',()=>finish(Error('closed')));
    socket.once('connect',()=>send(1,3,server.password));
    socket.on('data',chunk=>{
      incoming=Buffer.concat([incoming,chunk]);
      while(incoming.length>=4){
        const size=incoming.readInt32LE(0);if(size<10||size>65536)return finish(Error('invalid frame'));
        if(incoming.length<size+4)return;
        const frame=incoming.subarray(4,size+4);incoming=incoming.subarray(size+4);
        const id=frame.readInt32LE(0),type=frame.readInt32LE(4);
        if(id===-1)return finish(Error('auth'));
        if(!authenticated&&id===1&&type===2){authenticated=true;send(2,2,command);}
        else if(authenticated&&id===2&&type===0)return finish(null,frame.toString('utf8',8,size-2).trim());
      }
    });
  });
}
export function playerIds(reply){
  if(typeof reply!=='string')return null;
  const text=reply.trim();if(/^No Players Connected[.!]?$/i.test(text))return new Set();
  if(!text)return null;
  const lines=text.split(/\r?\n/);const players=new Set();
  for(const line of lines){
    const m=line.match(/^\s*\d+\.\s+.+,\s*([0-9a-f]{32})\s*$/i);
    if(!m)return null;players.add(m[1].toLowerCase());
  }
  return players;
}
export function playerCount(reply){return playerIds(reply)?.size??null;}
export function createClusterStatus({db,env=process.env,call=rconRequest,clock=nowSeconds,logger=console.log}){
  let busy=false,timer,stopped=false,diagnosed=false;
  const maps=MAPS.map(map=>{
    const prefix='RCON_'+map.id+'_';const host=env[prefix+'HOST'],port=Number(env[prefix+'PORT']),password=env[prefix+'PASSWORD']||env.RCON_PASSWORD;
    const configured=!!(host&&Number.isInteger(port)&&port>0&&port<=65535&&password);
    return {...map,configured,server:configured?{host,port,password}:null};
  });
  const deliveryThrottle=new Map();
  const delivering=new Set();
  // Called exclusively after an authenticated game request has produced a real code.
  // Never send to a player by display name, never broadcast, never log secrets.
  async function deliverLinkCode(body,output){
    if(stopped||!Buffer.isBuffer(body)||!Buffer.isBuffer(output))return 'invalid';
    const player=body.toString('utf8').split('|',1)[0].toLowerCase();
    const codeText=output.toString('utf8'),result=codeText.match(LINK_CODE);
    if(!EOS.test(player)||/[\r\n]/.test(player)||!result||result[0]!==codeText)return 'invalid';
    const code=result[1],t=clock();
    for(const [id,entry] of deliveryThrottle)if(t-entry.at>=30)deliveryThrottle.delete(id);
    const previous=deliveryThrottle.get(player);
    if(delivering.has(player)||(previous?.code===code&&t-previous.at<10))return 'throttled';
    if(delivering.size>=16||deliveryThrottle.size>=2048)return 'busy';
    delivering.add(player);deliveryThrottle.set(player,{code,at:t});
    try{
      const observed=await Promise.all(maps.map(async map=>{
        if(!map.configured)return null;
        try{const ids=playerIds(await call(map.server,'ListPlayers'));return ids===null?null:{map,ids};}
        catch{return null;}
      }));
      if(observed.some(x=>x===null)){logger('CMD link private delivery unavailable: map check failed');return 'map_check_failed';}
      const found=observed.filter(x=>x.ids.has(player));
      if(found.length!==1){logger('CMD link private delivery unavailable: '+(found.length?'ambiguous player':'player not online'));return 'player_not_unique';}
      const target=found[0].map;
      if(stopped)return 'stopped';
      try{
        const reply=await call(target.server,`ServerChatTo "${player}" CMD EXTINCTION ARK : Code de liaison ${code} (10 min max). Saisis-le sur Mon compte.`);
        if(typeof reply!=='string'||/error|unknown command|not found|invalid|failed|not connected/i.test(reply)){logger('CMD link private delivery rejected on '+target.id);return 'rejected';}
        logger('CMD link private message sent on '+target.id+' (client display unconfirmed)');
        return 'sent';
      }catch{logger('CMD link private delivery unconfirmed on '+target.id);return 'unconfirmed';}
    }finally{delivering.delete(player);}
  }
  async function init(){
    await db.batch([
      db.prepare('CREATE TABLE IF NOT EXISTS cmd_cluster_rcon(map TEXT PRIMARY KEY, status TEXT NOT NULL, players INTEGER, checked_at INTEGER NOT NULL, last_ok INTEGER)'),
      db.prepare('CREATE TABLE IF NOT EXISTS cmd_cluster_mod(server TEXT PRIMARY KEY, last_contact INTEGER NOT NULL, last_heartbeat INTEGER, last_kind TEXT NOT NULL)')
    ]);
  }
  async function record(path,body,status,output){
    if(status!==200||!Buffer.isBuffer(body)||!String(output).startsWith('OK|'))return;
    if(!['/online','/coins/sync','/adminshop/sync'].includes(path))return;
    const text=body.toString('utf8');
    const name=asName(path==='/online'?text.split('|',1)[0]:path==='/coins/sync'?text.split('|')[3]:text.split('\n',1)[0]);
    if(!name)return;const now=clock();
    await db.prepare(`INSERT INTO cmd_cluster_mod(server,last_contact,last_heartbeat,last_kind) VALUES(?,?,?,?)
      ON CONFLICT(server) DO UPDATE SET last_contact=excluded.last_contact,
      last_heartbeat=COALESCE(excluded.last_heartbeat,cmd_cluster_mod.last_heartbeat),last_kind=excluded.last_kind`).bind(name,now,path==='/online'?now:null,path.slice(1)).run();
  }
  async function poll(){
    if(busy||stopped)return;busy=true;
    try{
      await Promise.all(maps.filter(x=>x.configured).map(async map=>{
        let state='unreachable',count=null;
        try{const reply=await call(map.server,'ListPlayers');count=playerCount(reply);state=count===null?'unrecognized':'reachable';}
        catch{state='unreachable';}
        const t=clock();
        await db.prepare(`INSERT INTO cmd_cluster_rcon(map,status,players,checked_at,last_ok) VALUES(?,?,?,?,?)
          ON CONFLICT(map) DO UPDATE SET status=excluded.status,players=excluded.players,checked_at=excluded.checked_at,
          last_ok=COALESCE(excluded.last_ok,cmd_cluster_rcon.last_ok)`).bind(map.id,state,count,t,state==='reachable'?t:null).run();
        logger('CMD cluster '+map.id+' RCON '+state+(count===null?'':' players='+count));
      }));
      // A single read-only mod diagnostic on startup. Its RCON response is not proof
      // of market connection: that proof comes only from authenticated mod traffic.
      if(!diagnosed){diagnosed=true;Promise.allSettled(maps.filter(x=>x.configured).map(async x=>{for(const command of ['ScriptCommand ShopStatus','ScriptCommand ShopSettings show']){try{const reply=await call(x.server,command);logger('CMD shop diagnostic '+x.id+' '+command+' '+String(reply).replace(/(?:https?:\/\/\S+|(?:key|password|token)\s*[:=]\s*\S+)/gi,'[redacted]').slice(0,1200));}catch{logger('CMD shop diagnostic '+x.id+' failed');}}}));}
    }finally{busy=false;}
  }
  async function snapshot(){
    const t=clock();
    const r=(await db.prepare('SELECT * FROM cmd_cluster_rcon').all()).results;
    const m=(await db.prepare('SELECT * FROM cmd_cluster_mod ORDER BY last_contact DESC LIMIT 50').all()).results;
    const entries=maps.map(map=>{
      const check=r.find(x=>x.map===map.id);
      const fresh=map.configured&&check&&t-Number(check.checked_at)<=150;
      const candidates=m.filter(x=>matches(x.server,map)&&maps.filter(y=>matches(x.server,y)).length===1);
      const recent=candidates[0];
      return {id:map.id,name:map.name,rcon:map.configured?(fresh?check.status:'pending'):'not_configured',
        players:fresh&&check.status==='reachable'?check.players:null,checkedAt:check?.checked_at||null,lastReachable:check?.last_ok||null,
        shop:recent?(t-recent.last_contact<=180?'connected':'stale'):'not_seen',shopServer:recent?.server||null,lastShopContact:recent?.last_contact||null};
    });
    const unmapped=m.filter(x=>maps.filter(y=>matches(x.server,y)).length!==1).map(x=>({server:x.server,lastContact:x.last_contact,shop:t-x.last_contact<=180?'connected':'stale'}));
    return {ok:true,asOf:t,maps:entries,unmapped};
  }
  function start(){if(timer)return;timer=setInterval(()=>poll().catch(()=>logger('CMD cluster poll failed')),60000);timer.unref();poll().catch(()=>logger('CMD cluster initial poll failed'));}
  function stop(){stopped=true;if(timer)clearInterval(timer);}
  return {init,record,poll,snapshot,start,stop,deliverLinkCode};
}