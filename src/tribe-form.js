const {randomUUID}=require('node:crypto');
const MAPS=['ASTRAEOS','RAGNAROK','DRAGONTOPIA'];
const LABELS=['Astraeos — Base / Avant-poste','Ragnarok — Base / Avant-poste','Dragontopia — Base / Avant-poste'];
const drafts=new Map();
const error=m=>{throw Error('Formulaire : '+m)};
function pair(s){s=s.trim();if(s==='-')return [null,null];const m=s.match(/^([0-9]{1,3}(?:[.,][0-9]+)?)\s*\/\s*([0-9]{1,3}(?:[.,][0-9]+)?)$/);if(!m)error('coordonnées au format 45.5 / 70.2.');const n=m.slice(1).map(x=>Number(x.replace(',','.')));if(n.some(x=>x<0||x>100))error('coordonnées entre 0 et 100.');return n}
function location(text,map){text=text.trim();if(!text)return null;const out={map};for(const line of text.split('\n').map(s=>s.trim()).filter(Boolean)){const m=line.match(/^(base(?: principale)?|avant[ -]?poste)\s*:\s*(.+)$/i);if(!m)error('écris Base : 45 / 70 ou Avant-poste : 10 / 20.');const k=m[1].toLowerCase().startsWith('base')?'base':'out';if(Object.hasOwn(out,k+'Lat'))error('une seule position '+m[1]+' par carte.');[out[k+'Lat'],out[k+'Lon']]=pair(m[2])}return out}
function playerRows(text,actor){const out=[],seen=new Set();for(const line of text.split('\n').map(x=>x.trim()).filter(Boolean)){const [left,...parts]=line.split('|');const a=left.trim();const id=/^moi$/i.test(a)?actor:a.match(/^<@!?([0-9]{15,22})>$/)?.[1]||(/^\d{15,22}$/.test(a)?a:null);const name=parts.join('|').trim();if(!id||seen.has(id)||name.length>100)error('un joueur par ligne : Moi | Nom en jeu, ou ID Discord | Nom en jeu.');seen.add(id);out.push({discordId:id,playerName:name})}if(out.length>30)error('30 joueurs maximum.');return out}
function field(id,label,placeholder,value='',single=false,required=false){return {type:18,label,component:{type:4,custom_id:id,style:single?1:2,required,max_length:id==='name'?60:id==='about'?1000:160,placeholder,...(value?{value}: {})}}}
function memberSelect(defaults=[]){return {type:18,label:'Ajouter des joueurs Discord',description:'Recherche les membres par leur nom. Laisse vide pour conserver la liste actuelle.',component:{type:5,custom_id:'members',placeholder:'Rechercher et sélectionner des joueurs',min_values:0,max_values:25,required:false,...(defaults.length?{default_values:defaults.map(id=>({id,type:'user'}))}:{})}}}
function open(i,body,attachment,seed=''){const now=Date.now();for(const [id,d] of drafts)if(d.until<now)drafts.delete(id);if(drafts.size>=1000)error('réessaie dans un instant.');const id=randomUUID();const needName=body.op==='create'&&!body.name;drafts.set(id,{actor:i.user.id,guild:i.guildId,body,attachment,needName,until:now+600000});const defaultIds=(body.members||[]).map(x=>x.discordId).filter(x=>/^\d{15,22}$/.test(x)&&x!==i.user.id).slice(0,25);return i.showModal({custom_id:'cmd-market:tribe-form:'+id,title:body.op==='create'?'Créer ma fiche tribu':'Modifier ma fiche tribu',components:[needName?field('name','Nom de ta tribu','Ex. Les Impossibles','',true,true):memberSelect(defaultIds),...MAPS.map((m,n)=>field(m,LABELS[n],'Base : 45 / 70\nAvant-poste : 10 / 20')),field('about','Recrutement et en quelques mots','Oui ou Non (première ligne)\nPrésentation de la tribu')]})}
function read(i){const id=i.customId.split(':').at(-1),d=drafts.get(id);if(!d||d.actor!==i.user.id||d.guild!==i.guildId||d.until<Date.now())error('formulaire expiré, ouvre-le à nouveau.');drafts.delete(id);const b={...d.body};delete b.members;
 if(d.needName){b.name=i.fields.getTextInputValue('name').trim();if(!b.name)error('nom de tribu requis.')}
 else{
  const users=i.fields.getSelectedUsers('members',false);
  if(users?.size){const members=i.fields.getSelectedMembers('members',false);const rows=[];
   for(const u of users.values()){if(u.bot||!members?.has(u.id))error('sélectionne uniquement des joueurs membres de ce serveur.');if(u.id!==i.user.id)rows.push({discordId:u.id,playerName:''})}
   if(rows.length)b.members=rows;
  }
 }
 const locations=MAPS.map(map=>location(i.fields.getTextInputValue(map),map)).filter(Boolean);if(locations.length)b.locations=locations;
 const about=i.fields.getTextInputValue('about').trim();if(about){const [first,...rest]=about.split('\n');if(!/^(oui|non)$/i.test(first.trim()))error('recrutement : Oui ou Non sur la première ligne.');b.recruiting=/^oui$/i.test(first.trim());if(rest.length)b.description=rest.join('\n').trim();}
 return {body:b,attachment:d.attachment};
}
module.exports={open,read,pair,location,playerRows,memberSelect};
