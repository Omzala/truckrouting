import { randomInt } from 'node:crypto';

import { test as base, expect, type Page } from '@playwright/test';

export { expect };

const TILES = 'https://tiles.openfreemap.org';

/**
 * A page that fails the test if the app logs an error, breaks its own security policy, or contacts
 * any address other than its own and the map tiles.
 */
export const test = base.extend<{ app: Page }>({
  app: async ({ page, baseURL }, provide) => {
    const problems: string[] = [];
    page.on('pageerror', (error) => problems.push(error.message));
    page.on('console', (message) => {
      // The browser logs every refused API call by itself. Handling those is the app's job, and
      // the tests look at the result.
      const isRefusal = message.location().url.includes('/api/');
      if (message.type() === 'error' && !isRefusal) problems.push(message.text());
    });
    page.on('request', (request) => {
      const { origin, protocol } = new URL(request.url());
      const isOwn = protocol === 'blob:' || protocol === 'data:' || origin === baseURL;
      if (!isOwn && origin !== TILES) problems.push(`Unexpected request to ${origin}`);
    });
    // Empty map tiles: the tests must not depend on, or burden, a public tile server.
    await page.route(`${TILES}/**`, (route) =>
      route.request().url().endsWith('/planet')
        ? route.fulfill({
            json: { tilejson: '3.0.0', tiles: [`${TILES}/{z}/{x}/{y}`], maxzoom: 14 },
          })
        : route.fulfill({ body: '' }),
    );
    await page.setExtraHTTPHeaders({
      'X-Forwarded-For': `10.0.${randomInt(255)}.${randomInt(255)}`,
    });

    await page.goto('/');
    await provide(page);
    expect(problems).toEqual([]);
  },
});

export async function planExample(app: Page): Promise<void> {
  await app.getByRole('button', { name: 'Chicago to Denver' }).click();
  await expect(app.getByText('Best route', { exact: true })).toBeVisible();
}

export const openTab = (app: Page, name: 'Routes' | 'Road ahead' | 'Checkpoints') =>
  app.getByRole('tab', { name }).click();

/** Waits until nothing fades or slides any more. Half-faded text has little contrast. */
export const untilStill = (app: Page) =>
  app.waitForFunction(() =>
    document
      .getAnimations()
      .every(
        ({ playState, effect }) =>
          playState !== 'running' || effect?.getTiming().iterations === Infinity,
      ),
  );

export const hourSlider = (app: Page) => app.getByRole('slider', { name: 'Hours after departure' });
