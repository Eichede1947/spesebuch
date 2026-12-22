// Bei jeder Änderung an der App die Versionsnummer erhöhen, sonst bleibt die alte Fassung auf dem Handy.
const V = 'spesenbuch-16';
const DATEIEN = ['./', 'app.css', 'app.js', 'scan.js', 'cockpit.js', 'auswertung.js', 'urlaub.js', 'manifest.webmanifest', 'logo-icon.png', 'logo-full.png', 'icon-180.png', 'icon-192.png', 'icon-512.png',
  ...['ubuntu-latin-400-normal.woff2', 'ubuntu-latin-500-normal.woff2', 'roboto-mono-latin-400-normal.woff2', 'roboto-mono-latin-500-normal.woff2', 'jspdf.umd.min.js', 'pdf.min.js', 'pdf.worker.min.js', 'tesseract.min.js', 'worker.min.js', 'tesseract-core-lstm.wasm.js', 'tesseract-core-simd-lstm.wasm.js', 'deu.traineddata.gz'].map(f => 'vendor/' + f)];
self.addEventListener('install', e => e.waitUntil(caches.open(V).then(async c => { const hole = l => c.addAll(l.map(u => new Request(u, { cache: 'reload' }))); await hole(DATEIEN.slice(0, 8)); await Promise.allSettled(DATEIEN.slice(8).map(u => hole([u]))); }).then(() => self.skipWaiting())));
self.addEventListener('activate', e => e.waitUntil(caches.keys().then(k => Promise.all(k.filter(n => n.startsWith('spesenbuch-') && n !== V).map(n => caches.delete(n)))).then(() => self.clients.claim())));
self.addEventListener('fetch', e => {
  if (e.request.method !== 'GET' || !e.request.url.startsWith(self.registration.scope)) return;
  e.respondWith((async () => {
    const c = await caches.open(V);
    return await c.match(e.request.mode === 'navigate' ? './' : e.request, { ignoreSearch: true }) || fetch(e.request);
  })());
});
