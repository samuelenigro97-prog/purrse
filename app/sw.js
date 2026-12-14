const V = 'v15', FILES = ['./', 'index.html', 'style.css', 'js/app.js', 'js/parse.js', 'js/categorize.js', 'js/ai.js', 'js/xlsx.js', 'js/icons.js', 'js/logic.js', 'js/pdf.js', 'js/vendor/pdf.min.mjs', 'js/vendor/pdf.worker.min.mjs', 'icons/purrse-mascot.webp', 'audio/purrse-jingle.wav', 'manifest.webmanifest'];
// allSettled: un singolo file mancante non deve bloccare l'installazione.
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(c => Promise.allSettled(FILES.map(f => c.add(f)))).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(x => x !== V).map(x => caches.delete(x)))).then(() => clients.claim())));
self.addEventListener('fetch', e => {
  const p = new URL(e.request.url).pathname;
  if (p.startsWith('/bank') || p.endsWith('/bank-token.json')) return;
  e.respondWith(fetch(e.request).catch(() => caches.match(e.request)));
});
