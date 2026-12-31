import type { Page } from '@playwright/test';

import { expect, hourSlider, planExample, test } from './app';

/** Waits until the plan, its heatmap and its warnings are on the device. */
const untilKept = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(async () => (await (await caches.open('haulcast-trips')).keys()).length),
    )
    .toBeGreaterThan(2);

test.describe('in a dead zone', () => {
  test.use({ serviceWorkers: 'allow' });

  test('the app opens, and has the last trip', async ({ page, context }) => {
    await page.goto('/');
    await planExample(page);
    await untilKept(page);
    await expect.poll(() => page.evaluate(async () => Boolean(await caches.match('/')))).toBe(true);

    await context.setOffline(true);
    await page.goto('about:blank');
    await page.goto('/');
    await page.getByRole('button', { name: /^Chicago, IL to Denver, CO/ }).click();
    await expect(page.getByText('You have no signal.')).toBeVisible();
    await expect(page.getByText('Best route', { exact: true })).toBeVisible();
    await expect(page.getByRole('button', { name: /^A I-80, I-76/ })).toBeVisible();

    // The trip stays on screen while a new forecast is on its way, however long that takes.
    await page.evaluate(() => {
      const watch = new MutationObserver(() => {
        if (!document.body.innerText.includes('Best route')) document.title = 'It vanished';
      });
      watch.observe(document.body, { childList: true, subtree: true });
    });
    await context.setOffline(false);
    await expect(page.getByText('You have no signal.')).toBeHidden();
    await expect(page.getByText('This is the forecast from')).toBeHidden();
    await expect(page.getByText('Best route', { exact: true })).toBeVisible();
    await expect(page).not.toHaveTitle('It vanished');
  });
});

test('a trip under way opens where the truck is, and its rest can be checked', async ({ app }) => {
  await planExample(app);
  await untilKept(app);
  const link = app.url();

  // Three hours into the trip, the phone loads the page again.
  await app.clock.setFixedTime(Date.now() + 3 * 3_600_000);
  const refusal = {
    code: 'invalid_request',
    message: 'Some of the trip details need fixing.',
    fields: { departure: ['This time has already passed.'] },
  };
  const tooLate = /\/api\/v1\/(routes|trips)\//;
  await app.route(tooLate, (route) => route.fulfill({ status: 400, json: { error: refusal } }));
  await app.goto('about:blank');
  await app.goto(link);
  await expect(app.getByText('You are on your way.')).toBeVisible();
  const hour = Number(await hourSlider(app).inputValue());
  expect(hour).toBeGreaterThan(2.7);
  expect(hour).toBeLessThan(3.1);

  await app.unroute(tooLate);
  await app.getByRole('button', { name: 'Check the rest from here' }).click();
  await expect(app.getByText('You are on your way.')).toBeHidden();
  await expect(app.getByRole('heading', { name: /, IL to Denver, CO$/ })).not.toHaveText(/Chicago/);
  await expect(app.getByText('3 h driven')).toBeVisible();
});

test('a driver in the middle of a shift says so, and rests sooner', async ({ app }) => {
  await planExample(app);
  await app.getByRole('button', { name: 'Edit' }).click();
  await app.getByRole('spinbutton', { name: /Driven since your last 10 hours off/ }).fill('9');
  await app.getByRole('button', { name: 'Update trip' }).click();
  await expect(app.getByText('9 h driven')).toBeVisible();
  await app.getByRole('tab', { name: 'Road ahead' }).click();
  const night = app.getByRole('listitem').filter({ hasText: '10 hours off duty' }).first();
  await expect(night).toContainText(/mile 1[0-3]\d/); // two hours from Chicago
});
