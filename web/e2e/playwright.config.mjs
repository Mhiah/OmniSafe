// Playwright, for the end-to-end tests on testnet: journey.spec.mjs, the whole
// journey with the page's own test account, and interrupted.spec.mjs, a move
// whose page was reloaded before the answer. Run with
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
// E2E_BASE_URL=https://omnisafe.myacxt.site runs the same tests against the
// live site instead of a local copy of what it serves.
const LIVE = process.env.E2E_BASE_URL;

export default defineConfig({
  testDir: '.',
  timeout: 12 * 60_000,
  expect: { timeout: 15_000 },
  retries: 0,
  workers: 2, // the two files side by side; the tests in each run in order
  reporter: 'list',
  use: {
    ...devices['Pixel 7'],
    baseURL: LIVE ?? `http://127.0.0.1:${PORT}`,
    actionTimeout: 60_000,
    trace: 'off',
    screenshot: 'off',
    video: 'off',
  },
  webServer: LIVE ? undefined : {
    // site/, exactly the files Vercel serves (npm run build:site). esbuild's
    // server stops when its input closes, so it is given one that stays open.
    command: `npm run build:site && tail -f /dev/null | npx esbuild --servedir=site --serve=127.0.0.1:${PORT}`,
    cwd: '../..',
    url: `http://127.0.0.1:${PORT}`,
    timeout: 120_000,
    reuseExistingServer: false,
  },
});
