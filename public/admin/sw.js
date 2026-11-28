// Service worker du module /admin (portée : /admin/ uniquement).
// Rôle : rendre l'app installable et afficher une page de secours hors ligne.
// Il ne met JAMAIS en cache les données (/api) : le tableau de bord est toujours frais.
const CACHE = "etudiantia-admin-shell-v1";

self.addEventListener("install", (event) => {
  event.waitUntil(caches.open(CACHE).then((c) => c.add("/admin/")).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (event) => {
  event.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener("fetch", (event) => {
  const req = event.request;
  if (req.method !== "GET") return;
  const url = new URL(req.url);
  if (url.pathname.startsWith("/api/")) return; // données : jamais en cache
  if (req.mode === "navigate") {
    event.respondWith(fetch(req).catch(() => caches.match("/admin/")));
  }
});
