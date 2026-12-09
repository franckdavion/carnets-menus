const CACHE="carnet-v306";
const FILES=["./","index.html","carnet.css","ingredient-arts.js","ingredient-emojis.js","public-site.js","carnet-outils.js","carnet-calc.js","carnet-corrections.js","maison/cloud-first.js","carnet-ledger.js","carnet-base.js","carnet-agenda.js","carnet-semaine.js","carnet-courses.js","carnet-photos.js","carnet-repas.js","carnet-move.js","carnet-etapes.js","carnet-editeur.js","carnet-partage.js","carnet-copy-watch.js","carnet-cloud.js","manifest.json","icon-180.png","icon-192.png","icon-512.png","maison/espace.js","maison/shared-constants.js","maison/meals-project.js","maison/pont.js","maison/vendor/supabase.min.js","navigation-retour.js"];
self.addEventListener("install",e=>{e.waitUntil(caches.open(CACHE).then(c=>c.addAll(FILES.map(f=>new Request(f,{cache:"reload"})))));self.skipWaiting();});
self.addEventListener("activate",e=>{e.waitUntil(caches.keys().then(ks=>Promise.all(ks.filter(k=>k!==CACHE&&!k.startsWith("carnet-archive")).map(k=>caches.delete(k)))));self.clients.claim();});
self.addEventListener("fetch",e=>{
  if(e.request.method!=="GET")return;
  const u=new URL(e.request.url);
  if(u.origin!==self.location.origin&&!/fonts\.(googleapis|gstatic)\.com$/.test(u.hostname))return;
  if(/\/partage-[^/]+\.json$/.test(u.pathname))return;
  const html=e.request.mode==="navigate"||/\.html$/.test(u.pathname)||u.pathname.endsWith("/")||u.pathname.endsWith("/maison");
  if(html){
    e.respondWith(fetch(e.request,{cache:"no-store"}).catch(()=>caches.match(e.request).then(r=>r||caches.match("index.html"))));
    return;
  }
  e.respondWith((u.origin===self.location.origin?fetch(e.request.url,{cache:"no-cache"}):fetch(e.request)).then(r=>{const c=r.clone();if(r.ok||r.type==="opaque")caches.open(CACHE).then(x=>x.put(e.request,c));return r;})
    .catch(()=>caches.match(e.request)));
});