import { defineConfig, devices } from '@playwright/test';

/**
 * Drives the built app, served by Django with its production security headers. Third-party
 * services are replaced by backend/tests/stub_upstreams.py. Run `npm run build` first.
 */
const API = 'http://127.0.0.1:8100';
const STUBS = 'http://127.0.0.1:9100';

export default defineConfig({
  testDir: 'e2e',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  // GitHub's machines have two slow cores, and draw the maps without a graphics card.
  timeout: process.env.CI ? 90_000 : 30_000,
  expect: { timeout: process.env.CI ? 25_000 : 5_000 },
  reporter: 'list',
  use: {
    baseURL: API,
    trace: 'on-first-retry',
    // Requests that pass a service worker can't be replaced by a test. One test turns it on.
    serviceWorkers: 'block',
    launchOptions: {
      args: [
        // Draw WebGL in software, since test machines have no graphics card.
        '--use-angle=swiftshader',
        '--enable-unsafe-swiftshader',
        // The tests send their own empty tiles. Whatever slips past them stays off a public server.
        '--host-resolver-rules=MAP tiles.openfreemap.org ~NOTFOUND',
      ],
    },
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'], viewport: { width: 1360, height: 850 } },
    },
    { name: 'phone', use: { ...devices['Pixel 7'] } },
  ],
  webServer: [
    {
      command: 'uv run python -m tests.stub_upstreams 9100',
      cwd: '../backend',
      port: 9100,
    },
    {
      command: 'uv run gunicorn config.wsgi --bind 127.0.0.1:8100 --threads 8',
      cwd: '../backend',
      url: `${API}/api/v1/health/`,
      env: {
        DJANGO_SECRET_KEY: 'end-to-end-tests',
        DJANGO_ALLOWED_HOSTS: '127.0.0.1',
        DJANGO_SSL_REDIRECT: 'false',
        // Each test poses as its own client, so they don't share one rate limit.
        TRUSTED_PROXIES: '1',
        VALHALLA_URL: STUBS,
        OPEN_METEO_URL: STUBS,
        PHOTON_URL: STUBS,
        NWS_URL: STUBS,
      },
    },
  ],
});
