/* Copie des jeux sur le téléphone : tout est gardé, rien ne dépend de la maison. */
const V = "jeux-1.6.33";
const PRE = ["./", "index.html", "hors.js", "hors-data.js", "manifest.webmanifest", "icon-jeux-180.png", "icon-jeux-512.png"];
self.addEventListener("install", (e) => e.waitUntil(caches.open(V).then((c) => c.addAll(PRE)).then(() => self.skipWaiting())));
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x !== V).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  if (e.request.method !== "GET") return;
  e.respondWith(caches.match(e.request, {ignoreSearch: true}).then((c) => c || fetch(e.request).then((n) => { const k = n.clone(); caches.open(V).then((x) => x.put(e.request, k)); return n; }).catch(() => caches.match("./"))));
});
