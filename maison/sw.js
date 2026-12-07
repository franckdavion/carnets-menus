// Mise à jour iPhone : chaque ouverture de l'icône prend la page sur le réseau.
// Pas de cache HTML (c'était la page blanche). Les scripts gardent leur ?v=.
const BUILD = "20261206e42reload";
self.addEventListener("install", event => {
  event.waitUntil(self.skipWaiting());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(k => /carnet-archive-maison|carnet-v/i.test(k)).map(k => caches.delete(k)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  if (event.request.method !== "GET") return;
  const u = new URL(event.request.url);
  if (u.origin !== self.location.origin) return;
  const path = u.pathname;
  const html = event.request.mode === "navigate"
    || path === "/maison" || path === "/maison/" || /\/maison\/index\.html$/.test(path);
  const fresh = html || path === "/maison/sw.js" || path === "/maison/build.txt";
  if (!fresh) return;
  event.respondWith(fetch(event.request, { cache: "no-store" }).catch(() => fetch(event.request)));
});
