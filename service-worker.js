/* EDUSIRA PWA — cache de l'interface, sans mise en cache des API. */
"use strict";

const VERSION = "edusira-pwa-v2";
const SHELL_CACHE = VERSION + "-shell";
const ASSET_CACHE = VERSION + "-assets";
const APP_CACHE = VERSION + "-app";
const SHELL_FILES = [
  "/hors-ligne.html",
  "/manifest.webmanifest",
  "/logo-edusira.jpeg",
  "/offline-store.js"
];
const APP_PAGES = new Set([
  "/", "/index.html", "/connexion.html", "/inscription.html",
  "/dashboard-eleve.html", "/mes-cours-eleve.html", "/quiz-eleve.html",
  "/dashboard-enseignant.html", "/mescours.html", "/meseleves.html",
  "/senku.html", "/parametres.html"
]);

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
      .then(keys => Promise.all(keys
        .filter(key => key.startsWith("edusira-pwa-") &&
          ![SHELL_CACHE, ASSET_CACHE, APP_CACHE].includes(key))
        .map(key => caches.delete(key))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("message", event => {
  if (event.data !== "CLEAR_PRIVATE_CACHE") return;
  event.waitUntil((async () => {
    const cache = await caches.open(APP_CACHE);
    const keys = await cache.keys();
    await Promise.all(keys.filter(request => {
      const path = new URL(request.url).pathname;
      return path !== "/" && path !== "/index.html" &&
        path !== "/connexion.html" && path !== "/inscription.html";
    }).map(request => cache.delete(request)));
  })());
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

  // Aucune API, authentification, déconnexion ou donnée personnelle en cache.
  if (url.pathname.startsWith("/api/") || url.pathname === "/deconnexion" ||
      url.pathname === "/service-worker.js") return;

  if (request.mode === "navigate") {
    event.respondWith((async () => {
      try {
        const response = await fetch(request);
        // Les pages d'application sont des gabarits génériques ; leurs données
        // personnelles sont chargées séparément par les API et IndexedDB.
        if (APP_PAGES.has(url.pathname) && response.ok && !response.redirected &&
            response.type === "basic") {
          const cache = await caches.open(APP_CACHE);
          await cache.put(url.origin + url.pathname, response.clone());
        }
        return response;
      } catch (_) {
        const cachedPage = await caches.match(url.origin + url.pathname);
        if (cachedPage) return cachedPage;
        const offlinePage = await caches.match("/hors-ligne.html");
        return offlinePage || new Response("EDUSIRA est hors connexion.", {
          status: 503, headers: { "Content-Type": "text/plain; charset=utf-8" }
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
        if (response.ok && response.type === "basic") await cache.put(request, response.clone());
        return response;
      } catch (_) {
        return cached || Response.error();
      }
    })());
  }
});