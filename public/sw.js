/* UPlayer service worker — minimal, safe:
   - static assets (/_next/static, icons): cache-first
   - everything else: network with cache fallback for navigations

   v2: self-healing — if a cached-build client asks for a chunk that no
   longer exists on the server (404 after a redeploy), wipe every cache and
   reload once so the webview lands on the fresh build instead of a stale one. */
const CACHE = "volna-v3";
const STATIC_PATTERNS = ["/_next/static/", "/icon-192.png", "/icon-512.png", "/logo.svg", "/u-mark.svg"];

self.addEventListener("install", () => {
  self.skipWaiting();
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keys = await caches.keys();
      await Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)));
      await self.clients.claim();
    })()
  );
});

/** Wipe all caches, then reload every open client exactly once. */
async function nukeAndReload() {
  const keys = await caches.keys();
  await Promise.all(keys.map((k) => caches.delete(k)));
  const clientsList = await self.clients.matchAll({ type: "window" });
  for (const client of clientsList) {
    // ask the page to reload; the flag in sessionStorage prevents a loop
    client.postMessage({ type: "volna-stale-build" });
  }
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;

  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;

  const isStatic = STATIC_PATTERNS.some((p) => url.pathname.startsWith(p));

  if (isStatic) {
    event.respondWith(
      (async () => {
        const cache = await caches.open(CACHE);
        const hit = await cache.match(req);
        if (hit) return hit;
        try {
          const res = await fetch(req);
          if (res.ok) {
            cache.put(req, res.clone());
          } else if (res.status === 404 && url.pathname.startsWith("/_next/static/")) {
            // stale client asking for a chunk of a previous build → hard reset
            await nukeAndReload();
          }
          return res;
        } catch {
          return hit || Response.error();
        }
      })()
    );
    return;
  }

  if (req.mode === "navigate") {
    event.respondWith(
      (async () => {
        try {
          const res = await fetch(req);
          const cache = await caches.open(CACHE);
          cache.put(req, res.clone());
          return res;
        } catch {
          const cache = await caches.open(CACHE);
          const hit = await cache.match(req);
          return hit || Response.error();
        }
      })()
    );
  }
});
