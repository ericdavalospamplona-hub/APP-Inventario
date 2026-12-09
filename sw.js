/* Service worker: primero intenta la red (así siempre recibís la última versión
   cuando hay internet) y si no hay conexión usa la copia guardada. */
const CACHE = 'inv-pamplona-v10';
const FILES = [
  './', './index.html', './manifest.webmanifest', './css/styles.css',
  './js/util.js', './js/db.js', './js/bd.js', './js/inv.js', './js/cajas.js', './js/app.js',
  './vendor/xlsx.full.min.js', './vendor/exceljs.min.js', './icons/logo-print.png',
  './icons/logo.svg', './icons/icon-192.png', './icons/icon-512.png', './icons/maskable-512.png', './icons/apple-touch-icon.png'
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(FILES)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim())
  );
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET' || new URL(req.url).origin !== location.origin) return;
  const fromCache = () => caches.match(req, { ignoreSearch: true }).then((r) => r || caches.match('./index.html'));
  const network = fetch(req).then((res) => {
    if (res && res.ok) {
      const copy = res.clone();
      caches.open(CACHE).then((c) => c.put(req, copy));
    }
    return res;
  });
  // Con señal débil (depósito) no esperar más de 4 s: usar la copia guardada.
  const timeout = new Promise((resolve) => setTimeout(resolve, 4000));
  e.respondWith(
    Promise.race([network, timeout.then(() => fromCache().then((r) => r || network))])
      .then((r) => r || fromCache())
      .catch(() => fromCache())
  );
});
