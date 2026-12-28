// Guarda la app para abrirla sin conexión. Con conexión siempre se usa la versión nueva.
const C = "oncoapp-2";
const BASE = ["./", "manifest.webmanifest", "icono-180.png", "letra/schibsted-grotesk.woff2", "consulta/index.html?app=1", "consulta/casos.js", "consulta/estudios.js", "consulta/casos2.js", "consulta/textos.js", "consulta/extra.js", "consulta/validaCaso.js"];
self.addEventListener("install", (e) => { self.skipWaiting(); e.waitUntil(caches.open(C).then((c) => c.addAll(BASE))); });
self.addEventListener("activate", (e) => e.waitUntil(caches.keys().then((k) => Promise.all(k.filter((x) => x.startsWith("oncoapp-") && x !== C).map((x) => caches.delete(x)))).then(() => self.clients.claim())));
self.addEventListener("fetch", (e) => {
  const u = new URL(e.request.url);
  if (e.request.method !== "GET" || u.origin !== location.origin) return;
  e.respondWith((async () => {
    const c = await caches.open(C), g = await c.match(e.request);
    if (g && u.pathname.includes("/tc/")) return g;
    try { const r = await fetch(e.request); if (r.ok) e.waitUntil(c.put(e.request, r.clone())); return r; } catch (x) { if (g) return g; throw x; }
  })());
});
