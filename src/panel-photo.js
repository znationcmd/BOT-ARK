const db=require('./db');
async function panelPhoto(channel,id){
 const key='panel_photo:'+id;
 const saved=await db.one('SELECT value FROM ark_system WHERE key=$1',[key]);
 if(saved)return Buffer.from(saved.value,'base64');
 let message=await channel.messages.fetch(id).catch(()=>null);
 if(!message&&channel.guild){
  for(const other of channel.guild.channels.cache.values()){
   if(other.id===channel.id||!other.messages?.fetch)continue;
   message=await other.messages.fetch(id).catch(()=>null);
   if(message)break;
  }
 }
 let attachment=message?.attachments?.first();
 if(!attachment){const recent=await channel.messages.fetch({limit:100});attachment=Array.from(recent.values()).flatMap(m=>Array.from(m.attachments.values())).find(a=>a.id===id);}
 if(!attachment)throw Error('Panel photo not found '+id);
 const r=await fetch(attachment.url,{signal:AbortSignal.timeout(15000)});if(!r.ok)throw Error('Panel photo HTTP '+r.status);
 const bytes=Buffer.from(await r.arrayBuffer());if(bytes.length>10000000)throw Error('Panel photo too large');
 const png=await require('sharp')(bytes).resize({width:1100,withoutEnlargement:true}).png().toBuffer();
 await db.query('INSERT INTO ark_system(key,value) VALUES($1,$2) ON CONFLICT(key) DO NOTHING',[key,png.toString('base64')]);return png;
}
async function decorate(channel,id,payload){const bytes=await panelPhoto(channel,id);payload.embeds[0].image={url:'attachment://panel.png'};payload.files=[{attachment:bytes,name:'panel.png'}];return payload;}
module.exports={decorate};