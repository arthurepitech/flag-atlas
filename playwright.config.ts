import { defineConfig, devices } from '@playwright/test';

// Browser tests: a real server with a fast computer opponent and a throwaway save folder.
export default defineConfig({
  testDir: 'e2e',
  timeout: 60_000,
  use: { baseURL: 'http://localhost:3399', locale: 'en-US' },
  webServer: {
    command: 'npm run build && node server.ts',
    port: 3399,
    env: { PORT: '3399', BOT_DELAY_SCALE: '0.05', STATE_DIRECTORY: '.state/e2e', LOG_LEVEL: 'warn' },
    reuseExistingServer: false,
  },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
});
