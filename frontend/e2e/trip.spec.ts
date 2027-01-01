import AxeBuilder from '@axe-core/playwright';

import { expect, hourSlider, openTab, planExample, test, untilStill } from './app';

test('plans a typed trip and recommends the calm route over the fast one', async ({ app }) => {
  await app.getByRole('combobox', { name: 'From' }).fill('chicago');
  await app.getByRole('option', { name: /Chicago, IL/ }).click();
  await app.getByRole('combobox', { name: 'To', exact: true }).fill('denver');
  await app.getByRole('option', { name: /Denver, CO/ }).click();
  await app.getByText('Simulate a winter storm').click(); // the same storm on every run
  await app.getByRole('button', { name: 'Plan trip' }).click();

  await expect(app.getByText('This is not a real forecast.')).toBeVisible();
  const best = app.getByRole('button', { name: /^B I-55, I-70/ });
  await expect(best).toHaveAttribute('aria-pressed', 'true');
  await expect(best).toContainText(/Route A has \d+ miles No travel\. This one has none\./);
  await expect(app.getByRole('button', { name: /^A I-80, I-76/ })).toContainText('Fastest');
  await expect(app.getByRole('button', { name: /^C I-90/ })).toBeVisible();
});

test('a fast typist on a slow connection gets the trip they asked for', async ({ app }) => {
  await app.route('**/api/v1/places/**', async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 700));
    await route.continue();
  });
  await app.getByRole('combobox', { name: 'From' }).fill('chicago, il');
  await app.keyboard.press('Tab');
  await app.getByRole('combobox', { name: 'To', exact: true }).fill('denver, co');
  await app.getByText('Simulate a winter storm').click();
  await app.getByRole('button', { name: 'Plan trip' }).click();
  await expect(app.getByRole('heading', { name: 'Chicago, IL to Denver, CO' })).toBeVisible();
  await expect(app.getByText('This is not a real forecast.')).toBeVisible();
});

test.describe('for someone on the West Coast', () => {
  test.use({ timezoneId: 'America/Los_Angeles' });

  test('a trip from Chicago does not start in the past', async ({ app }) => {
    await app.getByRole('combobox', { name: 'From' }).fill('chicago, il');
    await app.getByRole('combobox', { name: 'To', exact: true }).fill('denver, co');
    await app.getByRole('button', { name: 'Plan trip' }).click();
    await expect(app.getByText('Best route', { exact: true })).toBeVisible();
  });
});

test('opening a checkpoint moves the forecast to the moment the truck is there', async ({
  app,
}) => {
  await planExample(app);
  await openTab(app, 'Checkpoints');
  await app
    .getByRole('button', { name: /mile 500/ })
    .first()
    .click();
  const hour = Number(await hourSlider(app).inputValue());
  expect(hour).toBeGreaterThan(7);
  expect(hour).toBeLessThan(10);
  await expect(app.getByRole('region', { name: 'Forecast over time' })).toContainText('mile 500');
});

test('the forecast slider works from the keyboard and plays', async ({ app }) => {
  await planExample(app);
  const slider = hourSlider(app);
  await slider.focus();
  await slider.press('ArrowRight');
  await slider.press('ArrowRight');
  await expect(slider).toHaveValue('2');
  await expect(app.getByRole('region', { name: 'Forecast over time' })).toContainText('+2 h');

  await app.getByRole('button', { name: 'Play the next 48 hours' }).click();
  await expect.poll(async () => Number(await slider.inputValue())).toBeGreaterThan(2.5);
  await app.getByRole('button', { name: 'Pause' }).click();
});

test('a shared link opens the same trip', async ({ app }) => {
  await planExample(app);
  const link = app.url();
  expect(link).toContain('#from=');
  await app.goto('about:blank');
  await app.goto(link);
  await expect(app.getByRole('heading', { name: 'Chicago, IL to Denver, CO' })).toBeVisible();
  await expect(app.getByText('Best route', { exact: true })).toBeVisible();
});

test('an example is the same trip as typing it', async ({ app }) => {
  const ends = () => {
    const shared = new URLSearchParams(new URL(app.url()).hash.slice(1));
    return [shared.get('from'), shared.get('to')];
  };
  await planExample(app);
  const example = ends();

  await app.goto('about:blank');
  await app.goto('/');
  await app.getByRole('combobox', { name: 'From' }).fill('chicago, il');
  await app.getByRole('combobox', { name: 'To', exact: true }).fill('denver, co');
  await app.getByRole('button', { name: 'Plan trip' }).click();
  await expect(app.getByText('Best route', { exact: true })).toBeVisible();
  expect(ends()).toEqual(example);
});

test('leaving later plans the trip again for that time', async ({ app }) => {
  await planExample(app);
  const slider = app.getByRole('slider', { name: 'Leaving later' });
  await slider.fill('5');
  const planned = app.waitForResponse('**/api/v1/trips/');
  await app.getByRole('button', { name: 'Leave then' }).click();
  expect((await planned).status()).toBe(200);
  await expect(app.getByText('Best route', { exact: true })).toBeVisible();
});

test('problems are explained and the form stays filled in', async ({ app }) => {
  await app.route('**/api/v1/trips/', (route) =>
    route.fulfill({
      status: 422,
      json: { error: { code: 'no_route', message: 'No truck route connects these two places.' } },
    }),
  );
  await app.getByRole('button', { name: 'Chicago to Denver' }).click();
  await expect(app.getByRole('alert')).toHaveText('No truck route connects these two places.');
  await expect(app.getByRole('combobox', { name: 'From' })).toHaveValue('Chicago, IL');
});

for (const theme of ['day', 'night']) {
  test(`has no accessibility violations in ${theme} colours`, async ({ app }) => {
    if (theme === 'night') await app.getByRole('button', { name: /night colours/ }).click();
    const audit = async () => {
      await untilStill(app);
      return new AxeBuilder({ page: app }).exclude('.maplibregl-canvas').analyze();
    };
    await expect(app.getByRole('region', { name: 'Freight corridors' })).toBeVisible();
    expect((await audit()).violations).toEqual([]);
    await planExample(app);
    for (const tab of ['Routes', 'Road ahead', 'Checkpoints'] as const) {
      await openTab(app, tab);
      expect((await audit()).violations, tab).toEqual([]);
    }
    await app.getByRole('button', { name: 'Ride along' }).click();
    expect((await audit()).violations, 'Ride along').toEqual([]);
  });
}

test('no panel or other sign covers the travel time of a route', async ({ app }) => {
  await planExample(app);
  await app.waitForTimeout(1200); // the map is still zooming to the trip
  const boxes = await app
    .locator('[data-panel], button:has-text("Show route")')
    .evaluateAll((elements) => elements.map((element) => element.getBoundingClientRect()));
  expect(boxes).toHaveLength(6); // trip, legend, timeline and three signs
  boxes.forEach((a, i) => {
    for (const b of boxes.slice(i + 1)) {
      const areApart =
        a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
      expect(areApart).toBe(true);
    }
  });
});

const PHONE = 'phones show these details in the list instead';

test('no panel covers the card of a checkpoint', async ({ app, isMobile }) => {
  test.skip(isMobile, PHONE);
  await app.setViewportSize({ width: 1366, height: 660 }); // a common laptop
  await planExample(app);
  await app.waitForTimeout(1200); // the map is still zooming to the trip
  await openTab(app, 'Checkpoints');
  const card = app.locator('.maplibregl-popup-content');
  const checkpoints = app.getByRole('button', { name: /mile [\d,]+/ });
  for (let i = 0; i < (await checkpoints.count()); i += 3) {
    await checkpoints.nth(i).click();
    await expect(card).toBeVisible();
    const covered = await card.evaluate((element) => {
      const a = element.getBoundingClientRect();
      return Array.from(document.querySelectorAll('[data-panel]'), (panel) => {
        const b = panel.getBoundingClientRect();
        const isApart =
          a.right <= b.left || b.right <= a.left || a.bottom <= b.top || b.bottom <= a.top;
        return !isApart;
      });
    });
    expect(covered, await card.innerText()).toEqual([false, false, false]);
  }
});

test('with animations off, the card of a checkpoint opens in its place', async ({
  app,
  isMobile,
}) => {
  test.skip(isMobile, PHONE);
  await app.emulateMedia({ reducedMotion: 'reduce' });
  await planExample(app);
  const place = () =>
    app.evaluate(() => {
      const card = document.querySelector('.maplibregl-popup')?.getBoundingClientRect();
      return card && [Math.round(card.x), Math.round(card.y)];
    });
  await openTab(app, 'Checkpoints');
  await app.waitForTimeout(500); // the map moves to the trip
  const checkpoint = app.getByRole('button', { name: /mile 50\b/ });
  await checkpoint.evaluate((button: HTMLElement) => {
    button.click();
  });
  const first = await place();
  await app.waitForTimeout(300);
  expect(first).toEqual(await place());
});

test('nothing makes the page scroll sideways', async ({ app }) => {
  await planExample(app);
  const overflow = await app.evaluate(() => document.documentElement.scrollWidth - innerWidth);
  expect(overflow).toBeLessThanOrEqual(0);
});

test('a new trip starts at the top, and a new tab at its beginning', async ({ app, isMobile }) => {
  test.skip(!isMobile, 'on a desktop, only the panel scrolls');
  await planExample(app);
  await app.getByRole('button', { name: 'Edit' }).click();
  await app.getByText('Simulate a winter storm').click(); // far down the form
  await app.getByRole('button', { name: 'Update trip' }).click();
  await expect(app.getByText('This is not a real forecast.')).toBeVisible();
  expect(await app.evaluate(() => scrollY)).toBe(0);

  await openTab(app, 'Checkpoints');
  await app.evaluate(() => {
    scrollTo(0, 3000);
  });
  await openTab(app, 'Road ahead');
  const tabs = await app.getByRole('tablist').boundingBox();
  const first = await app.getByRole('button', { name: 'Listen' }).boundingBox();
  if (!tabs || !first) throw new Error('nothing to compare');
  const gap = first.y - (tabs.y + tabs.height);
  expect(gap).toBeGreaterThan(0);
  expect(gap).toBeLessThan(200); // the note about the storm stands in between
});

test('on a phone held sideways, the results can still be reached', async ({ app, isMobile }) => {
  test.skip(!isMobile, 'desktops are not that low');
  await planExample(app);
  for (const [width, height] of [
    [667, 375],
    [844, 390],
  ] as const) {
    await app.setViewportSize({ width, height });
    // A trial click scrolls there, and fails if something else would be hit.
    await app.getByRole('button', { name: /^C I-90/ }).click({ trial: true });
    await app.getByRole('button', { name: 'Ride along' }).click({ trial: true });
  }
});

test('no invisible control lies over another field of the scrolled form', async ({ app }) => {
  await planExample(app);
  await app.getByRole('button', { name: 'Edit' }).click();
  await app.getByRole('checkbox', { name: /Simulate a winter storm/ }).scrollIntoViewIfNeeded();
  const strays = await app.evaluate(() =>
    [...document.querySelectorAll('label input')].flatMap((input) => {
      const label = input.closest('label');
      const [inner, outer] = [input.getBoundingClientRect(), label?.getBoundingClientRect()];
      const isInside = outer && inner.top >= outer.top - 1 && inner.bottom <= outer.bottom + 1;
      return isInside ? [] : [label?.textContent];
    }),
  );
  expect(strays).toEqual([]);
});
