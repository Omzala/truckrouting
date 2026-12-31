import { expect, planExample, test } from './app';

test('a trip typed in one line is planned as it was meant', async ({ app }) => {
  const line = app.getByRole('textbox', { name: 'Your trip in one line' });
  await line.fill('chicago to denver tomorrow 6am, 45k');
  await expect(app.getByText('Load 45,000 lb')).toBeVisible(); // what it understood so far
  await line.press('Enter');

  await expect(app.getByRole('heading', { name: 'Chicago, IL to Denver, CO' })).toBeVisible();
  const shared = new URLSearchParams(new URL(app.url()).hash.slice(1));
  expect(shared.get('load')).toBe('45000');
  expect(shared.get('depart')).toMatch(/T06:00$/);
});

test('a line that makes no sense says what is missing', async ({ app }) => {
  const line = app.getByRole('textbox', { name: 'Your trip in one line' });
  await line.fill('chicago');
  await line.press('Enter');
  await expect(app.getByText(/Type where from and where to/)).toBeVisible();
  await line.fill('chicago to qwertyville');
  await line.press('Enter');
  await expect(app.getByText(/can’t find “qwertyville”/)).toBeVisible();
});

test('the freight board starts with the roughest road, and plans it in one click', async ({
  app,
}) => {
  const board = app.getByRole('region', { name: 'Freight corridors' });
  const first = board.getByRole('button').first();
  await expect(board.getByRole('button')).toHaveCount(14);
  await expect(first).toHaveAccessibleName(/^I-80 Midwest Near .* (No travel|Severe) Plan /);

  await first.click();
  await expect(app.getByRole('tab', { name: 'Routes' })).toBeVisible();
  await expect(board).toBeHidden();
});

test('the last trips are offered again, and can be forgotten', async ({ app }) => {
  await planExample(app);
  await app.goto('about:blank');
  await app.goto('/');
  const forget = app.getByRole('button', { name: 'Forget Chicago, IL to Denver, CO' });
  await expect(forget).toBeVisible();
  await app.getByRole('button', { name: /^Chicago, IL to Denver, CO/ }).click();
  await expect(app.getByText('Best route', { exact: true })).toBeVisible();

  await app.goto('about:blank');
  await app.goto('/');
  await forget.click();
  await expect(forget).toBeHidden();
  // Not only the entry in the list, but the forecast as well.
  const kept = () =>
    app.evaluate(async () => (await (await caches.open('haulcast-trips')).keys()).length);
  await expect.poll(kept).toBe(0);
});
