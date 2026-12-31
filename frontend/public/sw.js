/**
 * Opens the app where there is no signal.
 *
 * It hands out the page and the files that the app has kept (see src/keepApp.ts). It keeps nothing
 * by itself, and requests to the API and the map pass by untouched.
 */

const STORE = 'haulcast-app';
/** With a weak signal, the kept page is better than waiting for longer than this. */
const PATIENCE_MS = 4000;

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (event) => event.waitUntil(self.clients.claim()));

self.addEventListener('fetch', (event) => {
  const { request } = event;
  const { origin, pathname } = new URL(request.url);
  if (request.method !== 'GET' || origin !== self.location.origin) return;
  if (request.mode === 'navigate' && pathname === '/') event.respondWith(newestPage(request));
  else if (pathname.startsWith('/assets/')) event.respondWith(keptFile(request));
});

/** The page from the server. The kept one only if there is no answer. */
async function newestPage(request) {
  const kept = await keptAt('/');
  const fromServer = fetch(request);
  if (!kept) return fromServer;
  const tooLate = new Promise((resolve) => setTimeout(resolve, PATIENCE_MS, kept));
  return Promise.race([fromServer, tooLate]).catch(() => kept);
}

/** Built files are named after their content, so a kept one is never out of date. */
async function keptFile(request) {
  return (await keptAt(request)) ?? fetch(request);
}

async function keptAt(address) {
  return (await caches.open(STORE)).match(address);
}
