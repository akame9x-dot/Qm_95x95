const V='qm-app-v20', TILES='qm-tiles-v2', MAXT=6000;
const CORE=['./','index.html','app.js','nap.js','zoom.js','sat.js','style.css','manifest.webmanifest','icon-180.png','icon-192.png','icon-512.png'];
const DATA=['qm.json.enc','qm.bin.enc','dc.json.enc','dc.bin.enc'];
const NOCACHE=/(^|\.)(api\.mapbox\.com|api\.maptiler\.com)$/i;
self.addEventListener('install',e=>{
  e.waitUntil(caches.open(V).then(c=>Promise.all([...CORE,...DATA].map(u=>c.add(u).catch(()=>{})))).then(()=>self.skipWaiting()));
});
self.addEventListener('activate',e=>{
  e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V&&k!==TILES).map(k=>caches.delete(k)))).then(()=>self.clients.claim()));
});
async function trim(c){const ks=await c.keys();if(ks.length>MAXT)for(const k of ks.slice(0,ks.length-MAXT+300))await c.delete(k)}
function tileHandler(r){
  return caches.open(TILES).then(async c=>{
    const h=await c.match(r); if(h)return h;
    try{const res=await fetch(r); if(res.ok||res.type==='opaque'){c.put(r,res.clone()).then(()=>{if(Math.random()<.02)trim(c)})} return res}
    catch(err){return new Response('',{status:504})}
  });
}
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET')return; const u=new URL(r.url);
  if(NOCACHE.test(u.hostname))return;                                   // Mapbox, MapTiler: không lưu tạm
  if(u.origin===location.origin){
    if(/\/\d+\/\d+\/\d+\.(jpe?g|png|webp)$/i.test(u.pathname)){ e.respondWith(tileHandler(r)); return; }   // ảnh bình đồ tự tải lên
    if(/\.enc$/i.test(u.pathname)){
      e.respondWith(caches.match(r,{ignoreSearch:true}).then(h=>{
        const net=fetch(r).then(res=>{if(res.ok){const cl=res.clone();caches.open(V).then(c=>c.put(r,cl))}return res}).catch(()=>h);
        return h||net;
      }));
      return;
    }
    e.respondWith((()=>{
      const net=fetch(r).then(res=>{if(res.ok){const cl=res.clone();caches.open(V).then(c=>c.put(r,cl))}return res});
      const timeout=new Promise((_,rej)=>setTimeout(rej,4000));
      return Promise.race([net,timeout]).catch(()=>caches.match(r,{ignoreSearch:true}).then(h=>h||caches.match('index.html')).then(h=>h||net));
    })());
    return;
  }
  if(/tile|MapServer|wmts/i.test(r.url)) e.respondWith(tileHandler(r));
});
