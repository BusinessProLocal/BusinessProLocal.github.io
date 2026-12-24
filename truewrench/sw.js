// TrueWrench service worker — lets the app open with no signal (garage, driveway).
const CACHE = "truewrench-v10";
const FILES = ["./", "index.html", "checks.js?v=4", "joblist.js?v=6", "backup.js?v=6", "sync.js?v=8", "app.js?v=8", "logo.png?v=1", "logo-word.png?v=1", "oswald-700.woff2", "oswald-500.woff2", "manifest.json?v=4", "icon-192.png?v=2", "icon-512.png?v=2", "icon-mask-192.png?v=2", "icon-mask-512.png?v=2"];
self.addEventListener("install", e => { e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES))); self.skipWaiting(); });
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys().then(ks => Promise.all(ks.filter(k => k !== CACHE).map(k => caches.delete(k)))));
  self.clients.claim();
});
// Network first (so updates show up), cache when offline.
self.addEventListener("fetch", e => {
  if (e.request.method !== "GET") return;
  if (new URL(e.request.url).pathname.startsWith("/api/")) return; // somebody's private records are never kept in this cache
  e.respondWith(
    fetch(e.request).then(r => { if (!r.ok && r.type !== "opaque") return r; const copy = r.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return r; })
      .catch(() => caches.match(e.request, { ignoreSearch: false }).then(r => r || (e.request.mode === "navigate" ? caches.match("index.html") : Response.error())))
  );
});
