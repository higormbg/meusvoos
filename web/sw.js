// Service worker: guarda só o "casco" do app (HTML, CSS, JS, ícones, mapa e aeroportos).
// Nunca guarda respostas da API.

// Mantenha igual a CONFIG.VERSION (js/config.js). Mudar este valor publica uma versão nova.
const VERSION = 'mv-0.6.0';
const SHELL = [
  './', './index.html', './manifest.webmanifest', './css/app.css', './fonts/inter.woff2',
  './js/app.js', './js/telas.js', './js/dados.js', './js/globo.js', './js/api.js', './js/ui.js', './js/config.js', './js/demo.js',
  './data/aeroportos.json', './data/terra.png', './assets/icons/icon-192.png', './assets/icons/apple-touch-icon.png',
];

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(VERSION);
    await Promise.all(SHELL.map(async (u) => {
      const res = await fetch(new Request(`${u}${u.includes('?') ? '&' : '?'}v=${VERSION}`, { cache: 'reload' }));
      if (!res.ok) throw new Error(`${u}: ${res.status}`);
      await cache.put(u, res);
    }));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil(caches.keys()
    .then((keys) => Promise.all(keys.filter((k) => k !== VERSION).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

self.addEventListener('fetch', (event) => {
  const url = new URL(event.request.url);
  if (event.request.method !== 'GET' || url.origin !== self.location.origin || url.pathname.endsWith('/sw.js')) return;
  event.respondWith(caches.open(VERSION).then(async (cache) => (await cache.match(event.request, { ignoreSearch: true })) || fetch(event.request)));
});

// Aviso de mudança em voo (Web Push). Chega sem conteúdo, de propósito: nada sobre os voos passa
// pelo serviço de push da Apple/Google. Os detalhes estão no app e no e-mail.
self.addEventListener('push', (event) => {
  event.waitUntil(self.registration.showNotification('Meus Voos', {
    body: 'Mudança em um dos seus voos. Toque para ver.',
    icon: './assets/icons/icon-192.png',
    badge: './assets/icons/icon-192.png',
    tag: 'voo',
    data: { url: './#/proximos' },
  }));
});

self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const alvo = new URL((event.notification.data && event.notification.data.url) || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const janelas = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    const aberta = janelas.find((c) => c.url.startsWith(self.registration.scope));
    if (aberta) { await aberta.focus(); if ('navigate' in aberta) await aberta.navigate(alvo).catch(() => {}); return; }
    await self.clients.openWindow(alvo);
  })());
});
