// Tenant Manager service worker.
//
// It keeps the app's code and its empty screens on the phone, so the app opens without
// waiting on the network. It never stores rent, bills, documents or tenant pages:
// /api/* (the landlord's data), /t/* (tenant links), sign-in pages, the AI connector and anything that
// isn't a plain GET go straight to the network.

const VERSION = "v4";
const STATIC = `tm-static-${VERSION}`;
const SHELL = `tm-shell-${VERSION}`;
const NETWORK_WAIT_MS = 2500;

self.addEventListener("install", () => self.skipWaiting());

self.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      const keep = new Set([STATIC, SHELL]);
      for (const key of await caches.keys()) if (!keep.has(key)) await caches.delete(key);
      await self.clients.claim();
    })(),
  );
});

const isPrivate = (url) =>
  url.pathname.startsWith("/api/") ||
  url.pathname.startsWith("/t/") ||
  url.pathname.startsWith("/login") ||
  url.pathname.startsWith("/setup") ||
  url.pathname.startsWith("/oauth") ||
  url.pathname.startsWith("/.well-known/") ||
  url.pathname.startsWith("/mcp");

const isStatic = (url) =>
  url.pathname.startsWith("/_next/static/") ||
  url.pathname.startsWith("/icons/") ||
  url.pathname === "/manifest.webmanifest" ||
  url.pathname === "/icon.png";

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin || isPrivate(url)) return;
  // Next's own data requests between screens are left to Next.
  if (req.headers.get("RSC") || url.searchParams.has("_rsc")) return;

  if (isStatic(url)) {
    // File names change with every release, so a stored copy never goes stale.
    event.respondWith(
      caches.open(STATIC).then(async (cache) => {
        const hit = await cache.match(req);
        if (hit) return hit;
        const res = await fetch(req);
        if (res.ok) cache.put(req, res.clone());
        return res;
      }),
    );
    return;
  }

  if (req.mode === "navigate") {
    // Try the network first so a new release shows; fall back to the stored screen
    // when the network is slow or gone.
    event.respondWith(
      (async () => {
        const cache = await caches.open(SHELL);
        const network = fetch(req)
          .then((res) => {
            if (res.ok && !res.redirected && res.type === "basic") cache.put(req, res.clone());
            return res;
          })
          .catch(() => null);
        const timeout = new Promise((resolve) => setTimeout(() => resolve(null), NETWORK_WAIT_MS));
        const first = await Promise.race([network, timeout]);
        if (first) return first;
        const stored = (await cache.match(req)) || (await cache.match("/"));
        if (stored) return stored;
        const late = await network;
        return late || new Response("You're offline.", { status: 503, headers: { "Content-Type": "text/plain" } });
      })(),
    );
  }
});
