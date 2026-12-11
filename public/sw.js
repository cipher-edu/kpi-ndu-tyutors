/*
 * D-126 · Tyutor ERP service worker (paketsiz). FAQAT statik fayllar va ilova qobig'i keshi:
 *  - /_next/static/*, /icons/*, manifest, offline sahifa — "avval tarmoq, bo'lmasa kesh" (dev'da ham eski kod qolib ketmaydi).
 *  - Sahifa navigatsiyasi — doim tarmoq; internet yo'q → /offline.html. HTML sahifalar KESHLANMAYDI (shaxsiy ma'lumot).
 *  - /api/* va boshqa so'rovlar (RSC, POST, boshqa domen) — umuman ushlanmaydi (API javoblari keshlanmaydi — PII).
 * Internetsiz tashrif navbati — IndexedDB (ilova kodi `src/components/visits/offline/*`), SW emas.
 */
const VERSION = "te-sw-v1";
const STATIC_CACHE = `${VERSION}-static`;
const PRECACHE = ["/offline.html", "/manifest.webmanifest", "/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon.svg"];

self.addEventListener("install", (event) => {
  event.waitUntil(
    caches
      .open(STATIC_CACHE)
      .then((c) => c.addAll(PRECACHE))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith("te-sw-") && k !== STATIC_CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  );
});

function isStatic(url) {
  if (url.search) return url.pathname.startsWith("/_next/static/");
  return (
    url.pathname.startsWith("/_next/static/") ||
    url.pathname.startsWith("/icons/") ||
    url.pathname === "/manifest.webmanifest" ||
    url.pathname === "/offline.html"
  );
}

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return;
  if (url.pathname.startsWith("/api/")) return;

  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/offline.html").then((r) => r || Response.error())));
    return;
  }
  if (req.headers.get("RSC") || url.searchParams.has("_rsc")) return;
  if (!isStatic(url)) return;

  event.respondWith(
    fetch(req)
      .then((res) => {
        if (res.ok && res.type === "basic") {
          const copy = res.clone();
          caches.open(STATIC_CACHE).then((c) => c.put(req, copy));
        }
        return res;
      })
      .catch(() => caches.match(req).then((r) => r || Response.error())),
  );
});
