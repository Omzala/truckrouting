/**
 * Keeps the app itself on this device, so that it opens without a signal.
 *
 * Only for people who have planned a trip. Everyone else has nothing to look up in a dead zone.
 */

const STORE = 'haulcast-app';

export async function keepApp(): Promise<void> {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  await navigator.serviceWorker.register('/sw.js');

  // vite.config.ts writes the list of everything that was built.
  const files = (await (await fetch('/files.json')).json()) as string[];
  const store = await caches.open(STORE);
  const kept = await store.keys();
  const wanted = new Set(files.map((file) => new URL(file, location.origin).href));
  const missing = files.filter(
    (file) => !kept.some(({ url }) => url === new URL(file, location.origin).href),
  );
  await store.addAll(missing);
  // The page comes last: it must never point at files that are not there.
  await store.add('/');
  const page = new URL('/', location.origin).href;
  await Promise.all(
    kept.filter(({ url }) => url !== page && !wanted.has(url)).map((old) => store.delete(old)),
  );
}
