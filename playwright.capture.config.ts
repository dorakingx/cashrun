import { defineConfig } from '@playwright/test';
// Captures README images and the demo recording from the production build (sample mode only).
export default defineConfig({
  testDir: 'tests/capture',
  timeout: 120_000,
  workers: 1,
  reporter: [['list']],
  use: { baseURL: 'http://127.0.0.1:3101' },
  webServer: { command: 'npx next start -p 3101 -H 127.0.0.1', url: 'http://127.0.0.1:3101', reuseExistingServer: false, timeout: 60_000 },
});
