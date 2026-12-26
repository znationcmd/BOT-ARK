const {randomInt}=require('node:crypto');
const {request}=require('./inventory');

function linker(env=process.env,call=request,now=Date.now){
  const pending=new Map(), cooldown=new Map();
  const disabled='Liaison indisponible sur ce serveur Discord.';
  const failure='Vérification impossible. Vérifie ta carte et ton nom dans la liste des joueurs, puis réessaie dans une minute.';
  return async function link(db,g,user,options){
    if(!env.RCON_GUILD_ID || env.RCON_GUILD_ID!==g) return disabled;
    const time=now();
    for(const [id,p] of pending) if(p.until<=time) pending.delete(id);
    for(const [id,t] of cooldown) if(t<=time) cooldown.delete(id);
    if(options.code!==undefined){
      const p=pending.get(user);
      if(!p) return 'Demande expirée. Relance /lier.';
      if(p.code!==options.code){
        if(--p.attempts===0) pending.delete(user);
        return 'Code incorrect ou expiré.';
      }
      pending.delete(user);
      try {
        const row=await db.one(
          'UPDATE ark_members SET game_id=$3,platform=$4,verified=true WHERE guild_id=$1 AND user_id=$2 AND NOT verified AND NOT EXISTS (SELECT 1 FROM ark_members WHERE guild_id=$1 AND verified AND lower(game_id)=$3) RETURNING user_id',
          [g,user,p.eos,p.platform]);
        if(row) return 'Personnage ARK associé à Discord. Utilise /pass pour voir tes récompenses.';
      } catch(e){if(e.code!=='23505') throw e}
      return 'Compte déjà lié. Contacte le staff pour un changement.';
    }
    const {map,platform,name}=options;
    if(!['DRAGONTOPIA','ASTRAEOS','RAGNAROK'].includes(map) || !['PC','Xbox','PlayStation'].includes(platform) || !name?.trim()) return failure;
    const key='RCON_'+map+'_';
    const server={host:env[key+'HOST'],port:Number(env[key+'PORT']),password:env[key+'PASSWORD']||env.RCON_PASSWORD};
    if(!server.host || !server.port || !server.password) return disabled;
    if(cooldown.has(user)) return 'Attends une minute avant une autre demande.';
    cooldown.set(user,time+60000);
    const m=await db.one('SELECT verified FROM ark_members WHERE guild_id=$1 AND user_id=$2',[g,user]);
    if(m?.verified) return 'Ton compte est déjà lié.';
    try {
      const list=await call(server,'ListPlayers');
      const matches=list.split(/\r?\n/).map(line=>line.match(/^\s*\d+\.\s+(.+),\s*([0-9a-f]{32})\s*$/i))
        .filter(x=>x && x[1].trim().toLowerCase()===name.trim().toLowerCase());
      if(matches.length!==1) return failure;
      const eos=matches[0][2].toLowerCase();
      if(cooldown.has(eos)) return failure;
      cooldown.set(eos,time+60000);
      const code=String(randomInt(10000000,100000000));
      const reply=await call(server,'ServerChatTo '+eos+' Valhalla Discord '+user+' - /confirmerark '+code+' - Ne partage jamais ce code. Ignore si tu ne l as pas demande.');
      if(/error|unknown|not found|failed|invalid|unrecognized/i.test(reply)) return failure;
      pending.set(user,{eos,platform,code,until:now()+300000,attempts:3});
      return 'Regarde tes messages en jeu. Entre le code reçu avec /confirmerark sur Discord dans les 5 minutes. Ne le partage pas.';
    }catch{return failure}
  };
}
module.exports={linker,link:linker()};
