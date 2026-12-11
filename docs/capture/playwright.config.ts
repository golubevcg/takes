import { defineConfig, devices } from '@playwright/test';

/** Takes the documentation's screenshots: `npm run docs:screenshots`. */
export default defineConfig({
  testDir: '.',
  testMatch: 'screenshots.ts',
  outputDir: '../../test-results/docs',
  reporter: 'list',
  use: {
    ...devices['Desktop Chrome'],
    baseURL: 'http://localhost:1420',
    viewport: { width: 1280, height: 800 },
    deviceScaleFactor: 2,
    locale: 'en-GB',
    colorScheme: 'light',
  },
  webServer: {
    command: 'npm run dev',
    cwd: '../..',
    url: 'http://localhost:1420',
    reuseExistingServer: true,
  },
});
