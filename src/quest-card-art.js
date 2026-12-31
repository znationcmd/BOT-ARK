'use strict';
const sharp=require('sharp'),path=require('node:path'),crypto=require('node:crypto');
const W=1100,H=318,ART=355;
const themes={ASTRAEOS:{base:'#231335',accent:'#cf8aff',name:'ASTRAEOS'},RAGNAROK:{base:'#341213',accent:'#ff8c65',name:'RAGNAROK'},DRAGONTOPIA:{base:'#0a302c',accent:'#68eace',name:'DRAGONTOPIA'}};
function bannerPath(map){if(!Object.hasOwn(themes,map))throw Error('invalid_map');return path.join(__dirname,'../public/quest-art/'+map.toLowerCase()+'.webp');}
function plain(v){return String(v??'').replace(/\\([\\*_~\x60|<>])/g,'$1').replace(/[\x00-\x1f\x7f]/g,' ').trim();}
function xml(v){return plain(v).replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&apos;'}[c]));}
function wrap(v,limit,lines){const rest=Array.from(plain(v)),out=[];while(rest.length&&out.length<lines){if(rest.length<=limit){out.push(rest.splice(0).join(''));break;}if(out.length===lines-1){out.push(rest.splice(0,limit-1).join('')+'…');break;}let n=rest.slice(0,limit+1).lastIndexOf(' ');if(n<limit/2)n=limit;out.push(rest.splice(0,n).join(''));if(rest[0]===' ')rest.shift();}return out;}
const paths={
 kill:'M-40 29 L-8 -40 L1 -7 L32 -36 L21 1 L45 -12 L18 37 L0 21 L-20 45 Z',
 tame:'M-40 5 C-55 -42 50 -50 44 0 C37 32 -21 36 -29 4 C-38 -19 20 -29 24 -4 C26 12 4 22 -6 15 M-16 29 L-40 48',
 harvest:'M-38 -26 Q0 -57 38 -26 M0 -32 L0 43 M-6 -25 L6 -25',
 collect:'M-43 -17 L43 -17 L43 33 L-43 33 Z M-43 -17 L-30 -38 L30 -38 L43 -17 M-12 -17 L-12 9 L12 9 L12 -17',
 breed:'M0 -46 C-28 -29 -43 4 -31 26 C-17 52 17 52 31 26 C43 4 28 -29 0 -46 Z M-12 13 L0 1 L12 13',
 level:'M-40 35 L0 -40 L40 35 M-25 8 L0 -10 L25 8 M-11 21 L11 21',
 quests:'M-35 -37 L28 -37 Q46 -37 39 -19 L31 -2 L31 37 L-26 37 Q-47 37 -41 18 L-35 3 Z M-18 -14 L19 -14 M-18 2 L19 2 M-18 18 L12 18',
 osd:'M0 -43 L42 -23 L33 17 Q18 39 0 46 Q-18 39 -33 17 L-42 -23 Z M0 -25 L0 28 M-19 -1 L19 -1',
 node:'M0 -48 L26 -13 L15 36 L0 46 L-23 13 Z M0 -48 L0 46 M-23 13 L26 -13',
 craft:'M-35 -29 L5 -42 L37 -8 L23 6 L-1 -14 L-34 25 L-48 12 Z',
 reach:'M0 -45 L13 -13 L45 0 L13 13 L0 45 L-13 13 L-45 0 L-13 -13 Z M0 -20 L9 0 L0 20 L-9 0 Z',
 secret:'M-24 -8 L-24 -23 Q-24 -47 0 -47 Q24 -47 24 -23 L24 -8 M-36 -8 L36 -8 L36 40 L-36 40 Z M0 7 L0 26',
 quest:'M0 -47 L42 -23 L42 23 L0 47 L-42 23 L-42 -23 Z M0 -28 L0 28 M-24 0 L24 0'
};
const meta=new Map();
async function crop(map,seed){let m=meta.get(map);if(!m){m=await sharp(bannerPath(map)).metadata();meta.set(map,m);}
 const a=Number.parseInt(seed.slice(0,4),16)||0,b=Number.parseInt(seed.slice(4,8),16)||0;
 const iw=Math.max(1,Math.floor(m.width*.30)),ih=Math.max(1,Math.floor(m.height*.31));
 const x=a%Math.max(1,m.width-iw+1),y=b%2?Math.max(0,m.height-ih):0;
 return sharp(bannerPath(map)).extract({left:x,top:y,width:iw,height:ih}).resize(ART,H,{fit:'cover'}).modulate({brightness:.78,saturation:1.04}).removeAlpha().raw().toBuffer({resolveWithObject:true});}
function overlay(map,q){
 const t=themes[map],hash=q.seed||'000000000000',v=parseInt(hash.slice(0,4),16)||0;
 const accent=t.accent,angle=(v%40)-20,form=paths[q.objective]||paths.quest;
 const title=wrap(q.title,32,2),obj=wrap(q.objectives?.join(' · ')||q.description||'Informations disponibles dans le journal en jeu.',58,2);
 const reward=wrap(q.reward||'À consulter en jeu',61,1);
 const titleSize=Math.min(title.length>1?34:38,Math.floor(675/(Math.max(1,...title.map(l=>Array.from(l).length))*.70)));
 const txt=(x,y,s,size=22,fill='#f4ead6',weight=500,extra='')=>'<text x="'+x+'" y="'+y+'" font-size="'+size+'" fill="'+fill+'" font-weight="'+weight+'" '+extra+'>'+xml(s)+'</text>';
 const stars=Array.from({length:12},(_,i)=>{let a=(i*30+(v%19))*Math.PI/180,r=80+(v>>(i%8))%42;return '<circle cx="'+(177+Math.sin(a)*r)+'" cy="'+(157+Math.cos(a)*r)+'" r="'+(i%3+1)+'" fill="'+accent+'" opacity=".65"/>';}).join('');
 return '<svg xmlns="http://www.w3.org/2000/svg" width="'+W+'" height="'+H+'" viewBox="0 0 '+W+' '+H+'"><defs>'+
 '<linearGradient id="panel" x1="0" x2="1" y1="0" y2="1"><stop stop-color="'+t.base+'"/><stop offset="1" stop-color="#10121b"/></linearGradient>'+
 '<linearGradient id="shade"><stop stop-color="#080c12" stop-opacity=".12"/><stop offset="1" stop-color="#080c12" stop-opacity=".88"/></linearGradient>'+
 '<linearGradient id="gold"><stop stop-color="#9b6829"/><stop offset=".50" stop-color="#ffe4a0"/><stop offset="1" stop-color="#9d6830"/></linearGradient></defs>'+
 '<g font-family="DejaVu Sans, sans-serif"><rect x="'+ART+'" width="'+(W-ART)+'" height="'+H+'" fill="url(#panel)"/><rect width="'+ART+'" height="'+H+'" fill="url(#shade)"/>'+
 '<path d="M'+(ART-25)+' 0 L'+(ART+16)+' 0 L'+(ART+16)+' '+H+' L'+(ART-25)+' '+H+' Z" fill="'+t.base+'" opacity=".88"/>'+
 '<circle cx="177" cy="157" r="95" fill="#12131d" fill-opacity=".72" stroke="url(#gold)" stroke-width="5"/><circle cx="177" cy="157" r="82" fill="none" stroke="'+accent+'" stroke-width="2" stroke-dasharray="'+(6+v%14)+' 9"/>'+
 stars+'<g transform="translate(177 157) rotate('+angle+')"><path d="'+form+'" fill="none" stroke="#fce2a3" stroke-width="7" stroke-linecap="round" stroke-linejoin="round"/></g>'+
 txt(177,285,'QUÊTE '+String(q.ordinal).padStart(3,'0'),20,'#ffdea0',700,'text-anchor="middle"')+
 txt(388,36,t.name+'  •  '+q.type.toUpperCase()+'  ·  '+plain(q.category).slice(0,40),17,accent,700)+
 title.map((line,i)=>txt(388,83+i*39,line,titleSize,'#ffe7ac',700)).join('')+
 txt(388,170,'OBJECTIF',17,accent,700)+obj.map((line,i)=>txt(388,198+i*25,line,21)).join('')+
 txt(388,256,'RÉCOMPENSE',16,accent,700)+reward.map(line=>txt(388,282,line,20)).join('')+
 '<path d="M0 5H'+W+' M0 '+(H-5)+'H'+W+'" stroke="url(#gold)" stroke-width="3"/>'+
 '<path d="M8 32V8H32 M'+(W-32)+' 8H'+(W-8)+'V32 M8 '+(H-32)+'V'+(H-8)+'H32 M'+(W-32)+' '+(H-8)+'H'+(W-8)+'V'+(H-32)+'" fill="none" stroke="#f7cf80" stroke-width="3"/>'+
 '<rect x="'+(W-314)+'" y="296" width="302" height="18" rx="8" fill="#080b12" fill-opacity=".85"/>'+txt(W-23,310,plain(q.status).slice(0,36),13,'#fff0c8',600,'text-anchor="end"')+
 '</g></svg>';
}
async function cardLayers(map,q,top=0){
 const seed=q.seed||crypto.createHash('sha256').update(String(q.ordinal)).digest('hex').slice(0,12);
 const bg=await crop(map,seed);
 return [{input:bg.data,raw:{width:bg.info.width,height:bg.info.height,channels:bg.info.channels},left:0,top},{input:Buffer.from(overlay(map,{...q,seed})),left:0,top}];
}
async function renderCard(map,q){
 return sharp({create:{width:W,height:H,channels:3,background:themes[map].base}}).composite(await cardLayers(map,q)).webp({quality:82,effort:2}).toBuffer();
}
async function renderSheet(map,quests){
 if(!quests.length||quests.length>3)throw Error('invalid_group');
 // A single final encoding, not one encode/decode for each individual card.
 const layers=[];for(let i=0;i<quests.length;i++)layers.push(...await cardLayers(map,quests[i],i*(H+10)));
 return sharp({create:{width:W,height:quests.length*H+(quests.length-1)*10,channels:3,background:'#080a10'}}).composite(layers).webp({quality:82,effort:2}).toBuffer();
}
module.exports={bannerPath,renderCard,renderSheet};
