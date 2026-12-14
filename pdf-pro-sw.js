/* Bump VERSION whenever publishing a new PDF Pro app shell on GitHub Pages. */
const VERSION = '2026-12-14.2';
const ROOT = new URL('./', self.location);
const PREFIX = 'pdf-pro-shell:' + ROOT.href + ':';
const CACHE = PREFIX + VERSION;
const HOME = new URL('index.html', ROOT).href;
const SHELL = ['index.html', 'app.webmanifest', 'icon.svg', 'pdf-pro-update.js', 'pdf-editor.mjs', 'pdf-stage.mjs', 'pdf-pad.mjs', 'pdf-editor.css'];
const SHELL_URLS = new Set(SHELL.map(file => new URL(file, ROOT).href));

self.addEventListener('install', event => {
  event.waitUntil(caches.open(CACHE).then(cache => cache.addAll(
    SHELL.map(file => new Request(new URL(file, ROOT), {cache: 'reload'}))
  )));
  // Leave newer workers waiting until the user can safely reload their document.
});

self.addEventListener('activate', event => {
  event.waitUntil((async () => {
    await Promise.all((await caches.keys()).filter(key =>
      key.startsWith(PREFIX) && key !== CACHE).map(key => caches.delete(key)));
    await self.clients.claim();
  })());
});

self.addEventListener('message', event => {
  if (event.data?.type === 'PDF_PRO_VERSION') event.ports[0]?.postMessage(VERSION);
  if (event.data?.type === 'PDF_PRO_APPLY_UPDATE') event.waitUntil(self.skipWaiting());
});

self.addEventListener('fetch', event => {
  const request = event.request;
  if (request.method !== 'GET') return;
  const url = new URL(request.url);
  const isHome = request.mode === 'navigate' && url.origin === ROOT.origin &&
    (url.pathname === ROOT.pathname || url.pathname === new URL(HOME).pathname);
  if (!isHome && !SHELL_URLS.has(url.href)) return;
  // Do not cache user-supplied documents, third-party traffic, or arbitrary pages.
  // Serve a coherent shell version until the user applies the waiting update.
  event.respondWith(caches.open(CACHE).then(cache => cache.match(isHome ? HOME : request))
    .then(cached => cached || fetch(request)));
});
