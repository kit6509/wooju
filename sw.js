// 서비스 워커: 인터넷이 되면 항상 최신 파일을, 안 되면 저장해 둔 파일을 쓴다.
const CACHE = 'wooju-v3';
const PRECACHE = [
  './', 'index.html', 'manifest.webmanifest', 'css/style.css',
  'js/app.js', 'js/admin.js', 'js/kid.js', 'js/recordform.js', 'js/db.js', 'js/logic.js', 'js/ui.js',
  'js/util.js', 'js/faces.js', 'js/photo.js', 'js/qr.js', 'js/seed.js', 'js/firebase-config.js', 'js/push.js',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/icon-maskable-512.png', 'icons/apple-touch-icon.png',
];

self.addEventListener('install', (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(PRECACHE)).then(() => self.skipWaiting()));
});

self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  // Firestore 통신은 건드리지 않는다
  if (url.hostname.endsWith('googleapis.com') && !url.pathname.includes('/firebasejs/')) return;
  e.respondWith(
    fetch(req).then((res) => {
      if (res && res.ok && (url.origin === location.origin || url.hostname === 'www.gstatic.com' || url.hostname === 'cdn.jsdelivr.net')) {
        const copy = res.clone();
        caches.open(CACHE).then((c) => c.put(req, copy));
      }
      return res;
    }).catch(() => caches.match(req).then((r) => r || caches.match('index.html'))));
});

// 알림을 누르면: 열려 있는 앱이 있으면 그 앱을 앞으로 가져와 해당 화면을 열고, 없으면 새로 연다
self.addEventListener('notificationclick', (e) => {
  e.notification.close();
  const view = (e.notification.data || {}).view || '';
  e.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then((list) => {
    for (const c of list) {
      if ('focus' in c) { c.postMessage({ type: 'wooju-open', view }); return c.focus(); }
    }
    return self.clients.openWindow('./' + (view ? '#open=' + view : ''));
  }));
});
