// Service worker do Montagens. O servidor troca o marcador de versão pela versão do package.json.
const CACHE = 'montagens-__VERSAO__';
const BASE = ['/', '/player.html', '/estilo.css', '/js/app.js', '/js/animacao.js', '/js/pwa.js', '/versao.js', '/logo.svg',
  '/manifest.webmanifest', '/icons/icon-192.png', '/404.html', '/erro.html', '/atualizar.html',
  '/js/player.js', '/js/pagina.js', '/js/atualizar.js'];

self.addEventListener('install', (e) =>
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(BASE.map((u) => new Request(u, { cache: 'reload' }))))));

self.addEventListener('activate', (e) => e.waitUntil(
  caches.keys().then((ks) => Promise.all(ks.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim())));

self.addEventListener('message', (e) => { if (e.data === 'SKIP_WAITING') self.skipWaiting(); });

self.addEventListener('fetch', (e) => {
  const url = new URL(e.request.url);
  // API, fotos e outros domínios: sempre pela rede, nunca do cache.
  if (e.request.method !== 'GET' || url.origin !== location.origin || url.pathname.startsWith('/api/') || url.pathname === '/sw.js') return;
  if (e.request.mode === 'navigate') {
    // Páginas: rede primeiro; sem conexão, a cópia salva ou a página de erro.
    const salvo = url.pathname.startsWith('/p/') || url.pathname.startsWith('/ver/') ? '/player.html' : url.pathname;
    e.respondWith(fetch(e.request).catch(async () => (await caches.match(salvo)) || caches.match('/erro.html')));
    return;
  }
  if (url.pathname === '/versao.js') { e.respondWith(fetch(e.request).catch(() => caches.match(e.request))); return; }
  e.respondWith(caches.match(e.request).then((r) => r || fetch(e.request)));
});
