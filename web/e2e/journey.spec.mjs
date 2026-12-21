// The whole journey, on testnet, with the page's own test account ("Try it
// with a test account"): make and save two keys, move everything into a new
// safe, close the old account, check nothing was left behind, then from the
// safe one send refused (the backup key's words) and one send made (the main
// key's). Then the page is reloaded and the same safe is opened again, from
// its own address and from the closed account's, and used for one more send.
// Afterwards Horizon is asked, apart from the page, whether each transaction
// landed and the refused send sent nothing.
//
// Keys: the two keys are throwaway testnet keys made by the page. Their
// words are read off the screen into this test's memory, typed back through
// `typeSecret` (which leaves no value in step names or logs), never printed,
// saved or asserted on, and dropped when the test ends.
import { test, expect } from '@playwright/test';
import { horizon } from '../../scripts/lib/omnisafe.mjs';

const SEND = '1';
// What the page's test account starts with besides XLM (web/src/test-tokens.js).
const TOKENS = ['TUSD 250.0000000', 'TEUR 90.0000000', 'DSOR 1,234.5678901'];

/** Sets a field's value as typing would, without the value appearing in Playwright's step names. */
const typeSecret = (field, text) => field.evaluate((el, v) => {
  const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, text);

/** The hash in the last "on Stellar Expert" link on the page. */
async function txHash(page) {
  const href = await page.locator('a[href*="stellar.expert"][href*="/tx/"]').last().getAttribute('href');
  return href.match(/\/tx\/([0-9a-f]{64})/)[1];
}

/** Horizon's record of a transaction, waiting for it to be ingested. */
async function landed(hash) {
  for (let i = 0; ; i++) {
    try {
      return await horizon.transactions().transaction(hash).call();
    } catch (e) {
      if (i >= 20) throw e;
      await new Promise((r) => setTimeout(r, 1500));
    }
  }
}

/** Nothing on this screen runs past the phone's edge, down to 320 px (a row that does also moves the buttons under a tap). */
async function fits(page, screen) {
  const full = page.viewportSize();
  for (const width of [320, 360, 390, full.width]) {
    await page.setViewportSize({ width, height: full.height });
    expect(await page.evaluate(() => document.documentElement.scrollWidth), `${screen} fits ${width} px`).toBeLessThanOrEqual(width);
  }
}

/** XLM in the safe, as the page shows it, in stroops. */
async function safeXlm(page) {
  const row = page.getByRole('list', { name: 'What the safe holds' }).getByRole('listitem').filter({ hasText: 'XLM' });
  const text = (await row.locator('.num').first().textContent()).replaceAll(',', '');
  const [whole, frac = ''] = text.trim().split('.');
  return BigInt(whole) * 10_000_000n + BigInt(frac.padEnd(7, '0'));
}

// The only hosts the page may contact (the CSP's connect-src allows no others).
const SITE_HOST = new URL(process.env.E2E_BASE_URL ?? 'http://127.0.0.1:8791').host;
const ALLOWED_HOSTS = new Set([SITE_HOST, 'soroban-testnet.stellar.org', 'horizon-testnet.stellar.org', 'friendbot.stellar.org']);

/**
 * Installed before the page's own scripts: records every use of browser
 * storage (localStorage, sessionStorage, IndexedDB, cookies, the Cache API)
 * by name only, never by value, and every Content-Security-Policy violation.
 */
function watchStorage() {
  const used = [];
  window.__storageUsed = used;
  window.__cspViolations = [];
  document.addEventListener('securitypolicyviolation', (e) => window.__cspViolations.push(`${e.violatedDirective} ${e.blockedURI}`));
  const area = (s) => (s === window.localStorage ? 'localStorage' : 'sessionStorage');
  for (const m of ['setItem', 'getItem', 'removeItem', 'clear', 'key']) {
    const orig = Storage.prototype[m];
    Storage.prototype[m] = function (...a) { used.push(`${area(this)}.${m}(${m === 'setItem' || m === 'getItem' || m === 'removeItem' ? a[0] : ''})`); return orig.apply(this, a); };
  }
  const idb = IDBFactory.prototype.open;
  IDBFactory.prototype.open = function (name, ...a) { used.push(`indexedDB.open(${name})`); return idb.call(this, name, ...a); };
  const cookie = Object.getOwnPropertyDescriptor(Document.prototype, 'cookie');
  Object.defineProperty(Document.prototype, 'cookie', {
    get() { used.push('document.cookie read'); return cookie.get.call(this); },
    set(v) { used.push('document.cookie set'); cookie.set.call(this, v); },
  });
  if (window.caches) {
    const open = CacheStorage.prototype.open;
    CacheStorage.prototype.open = function (...a) { used.push('caches.open'); return open.apply(this, a); };
  }
}

test('connect wallet with no wallet installed: the wallet code loads within the CSP, stores only its own public entries, and the page says what is missing', async ({ page }) => {
  const hosts = new Set();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.addInitScript(watchStorage);
  await page.goto('/');
  expect(await page.evaluate(() => [document.scripts.length, ...window.__storageUsed, ...window.__cspViolations]), 'the landing page runs no script, stores nothing and breaks no CSP rule').toEqual([0]);
  await page.getByRole('link', { name: 'Open the app' }).first().click(); // the way in from the landing page
  await expect(page).toHaveURL(/\/app\/$/);
  await expect(page.getByRole('button', { name: 'Connect wallet', exact: true })).toBeVisible();
  expect(await page.evaluate(() => window.__storageUsed), 'nothing is stored before a wallet is used').toEqual([]);
  // A style sheet from outside the page, as a browser extension adds one, must not change its font.
  const font = () => page.locator('main p').first().evaluate((e) => getComputedStyle(e).fontFamily);
  const own = await font();
  expect(own).toContain('Inter Variable');
  await page.evaluate(() => {
    const s = new CSSStyleSheet();
    s.replaceSync('html, body { font-family: Arial, sans-serif; }');
    document.adoptedStyleSheets = [s];
  });
  expect(await font(), 'the page keeps its own font').toBe(own);
  await page.getByRole('button', { name: 'Connect wallet', exact: true }).click();
  const problem = page.getByRole('alert');
  await expect(problem).toBeVisible({ timeout: 30_000 });
  const storage = await page.evaluate(() => window.__storageUsed);
  const csp = await page.evaluate(() => window.__cspViolations);
  console.log(`page says: ${(await problem.innerText()).replace(/\s+/g, ' ')}\nstorage used: ${JSON.stringify(storage)}\nhosts: ${[...hosts].join(', ')}\nCSP violations: ${JSON.stringify(csp)}`);
  expect(storage.filter((s) => !/^localStorage\.\w+\(@StellarWalletsKit\/\w+\)$/.test(s)), 'only the wallets kit\'s own localStorage entries').toEqual([]);
  expect([...hosts].filter((h) => !ALLOWED_HOSTS.has(h)), 'no host outside the allowed list').toEqual([]);
  expect(csp, 'no Content-Security-Policy violation').toEqual([]);
});

test('the whole journey on testnet: move, close, nothing left behind, one refused send, one send', async ({ page }) => {
  const saved = {};
  const button = (name) => page.getByRole('button', { name, exact: true });
  const hosts = new Set();
  page.on('request', (r) => hosts.add(new URL(r.url()).host));
  await page.addInitScript(watchStorage);
  try {
    await page.goto('/app/');

    await test.step('connect: the test account, funded by Friendbot', async () => {
      await button('Try it with a test account').click();
      await expect(button('Next: make your keys')).toBeEnabled({ timeout: 90_000 });
      const rows = await page.getByRole('listitem').filter({ hasText: /TUSD|TEUR|DSOR/ }).allInnerTexts();
      expect(rows.map((r) => r.replace(/\s+/g, ' ').replace(/ ?(trustline|Soroban token)/, '')).sort(), 'the three test tokens are listed').toEqual([...TOKENS].sort());
      await fits(page, 'assets');
      await button('Next: make your keys').click();
    });

    await test.step('keys: make, save and check the main key and the backup key', async () => {
      for (const which of ['main', 'backup']) {
        const card = page.locator(`[aria-labelledby="${which}-title"]`);
        await card.getByRole('button', { name: `Make the ${which} key`, exact: true }).click();
        await card.getByRole('button', { name: 'Show the 24 words', exact: true }).click();
        const words = await card.locator('ol li span:last-child').allTextContents();
        expect(words.length, `the ${which} key has 24 words`).toBe(24);
        saved[which] = words.join(' ');
        await card.getByRole('button', { name: "I've written them down", exact: true }).click();
        const asked = card.locator('label');
        for (let i = 0; i < await asked.count(); i++) {
          const n = Number(await asked.nth(i).locator('.num').textContent());
          await typeSecret(asked.nth(i).locator('input'), words[n - 1]);
        }
        words.fill('');
        await card.getByRole('button', { name: 'Check the words', exact: true }).click();
      }
      await expect(button('Next: review the move')).toBeEnabled();
      await fits(page, 'keys');
      await button('Next: review the move').click();
    });

    let move;
    await test.step('review and sign: one signature moves everything', async () => {
      await expect(button('Sign the move')).toBeEnabled({ timeout: 90_000 });
      await fits(page, 'review');
      await button('Sign the move').click();
      await button('Sign with the test account').click();
      await expect(button('Next: close the old account')).toBeVisible({ timeout: 180_000 });
      move = await landed(await txHash(page));
      expect(move.successful, 'the move succeeded on testnet').toBe(true);
      expect(move.signatures.length, 'the move has one signature').toBe(1);
      await fits(page, 'sign');
      await button('Next: close the old account').click();
    });

    let close;
    await test.step('close: the old account is merged back into Friendbot', async () => {
      await button('Give it back to Friendbot, the account that funded this test account').click();
      await fits(page, 'close');
      await button('Close the account').click();
      await button('Close it with the test account').click();
      await expect(button("Next: check nothing's left")).toBeVisible({ timeout: 180_000 });
      close = await landed(await txHash(page));
      expect(close.successful, 'the close succeeded on testnet').toBe(true);
      await expect(horizon.loadAccount(move.source_account), 'the old account no longer exists').rejects.toThrow();
      await button("Next: check nothing's left").click();
    });

    await test.step('check: nothing left behind, read back from testnet', async () => {
      await expect(page.getByText('Nothing left behind', { exact: true })).toBeVisible({ timeout: 90_000 });
      await expect(page.getByText('Something was left behind')).toHaveCount(0);
      const rows = page.getByRole('list', { name: 'Each asset, before and after' }).getByRole('listitem');
      await expect(rows, 'XLM and the three tokens').toHaveCount(4);
      await expect(rows.getByLabel('All moved', { exact: true })).toHaveCount(4);
      await fits(page, 'verify');
      await button('Next: open your safe').click();
    });

    const to = (await horizon.operations().forTransaction(close.hash).call()).records.find((o) => o.type === 'account_merge').into;
    let before;
    const holdsTokens = (tokens) => expect.poll(async () => {
      const rows = await page.getByRole('list', { name: 'What the safe holds' }).getByRole('listitem').allInnerTexts();
      return rows.map((r) => r.replace(/\s+/g, ' ').trim()).filter((r) => !r.startsWith('XLM')).sort();
    }, { message: 'the safe holds every token', timeout: 60_000 }).toEqual([...tokens].sort());
    await test.step('safe: a test fee account pays the fees', async () => {
      await button('Make a test fee account').click();
      await expect(button('Send')).toBeEnabled({ timeout: 90_000 });
      before = await safeXlm(page);
      expect(before > 10_000_000n, 'the safe holds the moved XLM').toBe(true);
      await holdsTokens(TOKENS);
    });

    const fillSend = async (words, what = 'XLM') => {
      await button('Send').click();
      await page.getByLabel('What to send').selectOption({ label: what });
      await page.getByRole('textbox', { name: 'Amount', exact: true }).fill(SEND);
      await page.getByRole('textbox', { name: 'To', exact: true }).fill(to);
      await typeSecret(page.getByLabel("Your main key's 24 words"), words);
      await button('Review the send').click();
      await button('Send it').click();
    };

    await test.step('a send with the backup key\'s words is refused before signing', async () => {
      await fillSend(saved.backup);
      await expect(page.getByText('Stopped before signing')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText("These are your backup key's words. Sending needs the main key. Nothing was signed.")).toBeVisible();
      await button('Try again').click();
    });

    let spend;
    await test.step('a send with the main key\'s words goes through', async () => {
      await page.getByLabel("Your main key's 24 words").fill('');
      await typeSecret(page.getByLabel("Your main key's 24 words"), saved.main);
      await button('Review the send').click();
      await button('Send it').click();
      await expect(page.getByText('Sent', { exact: true })).toBeVisible({ timeout: 180_000 });
      spend = await landed(await txHash(page));
      expect(spend.successful, 'the send succeeded on testnet').toBe(true);
      expect(spend.signatures.length, 'the fee account signs once, for the fee only').toBe(1);
      await button('Back to your safe').click();
      await expect.poll(() => safeXlm(page), { message: 'the safe holds exactly 1 XLM less', timeout: 60_000 }).toBe(before - 10_000_000n);
    });

    await test.step('when testnet stops answering, the page says its amounts may be old and won\'t send', async () => {
      const rpc = 'https://soroban-testnet.stellar.org/**';
      let refused = 0;
      const refuse = (times) => page.route(rpc, (route) => {
        if (route.request().method() !== 'POST' || refused >= times) return route.continue();
        refused++;
        return route.fulfill({ status: 500, headers: { 'access-control-allow-origin': '*' }, body: '' });
      });
      await refuse(3);
      await button('Read the safe again').click();
      await expect(button('Send'), 'a few failures are ridden out').toBeEnabled({ timeout: 60_000 });
      expect(refused, 'testnet did fail').toBe(3);
      await expect(page.getByText("Couldn't read your safe")).toHaveCount(0);
      expect(await safeXlm(page)).toBe(before - 10_000_000n);
      await page.unroute(rpc);
      await refuse(Infinity);
      await button('Read the safe again').click();
      await expect(page.getByText('What this page shows may be from before your last change.')).toBeVisible({ timeout: 60_000 });
      await expect(page.getByText('Nothing was sent')).toHaveCount(0);
      await expect(button('Send')).toBeDisabled();
      await page.unroute(rpc);
      await button('Read the safe again').click();
      await expect(button('Send')).toBeEnabled({ timeout: 60_000 });
    });

    await test.step('Horizon: the fee account sent the send and nothing else', async () => {
      const txs = await horizon.transactions().forAccount(spend.source_account).limit(20).call();
      const sent = txs.records.filter((t) => t.source_account === spend.source_account);
      expect(sent.map((t) => t.hash), 'the refused send never reached testnet').toEqual([spend.hash]);
    });

    const storage = await page.evaluate(() => window.__storageUsed);
    const csp = await page.evaluate(() => window.__cspViolations);
    let again;
    await test.step('after a reload, the safe is opened again and one more send goes through', async () => {
      const safe = (await page.getByLabel('Safe address', { exact: true }).textContent()).trim();
      const open = async (address) => {
        await button('Already have a safe? Open it').click();
        await page.getByLabel('Safe or old account address').fill(address);
        await button('Open the safe').click();
      };
      await page.reload();
      await open('CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A'); // the mover: a real contract, not a safe
      await expect(page.getByText("That is not a safe made with this version of OmniSafe, so this page won't open it.")).toBeVisible({ timeout: 60_000 });
      await button('Back to the start').click();
      await open(safe);
      await expect.poll(() => safeXlm(page), { message: 'opened by its own address, it holds the same', timeout: 60_000 }).toBe(before - 10_000_000n);
      await holdsTokens(TOKENS);
      await button('Back to the start').click();
      await open(move.source_account);
      await expect.poll(() => safeXlm(page), { message: 'opened by the closed account\'s address, it holds the same', timeout: 60_000 }).toBe(before - 10_000_000n);
      expect((await page.getByLabel('Safe address', { exact: true }).textContent()).trim(), 'the same safe').toBe(safe);
      await button('Make a test fee account').click();
      await expect(button('Send')).toBeEnabled({ timeout: 90_000 });
      await holdsTokens(TOKENS);
      await fillSend(saved.main, 'DSOR'); // the token that lives only on Soroban
      await expect(page.getByText('Sent', { exact: true })).toBeVisible({ timeout: 180_000 });
      again = await landed(await txHash(page));
      expect(again.successful, 'the send from the opened safe succeeded on testnet').toBe(true);
      await button('Back to your safe').click();
      await holdsTokens(TOKENS.map((t) => (t.startsWith('DSOR') ? 'DSOR 1,233.5678901' : t)));
      expect(await safeXlm(page), 'and the XLM is untouched').toBe(before - 10_000_000n);
      storage.push(...await page.evaluate(() => window.__storageUsed));
      csp.push(...await page.evaluate(() => window.__cspViolations));
    });

    await test.step('the page stored nothing, contacted only testnet, and broke no CSP rule', async () => {
      console.log(`storage used: ${JSON.stringify(storage)}\nhosts: ${[...hosts].join(', ')}\nCSP violations: ${JSON.stringify(csp)}`);
      expect(storage, 'no browser storage was used').toEqual([]);
      expect([...hosts].filter((h) => !ALLOWED_HOSTS.has(h)), 'no host outside the allowed list').toEqual([]);
      expect(csp, 'no Content-Security-Policy violation').toEqual([]);
    });

    test.info().annotations.push(
      { type: 'move', description: move.hash },
      { type: 'close', description: close.hash },
      { type: 'send', description: spend.hash },
      { type: 'send after a reload', description: again.hash },
    );
    console.log(`move ${move.hash}\nclose ${close.hash}\nsend ${spend.hash}\nsend after a reload ${again.hash}`);
  } finally {
    saved.main = saved.backup = null;
  }
});
