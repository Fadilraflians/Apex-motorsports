/* Service worker APEX Motorsport: aplikasi bisa dipasang dan halaman menu tetap terbuka saat sinyal putus.
   Model 3D (.glb) dan audio tidak disimpan di sini (terlalu besar): browser menyimpannya lewat cache HTTP biasa. */
const VERSION = 'apex-v2';
const SHELL = ['/', '/mobil', '/driver', '/sirkuit', '/balapan', '/manifest.webmanifest', '/icons/icon-192.png', '/icons/icon-512.png'];

self.addEventListener('install', event => {
  event.waitUntil(
    caches.open(VERSION)
      .then(cache => Promise.allSettled(SHELL.map(url => cache.add(url))))
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', event => {
  event.waitUntil(
    caches.keys()
      .then(keys => Promise.all(keys.filter(key => key !== VERSION).map(key => caches.delete(key))))
      .then(() => self.clients.claim()),
  );
});

const store = (request, response) => {
  if (response.ok && response.status === 200 && response.type === 'basic') {
    const copy = response.clone();
    caches.open(VERSION).then(cache => cache.put(request, copy));
  }
  return response;
};

self.addEventListener('fetch', event => {
  const { request } = event;
  if (request.method !== 'GET' || request.headers.has('range')) return;
  const url = new URL(request.url);
  if (url.origin !== self.location.origin) return;
  // Unduhan iPhone: biarkan browser menanganinya sendiri.
  if (url.pathname.endsWith('.mobileconfig')) return;

  // Halaman: ambil yang terbaru, pakai salinan tersimpan bila offline.
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then(response => store(request, response))
        .catch(() => caches.match(request).then(hit => hit || caches.match('/'))),
    );
    return;
  }

  // Berkas build Next.js punya hash di namanya: aman disimpan selamanya.
  if (url.pathname.startsWith('/_next/static/')) {
    event.respondWith(caches.match(request).then(hit => hit || fetch(request).then(response => store(request, response))));
    return;
  }

  // Gambar, ikon, dan data kecil (JSON lintasan/driver): tampilkan yang tersimpan, perbarui di belakang.
  const small = /^\/(thumbs|loading|icons)\//.test(url.pathname)
    || /^\/tracks\/[^/]+\.(jpe?g|png|webp)$/.test(url.pathname)
    || /\.json$/.test(url.pathname);
  if (small) {
    event.respondWith(
      caches.match(request).then(hit => {
        const fresh = fetch(request).then(response => store(request, response)).catch(() => hit);
        return hit || fresh;
      }),
    );
  }
});
