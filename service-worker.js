/* EDUSIRA — cache prudent : aucune page privée ni réponse API n'est conservée. */
"use strict";

const VERSION = "edusira-pwa-v1";
const SHELL_CACHE = VERSION + "-shell";
const ASSET_CACHE = VERSION + "-assets";
const SHELL_FILES = [
  "/hors-ligne.html",
  "/manifest.webmanifest",
  "/logo-edusira.jpeg"
];

self.addEventListener("install", event => {
  event.waitUntil(
    caches.open(SHELL_CACHE)
      .then(cache => cache.addAll(SHELL_FILES))
      .then(() => self.skipWaiting())
  );
});

self.addEventListener("activate", event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(
        keys.filter(key => key.startsWith("edusira-pwa-") &&
          key !== SHELL_CACHE && key !== ASSET_CACHE)
          .map(key => caches.delete(key))
      ))
      .then(() => self.clients.claim())
  );
});

function estRessourceStatique(url) {
  return /\.(?:css|js|jpeg|jpg|png|svg|webp|woff2?)$/i.test(url.pathname) &&
    url.pathname !== "/service-worker.js";
}

self.addEventListener("fetch", event => {
  const request = event.request;
  if (request.method !== "GET") return;

  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;

  // Les API, les sessions, les connexions et les données personnelles
  // restent exclusivement sur le réseau et ne sont jamais mises en cache.
  if (url.pathname.startsWith("/api/") ||
      url.pathname === "/deconnexion" ||
      url.pathname === "/service-worker.js") return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        // Seule la page d'accueil publique est conservée comme point d'entrée.
        if (url.pathname === "/" && response.ok && response.type === "basic") {
          const cache = await caches.open(SHELL_CACHE);
          await cache.put("/", response.clone());
        }
        return response;
      } catch (_error) {
        if (url.pathname === "/") {
          const home = await caches.match("/");
          if (home) return home;
        }
        return (await caches.match("/hors-ligne.html")) ||
          new Response("EDUSIRA est momentanément hors connexion.", {
            status: 503,
            headers: { "Content-Type": "text/plain; charset=utf-8" }
          });
      }
    })());
    return;
  }

  if (estRessourceStatique(url)) {
    event.respondWith((async () => {
      const cache = await caches.open(ASSET_CACHE);
      const cached = await cache.match(request);
      if (cached) return cached;
      try {
        const response = await fetch(request);
        if (response.ok && response.type === "basic") {
          await cache.put(request, response.clone());
        }
        return response;
      } catch (_error) {
        return cached || Response.error();
      }
    })());
  }
});
