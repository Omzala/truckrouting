import { beforeEach, expect, test, vi } from 'vitest';

import { askOrRecall, discard, keep, recall } from './kept';

/** The browser's store of answers, which the test environment does not have. */
function fakeCaches() {
  const kept = new Map<string, Response>();
  const urlOf = (request: string | Request) =>
    typeof request === 'string' ? new URL(request, 'https://app.test').href : request.url;
  const store = {
    put: (request: string, response: Response) =>
      Promise.resolve(kept.set(urlOf(request), response)),
    match: (request: string) => Promise.resolve(kept.get(urlOf(request))?.clone()),
    delete: (request: string | Request) => Promise.resolve(kept.delete(urlOf(request))),
    keys: () => Promise.resolve([...kept.keys()].map((url) => new Request(url))),
  };
  return { open: () => Promise.resolve(store) };
}

beforeEach(() => {
  vi.stubGlobal('caches', fakeCaches());
});

test('an answer is there again when the server is not', async () => {
  expect(await askOrRecall('#a', 'plan', () => Promise.resolve({ best: 'B' }))).toEqual({
    best: 'B',
  });
  await vi.waitFor(async () => {
    expect(await recall('#a', 'plan')).not.toBeNull();
  });
  const noSignal = () => Promise.reject(new Error('offline'));
  expect(await askOrRecall('#a', 'plan', noSignal)).toEqual({ best: 'B' });
  await expect(askOrRecall('#b', 'plan', noSignal)).rejects.toThrow('offline');
  await expect(askOrRecall(null, 'plan', noSignal)).rejects.toThrow('offline');
});

test('only the last five trips are kept, each with all its parts', async () => {
  for (const trip of ['#1', '#2', '#3', '#4', '#5']) await keep(trip, 'plan', trip);
  await keep('#2', 'corridor', 'seen again');
  await keep('#6', 'plan', '#6');
  expect(await recall('#1', 'plan')).toBeNull();
  expect(await recall('#2', 'plan')).toMatchObject({ answer: '#2' });
  expect(await recall('#6', 'plan')).toMatchObject({ answer: '#6' });
});

test('a forgotten trip leaves nothing behind', async () => {
  await keep('#1', 'plan', 1);
  await keep('#1', 'warnings-A', []);
  await keep('#2', 'plan', 2);
  await discard('#1');
  expect(await recall('#1', 'plan')).toBeNull();
  expect(await recall('#1', 'warnings-A')).toBeNull();
  expect(await recall('#2', 'plan')).not.toBeNull();
});

test('a browser that refuses to keep anything still works', async () => {
  vi.stubGlobal('caches', { open: () => Promise.reject(new Error('not allowed')) });
  expect(await askOrRecall('#a', 'plan', () => Promise.resolve(1))).toBe(1);
  await expect(
    askOrRecall('#a', 'plan', () => Promise.reject(new Error('offline'))),
  ).rejects.toThrow('offline');
});
