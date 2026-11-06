const CACHE_NAME = "ll-shell-v1";

const SHELL_ASSETS = [
  "/offline.html",
  "/manifest.json",
  "/icons/icon-192.svg",
  "/icons/icon-512.svg",
];

// Install: Cache offline shell
self.addEventListener("install", (event) => {
  event.waitUntil(
    caches.open(CACHE_NAME).then((cache) => {
      return cache.addAll(SHELL_ASSETS);
    })
  );
  self.skipWaiting();
});

// Activate: Clean old caches
self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys().then((keys) => {
      return Promise.all(
        keys.map((key) => {
          if (key !== CACHE_NAME) {
            return caches.delete(key);
          }
        })
      );
    })
  );
  self.clients.claim();
});

// Fetch: Strictly cache the shell offline only, never private data
self.addEventListener("fetch", (event) => {
  const { request } = event;
  const url = new URL(request.url);

  // 1. Only handle same-origin GET requests
  if (request.method !== "GET" || url.origin !== self.location.origin) {
    return;
  }

  // 2. NEVER cache private user data, authenticated APIs, or live portals
  const isPrivateData =
    url.pathname.startsWith("/api/") ||
    url.pathname.startsWith("/student") ||
    url.pathname.startsWith("/faculty") ||
    url.pathname.startsWith("/learn") ||
    url.pathname.startsWith("/admin") ||
    url.pathname.startsWith("/hod") ||
    url.pathname.startsWith("/platform") ||
    url.pathname.startsWith("/settings");

  if (isPrivateData) {
    // For navigation requests to private routes that fail due to being offline, show offline shell
    if (request.mode === "navigate") {
      event.respondWith(
        fetch(request).catch(() => {
          return caches.match("/offline.html");
        })
      );
    }
    return;
  }

  // 3. Static shell assets (images, fonts, offline fallback, next static)
  if (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    SHELL_ASSETS.includes(url.pathname)
  ) {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response.status === 200) {
            const copy = response.clone();
            caches.open(CACHE_NAME).then((cache) => cache.put(request, copy));
          }
          return response;
        });
      })
    );
    return;
  }

  // 4. Other navigation: network first, fallback to offline shell
  if (request.mode === "navigate") {
    event.respondWith(
      fetch(request).catch(() => {
        return caches.match("/offline.html");
      })
    );
  }
});
