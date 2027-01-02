const CACHE='bot-ark-shell-v42-recurring-20270102';
const SHELL=['/','/index.html','/styles.css?v=19','/draft-menu.css?v=10','/ark-premium-3d.css?v=20261018-1','/ark-premium-3d.js?v=20261018-1','/ark-perspective-3d.css?v=20261018-1','/ark-perspective-3d.js?v=20261018-1','/app.js?v=39','/recurring-messages.js?v=1','/recurring-messages.css?v=1','/locales.js?v=23','/icon-192.png?v=11','/icon-512.png?v=11','/apple-touch-icon.png?v=11','/apple-touch-icon-precomposed.png?v=11','/favicon.ico?v=11','/background.webp','/manifest.webmanifest?v=13'];
self.addEventListener('install',e=>e.waitUntil(caches.open(CACHE).then(c=>c.addAll(SHELL)).then(()=>self.skipWaiting())));
self.addEventListener('activate',e=>e.waitUntil(caches.keys().then(keys=>Promise.all(keys.filter(k=>k.startsWith('bot-ark-shell-')&&k!==CACHE).map(k=>caches.delete(k)))).then(()=>self.clients.claim())));
self.addEventListener('message',e=>{if(e.data&&e.data.type==='SKIP_WAITING')self.skipWaiting()});
self.addEventListener('fetch',e=>{
 const u=new URL(e.request.url);
 if(e.request.method!=='GET'||u.origin!==location.origin||u.pathname.startsWith('/api/')||u.pathname==='/health')return;
 e.respondWith(fetch(e.request,{cache:'no-store'}).then(r=>{
   if(r.ok){const clone=r.clone();caches.open(CACHE).then(c=>c.put(e.request,clone))}
   return r;
 }).catch(()=>caches.match(e.request).then(r=>r||(e.request.mode==='navigate'?caches.match('/'):Response.error()))));
});
