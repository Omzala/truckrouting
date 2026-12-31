/**
 * Keeps what the server said about the last trips, on this device and nowhere else.
 *
 * A driver needs it when the server can't help: where there is no signal, and once they are under
 * way, because there is no forecast for a departure in the past.
 */

const STORE = 'haulcast-trips';
const MOST_TRIPS = 5;

/** A piece of what is known about a trip. */
export type Part = 'plan' | 'corridor' | `warnings-${string}`;

export interface Kept<T> {
  /** When the server said it. */
  at: string;
  answer: T;
}

const addressOf = (trip: string, part: Part) => `/kept/${part}?${encodeURIComponent(trip)}`;
const tripOf = ({ url }: Request) => new URL(url).search;

export async function keep(trip: string, part: Part, answer: unknown): Promise<void> {
  const store = await caches.open(STORE);
  const address = addressOf(trip, part);
  await store.delete(address); // so that the newest is always the last
  const kept: Kept<unknown> = { at: new Date().toISOString(), answer };
  await store.put(address, new Response(JSON.stringify(kept)));

  const all = await store.keys();
  const newest = new Set([...new Set(all.map(tripOf).reverse())].slice(0, MOST_TRIPS));
  await Promise.all(all.filter((old) => !newest.has(tripOf(old))).map((old) => store.delete(old)));
}

export async function recall<T>(trip: string, part: Part): Promise<Kept<T> | null> {
  const found = await (await caches.open(STORE)).match(addressOf(trip, part));
  return found ? ((await found.json()) as Kept<T>) : null;
}

export async function discard(trip: string): Promise<void> {
  const store = await caches.open(STORE);
  const all = await store.keys();
  const search = `?${encodeURIComponent(trip)}`;
  await Promise.all(all.filter((old) => tripOf(old) === search).map((old) => store.delete(old)));
}

/**
 * Asks the server, and keeps its answer. If that fails, the answer from last time has to do.
 * Browsers without a store, or with a full one, simply ask every time.
 */
export async function askOrRecall<T>(
  trip: string | null,
  part: Part,
  ask: () => Promise<T>,
): Promise<T> {
  try {
    const answer = await ask();
    if (trip !== null) void keep(trip, part, answer).catch(() => undefined);
    return answer;
  } catch (error) {
    const kept = trip === null ? null : await recall<T>(trip, part).catch(() => null);
    if (kept) return kept.answer;
    throw error;
  }
}
