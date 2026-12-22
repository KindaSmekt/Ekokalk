// Service worker: cachar appens filer så att den fungerar offline.
// Höj versionen när filerna ändras så att nya versionen laddas.
// Rensar bara egna cachar: andra appar på samma domän (t.ex. github.io) delar Cache Storage.
const CACHE = 'ekonomi-v9';
const FILES = ['./', 'index.html', 'styles.css', 'manifest.webmanifest', 'js/app.js', 'js/ui.js', 'js/charts.js', 'fonts/familjen-grotesk.woff2', 'js/db.js', 'js/util.js', 'js/calc.js', 'js/params.js', 'js/tax.js', 'icons/kvar.svg', 'icons/kvar-192.png', 'icons/kvar-512.png', 'icons/kvar-maskable-512.png', 'icons/kvar-apple-180.png'];

self.addEventListener('install', e => {
  e.waitUntil(caches.open(CACHE).then(c => c.addAll(FILES)).then(() => self.skipWaiting()));
});
self.addEventListener('activate', e => {
  e.waitUntil(caches.keys().then(keys => Promise.all(keys.filter(k => k.startsWith('ekonomi-') && k !== CACHE).map(k => caches.delete(k)))).then(() => self.clients.claim()));
});
// Nätverk först, cache som reserv: nya versioner syns direkt när du är online.
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || new URL(e.request.url).origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then(res => { const copy = res.clone(); caches.open(CACHE).then(c => c.put(e.request, copy)); return res; })
      .catch(() => caches.match(e.request, { ignoreSearch: true }).then(r => r || caches.match('index.html')))
  );
});
