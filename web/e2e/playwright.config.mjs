// Playwright, for the one end-to-end test (journey.spec.mjs): the whole
// journey on testnet with the page's own test account. Run with
// `npm run e2e:web`.
//
// No traces, screenshots, videos or page snapshots: the journey puts
// throwaway keys' 24 words on screen, and those are never saved anywhere.
// (On a failure Playwright saves the page's text to error-context.md unless
// PLAYWRIGHT_NO_COPY_PROMPT is set.) The list reporter prints test and step
// names only.
import { defineConfig, devices } from '@playwright/test';

process.env.PLAYWRIGHT_NO_COPY_PROMPT = '1';
const PORT = 8791;

export default defineConfig({
  testDir: '.',
  timeout: 12 * 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 1,
  reporter: 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: `http://127.0.0.1:${PORT}`,
    actionTimeout: 60_000,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: {
    // The built page, served as `npm run dev:web` serves it. esbuild's server
    // stops when its input closes, so it is given one that stays open.
    command: `npm run build:web && tail -f /dev/null | npx esbuild --servedir=web --serve=127.0.0.1:${PORT}`,
    cwd: '../..',
    url: `http://127.0.0.1:${PORT}`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
