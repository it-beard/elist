/* Сеткавыя даныя і іх версіі правярае src/lib/api.js. Тут толькі статычная абалонка. */
const BUILD = /*ELIST_BUILD*/ null;
const BASE = new URL(self.registration.scope).pathname;
const PREFIX = 'elist-shell:' + BASE + ':';
const SHELL = PREFIX + BUILD.version;
const paths = new Set(BUILD.files.map(file => BASE + file));

self.addEventListener('install', event => {
  event.waitUntil((async () => {
    const cache = await caches.open(SHELL);
    // addAll атамарны. Калі загрузка не ўдалася, ранейшы worker застаецца актыўным.
    await cache.addAll([...paths].map((url, i) => new Request(url, { cache: 'no-store', integrity: BUILD.integrity[i] })));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    const old = (await caches.keys()).filter(key =>
      key.startsWith(PREFIX) ? key !== SHELL : /^(?:shell|data)-v[1-4]$/.test(key));
    await Promise.all(old.map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('fetch', event => {
  const req = event.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== location.origin) return;
  // Адрас уваходу можа змяшчаць запыт. Ніколі не захоўваем яго ў кэшы.
  const path = url.pathname === BASE ? BASE + 'index.html' : url.pathname;
  if (!paths.has(path)) return;
  const cached = () => caches.match(path, { cacheName: SHELL });
  if (req.mode === 'navigate') {
    event.respondWith((async () => {
      try {
        url.searchParams.delete('q');
        const response = await fetch(url, { cache: 'no-store', referrerPolicy: 'no-referrer' });
        if (response.status < 500) return response;
        return await cached() || response;
      } catch {
        return await cached() || Response.error();
      }
    })());
  } else {
    // Ніякіх фонавых запісаў пасля ачысткі. Новы або невядомы файл ідзе проста з сеткі.
    event.respondWith(cached().then(hit => hit || fetch(req)));
  }
});

self.addEventListener('notificationclick', event => {
  event.notification.close();
  event.waitUntil(self.clients.matchAll({ type: 'window', includeUncontrolled: true }).then(list => {
    const win = list.find(c => c.url.startsWith(self.registration.scope));
    return win ? win.focus() : self.clients.openWindow(BASE);
  }));
});
