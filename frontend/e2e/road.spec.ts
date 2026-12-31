import { expect, hourSlider, openTab, planExample, test } from './app';

test('sleeping through the storm takes the danger off the fastest route', async ({ app }) => {
  await planExample(app);
  const offer = app
    .locator('section')
    .filter({ has: app.getByRole('heading', { name: 'Sleep through the storm' }) })
    .last();
  await expect(offer).toContainText('Route A: Winter Storm Warning'); // calm is not all it takes
  await offer.getByRole('button', { name: 'Plan it this way' }).click();

  const undo = app.getByRole('button', { name: 'Remove stop' });
  await expect(undo).toBeVisible();
  const route = app.getByRole('button', { name: /^A I-80, I-76/ });
  await expect(route).toHaveAttribute('aria-pressed', 'true');
  await expect(route).not.toContainText(/Severe|No travel/);
  expect(app.url()).toContain('stop=A');

  await undo.click();
  await expect(app.getByRole('button', { name: 'Plan it this way' })).toBeVisible();
  await expect(route).toContainText(/Severe|No travel/);
});

test('the road ahead has the storm, the official warning and somewhere to park', async ({
  app,
}) => {
  await planExample(app);
  const card = app.getByRole('button', { name: /^A I-80, I-76/ });
  await expect(card).toContainText('Winter Storm Warning'); // before anyone opens the tab for it
  await card.click();
  await openTab(app, 'Road ahead');
  const road = app.getByRole('region', { name: 'The road ahead on route A' });
  await expect(road.getByText('Leave Chicago, IL')).toBeVisible();
  await expect(road.getByText('Winter Storm Warning').first()).toBeVisible();
  await expect(road.getByText('30-minute break')).toBeVisible();
  const parking = road.getByRole('list', { name: 'Where to park' }).first();
  await expect(parking.getByRole('link').first()).toHaveAttribute(
    'href',
    /^https:\/\/www\.google\.com\/maps\/search\/\?api=1&query=[\d.]+,-[\d.]+$/,
  );

  // Every sign shows its place on the map, at the time that the truck is there.
  await road.getByRole('button', { name: /(Severe risk|No travel) from (wind|snow)/ }).click();
  expect(Number(await hourSlider(app).inputValue())).toBeGreaterThan(5);
  await expect(road.locator('[aria-current="step"]')).toContainText(/Severe|No travel/);
});

test('the road is read aloud, one sign at a time', async ({ app }) => {
  // The test browser has no voice, so one that only takes note stands in for it.
  await app.evaluate(() => {
    const said: string[] = [];
    Object.assign(window, { said });
    Object.defineProperty(window, 'speechSynthesis', {
      value: {
        cancel: () => undefined,
        speak: (utterance: SpeechSynthesisUtterance) => {
          said.push(utterance.text);
          utterance.onstart?.(new Event('start') as SpeechSynthesisEvent);
          if (said.length < 3) {
            setTimeout(() => {
              utterance.onend?.(new Event('end') as SpeechSynthesisEvent);
            }, 30);
          }
        },
      },
    });
  });
  await planExample(app);
  await openTab(app, 'Road ahead');
  await app.getByRole('button', { name: 'Listen' }).click();
  const said = () => app.evaluate(() => (window as unknown as { said: string[] }).said);
  await expect.poll(async () => (await said()).length).toBe(3);
  expect((await said())[0]).toContain('Leave Chicago, IL');
  await app.getByRole('button', { name: 'Stop', exact: true }).click();
  await expect(app.getByRole('button', { name: 'Listen' })).toBeVisible();
});

test('a ride along drives by itself and announces what comes next', async ({ app }) => {
  await planExample(app);
  await app.getByRole('button', { name: 'Ride along' }).click();
  const ride = app.getByRole('region', { name: 'Ride along' });
  await expect(ride).toBeVisible();
  await expect(app.getByRole('complementary', { name: 'What comes next' })).toContainText('mi');
  await expect.poll(async () => Number(await hourSlider(app).inputValue())).toBeGreaterThan(0.2);
  await expect(app.getByRole('tab', { name: 'Routes' })).toBeHidden();

  await ride.getByRole('button', { name: 'Leave' }).click();
  await expect(ride).toBeHidden();
  await expect(app.getByRole('tab', { name: 'Routes' })).toBeVisible();
});

test.describe('with a position on the way', () => {
  test.use({
    permissions: ['geolocation'],
    geolocation: { latitude: 40.48, longitude: -88.99 }, // Bloomington, on route B
  });

  test('the ride follows the driver instead', async ({ app }) => {
    await planExample(app);
    await app.getByRole('button', { name: 'Ride along' }).click();
    const ride = app.getByRole('region', { name: 'Ride along' });
    await ride.getByRole('button', { name: 'Follow me' }).click();
    await expect(ride.getByRole('status')).toHaveText(/ahead of the plan/);
    const hour = Number(await hourSlider(app).inputValue());
    expect(hour).toBeGreaterThan(1.5);
    expect(hour).toBeLessThan(3.5);
  });
});

test('single keys do what is used most, but never while typing', async ({ app, isMobile }) => {
  test.skip(isMobile, 'phones have no keyboard');
  const line = app.getByRole('textbox', { name: 'Your trip in one line' });
  await expect(line).toBeVisible();
  await app.keyboard.press('/');
  await expect(line).toBeFocused();
  await line.fill('chicago to denver');
  await line.press('Enter');
  await expect(app.getByText('Best route', { exact: true })).toBeVisible();

  await app.keyboard.press('1');
  await expect(app.getByRole('button', { name: /^A I-80, I-76/ })).toHaveAttribute(
    'aria-pressed',
    'true',
  );
  await app.keyboard.press('r');
  await expect(app.getByRole('region', { name: 'Ride along' })).toBeVisible();
  await app.keyboard.press('Escape');
  await expect(app.getByRole('region', { name: 'Ride along' })).toBeHidden();
});

test('the chart opens and closes, and points at the same place as the map', async ({
  app,
  isMobile,
}) => {
  test.skip(isMobile, 'on phones the chart is with the checkpoints');
  await planExample(app);
  const chart = app.getByRole('img', { name: /^Wind, rain, snow and elevation along route B/ });
  await expect(chart).toBeVisible();
  const box = await chart.boundingBox();
  if (!box) throw new Error('no chart');
  await app.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  expect(Number(await hourSlider(app).inputValue())).toBeGreaterThan(5);
  await expect(app.locator('.maplibregl-popup-content')).toBeVisible();

  await app.getByRole('button', { name: 'Hide the forecast chart' }).click();
  await expect(chart).toBeHidden();
});

test('on paper there is the road, and nothing that needs a screen', async ({ app }) => {
  await planExample(app);
  await openTab(app, 'Road ahead');
  await app.emulateMedia({ media: 'print' });
  await expect(app.getByText('Leave Chicago, IL')).toBeVisible();
  await expect(app.getByText(/^Route B on I-55, I-70/)).toBeVisible();
  await expect(app.getByRole('button', { name: 'Print' })).toBeHidden();
  await expect(app.locator('.maplibregl-map')).toBeHidden();
});
