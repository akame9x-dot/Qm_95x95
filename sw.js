const V='qm-app-v12', TILES='qm-tiles-v1', MAXT=4000;
const SHELL=['./','index.html','app.js','nap.js','style.css','manifest.webmanifest','qm.json.enc','qm.bin.enc','icon-180.png','icon-192.png','icon-512.png'];
self.addEventListener('install',e=>{e.waitUntil(caches.open(V).then(c=>c.addAll(SHELL).then(()=>Promise.all(['dc.json.enc','dc.bin.enc'].map(u=>c.add(u).catch(()=>{}))))).then(()=>self.skipWaiting()))});
self.addEventListener('activate',e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==V&&k!==TILES).map(k=>caches.delete(k)))).then(()=>self.clients.claim()))});
async function trim(c){const ks=await c.keys();if(ks.length>MAXT)for(const k of ks.slice(0,ks.length-MAXT+300))await c.delete(k)}
self.addEventListener('fetch',e=>{
  const r=e.request; if(r.method!=='GET')return; const u=new URL(r.url);
  if(u.origin===location.origin){
    e.respondWith(caches.match(r,{ignoreSearch:true}).then(h=>{
      const net=fetch(r).then(res=>{if(res.ok)caches.open(V).then(c=>c.put(r,res.clone()));return res}).catch(()=>h);
      return h||net;
    }));
    return;
  }
  // ô bản đồ: ưu tiên bộ nhớ đệm, bổ sung khi có mạng
  if(/tile|MapServer|wmts/i.test(r.url)){
    e.respondWith(caches.open(TILES).then(async c=>{
      const h=await c.match(r); if(h)return h;
      try{const res=await fetch(r); if(res.ok||res.type==='opaque'){c.put(r,res.clone()).then(()=>{if(Math.random()<.02)trim(c)})} return res}
      catch(err){return new Response('',{status:504})}
    }));
  }
});
