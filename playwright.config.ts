import { defineConfig, devices } from '@playwright/test';

/** `npm run test:e2e` starts the login emulator, the server and the built app by itself. */
export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 45_000,
  expect: { timeout: 10_000 },
  reporter: process.env.CI ? [['line'], ['html', { open: 'never' }]] : 'line',
  use: {
    baseURL: 'http://localhost:8081',
    trace: 'retain-on-failure',
    timezoneId: 'Europe/Berlin',
    // The offline copy answers instead of the server, which hides what a test wants to see.
    serviceWorkers: 'block',
  },
  projects: [
    { name: 'computer', use: { ...devices['Desktop Chrome'] }, testIgnore: /phone/ },
    { name: 'phone', use: { ...devices['Pixel 7'] }, testMatch: /phone/ },
  ],
  webServer: [
    {
      command: 'npx --yes firebase-tools@16.0.1 emulators:start --only auth --project demo-zync',
      url: 'http://127.0.0.1:9099',
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
    },
    {
      command: 'node tests/start-server.cjs',
      url: 'http://127.0.0.1:5000/health',
      reuseExistingServer: !process.env.CI,
      timeout: 120_000,
    },
    {
      command: 'npx vite build --outDir node_modules/.e2e && npx vite preview --outDir node_modules/.e2e --port 8081 --strictPort',
      url: 'http://localhost:8081',
      reuseExistingServer: !process.env.CI,
      timeout: 180_000,
      env: { VITE_USE_FIREBASE_EMULATORS: '1', VITE_FIREBASE_API_KEY: 'demo', VITE_FIREBASE_PROJECT_ID: 'demo-zync' },
    },
  ],
});
