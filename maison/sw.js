// Mise à jour iPhone : chaque ouverture de l'icône prend la page sur le réseau.
// Pas de cache HTML (c'était la page blanche). Les scripts gardent leur ?v=.
const BUILD = "20261219m61";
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
    || path.endsWith("/maison") || path.endsWith("/maison/") || /\/maison\/index\.html$/.test(path);
  const fresh = html || path.endsWith("/maison/sw.js") || path.endsWith("/maison/build.txt");
  if (!fresh) return;
  event.respondWith(fetch(event.request, { cache: "no-store" }).catch(() => fetch(event.request)));
});

/* Notifications (Web Push). Les adresses sont calculées depuis l'emplacement de l'application : aucun hébergeur en dur. */
function mzScope() { return self.registration.scope; }
function isMaisonClientUrl(href) {
  try {
    const u = new URL(href), s = new URL(mzScope());
    return u.origin === s.origin && u.pathname.startsWith(s.pathname);
  } catch (_) { return false; }
}
// Une adresse reçue hors de Maisonnée est remplacée par l'accueil.
function maisonLaunchUrl(raw) {
  try {
    const u = new URL(String(raw || "./").trim() || "./", mzScope());
    return isMaisonClientUrl(u.href) ? u.href : mzScope();
  } catch (_) { return mzScope(); }
}

self.addEventListener("push", event => {
  let p = {};
  try { p = event.data ? event.data.json() : {}; } catch (_) { p = { body: event.data ? event.data.text() : "" }; }
  const opts = {
    body: String(p.body || "Nouvelle notification").slice(0, 240),
    icon: new URL("icon-192.png", mzScope()).href,
    badge: new URL("icon-192.png", mzScope()).href,
    tag: String(p.tag || "maison"),
    data: { url: maisonLaunchUrl(p.url) }
  };
  if (p.renotify) opts.renotify = true;
  event.waitUntil(self.registration.showNotification(String(p.title || "Maisonnée").slice(0, 100), opts));
});

// app.js relit cette adresse si l'application était fermée.
const MZ_PENDING_NAV = "mz-pending-nav-v1";
async function mzStashPendingNav(url) {
  try {
    const c = await caches.open(MZ_PENDING_NAV);
    await c.put("pending", new Response(JSON.stringify({ url, t: Date.now() }), { headers: { "Content-Type": "application/json" } }));
  } catch (_) {}
}

self.addEventListener("notificationclick", event => {
  event.notification.close();
  event.waitUntil((async () => {
    const url = maisonLaunchUrl(event.notification.data && event.notification.data.url);
    await mzStashPendingNav(url);
    const windows = await clients.matchAll({ type: "window", includeUncontrolled: true });
    const maison = windows.filter(c => typeof c.url === "string" && isMaisonClientUrl(c.url) && !/\/animal\.html/.test(c.url));
    const focused = maison.find(c => c.focused) || maison[0];
    if (focused) {
      try { focused.postMessage({ type: "mz-deeplink", url }); } catch (_) {}
      await focused.focus();
      if (focused.navigate) {
        try { await focused.navigate(url); } catch (_) {}
      }
      return;
    }
    await clients.openWindow(url);
  })());
});
