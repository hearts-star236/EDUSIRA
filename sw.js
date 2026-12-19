/* EDUSIRA — Service Worker PWA hors ligne/en ligne.
   Les pages sont mises en cache après consultation. Les API et sessions ne sont jamais cachées. */
const VERSION = "edusira-pwa-v3-quiz";
const CACHE_STATIC = `edusira-static-${VERSION}`;
const CACHE_PAGES = `edusira-pages-${VERSION}`;
const PRECACHE = ["/","/index.html","/connexion.html","/inscription.html","/offline.html","/manifest.webmanifest","/style.css","/edusira-motion.css","/script.js","/edusira-motion.js","/logo-edusira.jpeg","/senku-mascotte.png","/mes-quiz-eleve.css","/mes-quiz-eleve.js","/gestion-quiz.css","/gestion-quiz.js"];
function estDynamique(url) {
  return url.pathname.startsWith("/api/") || url.pathname.startsWith("/audio/") || url.pathname === "/deconnexion";
}
self.addEventListener("install", event => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE_STATIC);
    await Promise.all(PRECACHE.map(url => cache.add(url).catch(() => null)));
    await self.skipWaiting();
  })());
});
self.addEventListener("activate", event => {
  event.waitUntil((async () => {
    const keys = await caches.keys();
    await Promise.all(keys.filter(key => key !== CACHE_STATIC && key !== CACHE_PAGES).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});
self.addEventListener("fetch", event => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || estDynamique(url)) return;
  if (req.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(req);
        if (response && response.ok) (await caches.open(CACHE_PAGES)).put(req, response.clone());
        return response;
      } catch {
        const cached = await (await caches.open(CACHE_PAGES)).match(req);
        return cached || await caches.match("/offline.html") || new Response("Hors ligne",{status:503,headers:{"Content-Type":"text/plain; charset=utf-8"}});
      }
    })());
    return;
  }
  event.respondWith((async () => {
    const cache = await caches.open(CACHE_STATIC);
    const cached = await cache.match(req);
    const fresh = fetch(req).then(response => {
      if (response && response.ok) cache.put(req,response.clone());
      return response;
    }).catch(() => null);
    return cached || await fresh || new Response("",{status:504});
  })());
});
self.addEventListener("message", event => { if (event.data === "SKIP_WAITING") self.skipWaiting(); });