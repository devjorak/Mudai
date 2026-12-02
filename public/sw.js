/* Mudai Service Worker — Version 1.3.1 (PWA, Vercel & GitHub Pages Ready) */
const CORE_CACHE = 'mudai-core-v1.3.1';
const RUNTIME_CACHE = 'mudai-runtime-v1.3.1';

function isDevPreviewHost() {
  const host = (self.location && self.location.hostname) || '';
  return (
    host === 'localhost' ||
    host === '127.0.0.1' ||
    host === 'appassets.androidplatform.net' ||
    host.startsWith('ais-dev-') ||
    host.startsWith('ais-pre-')
  );
}

const CORE_ASSETS = [
  './',
  './index.html',
  './manifest.json',
  './icon-192.png',
  './icon-512.png',
  './icon-maskable-512.png',
  './apple-touch-icon.png',
  './icon.svg',
];

// Hosts that must ALWAYS stay live/online (never cached by the Service Worker)
const ONLINE_ONLY_HOSTS = [
  'firestore.googleapis.com',
  'identitytoolkit.googleapis.com',
  'securetoken.googleapis.com',
  'firebaseinstallations.googleapis.com',
  'firebase.googleapis.com',
  'firebasestorage.googleapis.com',
  'firebaseio.com',
  'googleapis.com',
  'googlesyndication.com',
  'googleadservices.com',
  'doubleclick.net',
  'adservice.google.com',
  'api.mangadex.org',
];

function isDevServerAsset(url) {
  const p = url.pathname;
  return (
    p.startsWith('/@vite') ||
    p.startsWith('/@react-refresh') ||
    p.startsWith('/@fs/') ||
    p.startsWith('/@id/') ||
    p.startsWith('/src/') ||
    p.startsWith('/node_modules/') ||
    p.endsWith('.ts') ||
    p.endsWith('.tsx') ||
    url.searchParams.has('v') ||
    url.searchParams.has('t') ||
    url.searchParams.has('import')
  );
}

function isOnlineOnlyRequest(url) {
  const host = url.hostname.toLowerCase();
  // Always keep Google Fonts cacheable even though they sit on googleapis.com
  if (host === 'fonts.googleapis.com' || host === 'fonts.gstatic.com') {
    return false;
  }
  if (url.pathname.startsWith('/api/')) {
    return true;
  }
  return ONLINE_ONLY_HOSTS.some((blocked) => host === blocked || host.endsWith('.' + blocked));
}

self.addEventListener('install', (event) => {
  if (isDevPreviewHost()) {
    event.waitUntil(self.skipWaiting());
    return;
  }
  event.waitUntil(
    caches
      .open(CORE_CACHE)
      .then((cache) => cache.addAll(CORE_ASSETS))
      .catch(() => {})
      .then(() => self.skipWaiting()),
  );
});

self.addEventListener('activate', (event) => {
  if (isDevPreviewHost()) {
    event.waitUntil(
      caches
        .keys()
        .then((keys) => Promise.all(keys.map((key) => caches.delete(key))))
        .then(() => self.registration.unregister())
        .then(() => self.clients.matchAll({type: 'window'}))
        .then((clients) => {
          for (const client of clients) {
            if ('navigate' in client) {
              client.navigate(client.url).catch(() => {});
            }
          }
        })
        .catch(() => {}),
    );
    return;
  }

  event.waitUntil(
    caches
      .keys()
      .then((keys) =>
        Promise.all(
          keys
            .filter((key) => key !== CORE_CACHE && key !== RUNTIME_CACHE)
            .map((key) => caches.delete(key)),
        ),
      )
      .then(() => self.clients.claim()),
  );
});

self.addEventListener('message', (event) => {
  if (event.data && event.data.type === 'SKIP_WAITING') {
    self.skipWaiting();
  }
});

self.addEventListener('fetch', (event) => {
  if (isDevPreviewHost()) return;

  const {request} = event;

  if (request.method !== 'GET') return;

  let url;
  try {
    url = new URL(request.url);
  } catch {
    return;
  }

  if (url.protocol !== 'http:' && url.protocol !== 'https:') return;

  // Never intercept Vite dev server modules or Firebase/API/Ad real-time requests
  if (isDevServerAsset(url) || isOnlineOnlyRequest(url)) return;

  // Navigation requests: Network-first with offline fallback
  if (request.mode === 'navigate') {
    event.respondWith(
      fetch(request)
        .then((response) => {
          if (response && response.ok) {
            const copy = response.clone();
            caches.open(CORE_CACHE).then((cache) => cache.put('./index.html', copy)).catch(() => {});
          }
          return response;
        })
        .catch(() => caches.match('./index.html').then((hit) => hit || caches.match('./'))),
    );
    return;
  }

  // Google Fonts: Cache-first
  if (url.hostname === 'fonts.googleapis.com' || url.hostname === 'fonts.gstatic.com') {
    event.respondWith(
      caches.match(request).then((cached) => {
        if (cached) return cached;
        return fetch(request).then((response) => {
          if (response && (response.ok || response.type === 'opaque')) {
            const copy = response.clone();
            caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
          }
          return response;
        });
      }),
    );
    return;
  }

  // Production static assets (built /assets/*, icons, manifest): Stale-While-Revalidate
  if (url.origin === self.location.origin) {
    event.respondWith(
      caches.match(request).then((cached) => {
        const networkFetch = fetch(request)
          .then((response) => {
            if (response && response.ok) {
              const copy = response.clone();
              caches.open(RUNTIME_CACHE).then((cache) => cache.put(request, copy)).catch(() => {});
            }
            return response;
          })
          .catch(() => cached);

        return cached || networkFetch;
      }),
    );
  }
});
