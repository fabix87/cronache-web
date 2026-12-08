// Copia dell'app sul dispositivo, per aprirla anche senza rete.
// - File dell'app: prima la rete (gli aggiornamenti arrivano subito), se manca si usa la copia.
// - Librerie e font esterni: la copia, aggiornata in sottofondo.
// - Immagini (img/): solo dalla copia "arte", riempita dall'app dopo l'accesso (archivio privato).
// - L'archivio online (Supabase) non passa di qui.
const CACHE = "cronache-app-20261208-105237";
const ART = "cronache-arte-v1";
const CORE = [
  "./", "index.html", "style.css", "data.js", "config.js", "cloud.js", "art.js", "install.js", "app.js",
  "manifest.webmanifest", "icon-180.png", "icon-192.png", "icon-512.png", "icon-32.png"
];
const EXTERNAL = /^https:\/\/(cdn\.jsdelivr\.net|fonts\.googleapis\.com|fonts\.gstatic\.com)\//;

self.addEventListener("install", e => {
  // cache: "reload" → i file della nuova versione arrivano dal sito, mai dalla memoria del browser
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(CORE.map(u => new Request(u, { cache: "reload" })))).then(() => self.skipWaiting()));
});
self.addEventListener("activate", e => {
  e.waitUntil(caches.keys()
    .then(keys => Promise.all(keys.filter(k => k.startsWith("cronache-app-") && k !== CACHE).map(k => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener("fetch", e => {
  const req = e.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);

  if (EXTERNAL.test(req.url)) {
    e.respondWith(caches.open(CACHE).then(c => c.match(req).then(hit => {
      const net = fetch(req).then(r => { if (r.ok || r.type === "opaque") c.put(req, r.clone()); return r; }).catch(() => hit);
      return hit || net;
    })));
    return;
  }
  if (url.origin !== location.origin) return;

  if (url.pathname.includes("/img/")) {
    e.respondWith(caches.open(ART).then(c => c.match(req, { ignoreSearch: true })).then(hit => hit || fetch(req)));
    return;
  }

  e.respondWith(
    fetch(req, { cache: "no-cache" }).then(r => {
      if (r.ok) { const copy = r.clone(); caches.open(CACHE).then(c => c.put(req, copy)); }
      return r;
    }).catch(() => caches.match(req, { ignoreSearch: true }).then(hit => hit || caches.match("index.html")))
  );
});
