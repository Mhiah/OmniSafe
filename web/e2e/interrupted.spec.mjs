// An interrupted move, on testnet, through the page's wallet path: the page
// is reloaded as soon as the move is sent, before its answer. Connected
// again, the account is recognised as moved, its old account is closed, and
// nothing is left behind. The wallet is a stand-in for the Freighter
// extension: it answers the same window messages, and its key stays in this
// test's memory, never in the page.
//
// The account also holds NEWT, a classic token whose contract nobody has
// created, which the page has to say and put right before the move.
//
// The two keys' words are read into this test's memory, typed back without
// a value in any step name, never printed, and dropped when the test ends.
import { test, expect } from '@playwright/test';
import { Asset, Keypair, Operation, TransactionBuilder } from '@stellar/stellar-sdk';
import { TESTNET, classic, horizon, walletSigner } from '../../scripts/lib/omnisafe.mjs';
import { giveTestTokens, makeMakers } from '../src/test-tokens.js';
import { createTestAccount } from '../src/test-signer.js';

const typeSecret = (field, text) => field.evaluate((el, v) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, text);

/** Answers the page as the Freighter extension's content script does (@stellar/freighter-api 6.0.0). */
function walletStandIn({ address, passphrase }) {
  window.freighter = true;
  window.addEventListener('message', async ({ source, data }) => {
    if (source !== window || data?.source !== 'FREIGHTER_EXTERNAL_MSG_REQUEST') return;
    const answer = {
      REQUEST_ACCESS: () => ({ publicKey: address }),
      REQUEST_PUBLIC_KEY: () => ({ publicKey: address }),
      REQUEST_NETWORK_DETAILS: () => ({ networkDetails: { network: 'TESTNET', networkPassphrase: passphrase } }),
      SUBMIT_TRANSACTION: async () => ({ signedTransaction: await window.__walletSign(data.transactionXdr), signerAddress: address }),
    }[data.type];
    if (answer) window.postMessage({ source: 'FREIGHTER_EXTERNAL_MSG_RESPONSE', messagedId: data.messageId, ...await answer() }, window.location.origin);
  });
}

test('a move interrupted by a reload: recognised, closed, and nothing left behind', async ({ page }) => {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const kp = Keypair.random();
  const owner = kp.publicKey();
  const words = {};
  let signed = 0;
  try {
    let makers, dsor;
    await test.step('an account with XLM, two ordinary tokens, one only on Soroban, and one with no contract', async () => {
      [makers] = await Promise.all([makeMakers(), createTestAccount({ random: () => kp })]);
      const signer = walletSigner(owner, async (x) => { const tx = TransactionBuilder.fromXDR(x, TESTNET.passphrase); tx.sign(kp); return tx.toXDR(); });
      [dsor] = await giveTestTokens(signer, makers);
      const newt = new Asset('NEWT', makers.helper.publicKey());
      await classic({ publicKey: () => owner, signTransaction: async (tx) => { tx.sign(kp, makers.helper); return tx; } }, [
        Operation.changeTrust({ asset: newt }),
        Operation.payment({ source: makers.helper.publicKey(), destination: owner, asset: newt, amount: '7' }),
      ]);
    });

    await page.exposeFunction('__walletSign', (x) => { signed++; const tx = TransactionBuilder.fromXDR(x, TESTNET.passphrase); tx.sign(kp); return tx.toXDR(); });
    await page.addInitScript(walletStandIn, { address: owner, passphrase: TESTNET.passphrase });
    await page.goto('/app/');
    await button('Connect wallet').click();

    await test.step('the token with no contract is named, and its contract is created without the wallet', async () => {
      await expect(page.getByText(/NEWT has no contract on Soroban yet/)).toBeVisible({ timeout: 60_000 });
      await expect(button('Next: make your keys')).toBeDisabled();
      await button("Create NEWT's contract").click();
      await expect(button('Next: make your keys')).toBeEnabled({ timeout: 90_000 });
      expect(signed, 'the wallet was not asked').toBe(0);
      await page.getByLabel('Add a Soroban token by contract ID').fill(dsor);
      await button('Add').click();
      await expect(page.getByRole('listitem').filter({ hasText: 'DSOR' })).toBeVisible({ timeout: 60_000 });
      await button('Next: make your keys').click();
    });

    await test.step('two keys, then the move is signed, sent, and the page reloaded before the answer', async () => {
      for (const which of ['main', 'backup']) {
        const card = page.locator(`[aria-labelledby="${which}-title"]`);
        await card.getByRole('button', { name: `Make the ${which} key`, exact: true }).click();
        await card.getByRole('button', { name: 'Show the 24 words', exact: true }).click();
        words[which] = await card.locator('ol li span:last-child').allTextContents();
        await card.getByRole('button', { name: "I've written them down", exact: true }).click();
        const asked = card.locator('label');
        for (let i = 0; i < await asked.count(); i++) {
          await typeSecret(asked.nth(i).locator('input'), words[which][Number(await asked.nth(i).locator('.num').textContent()) - 1]);
        }
        await card.getByRole('button', { name: 'Check the words', exact: true }).click();
      }
      await button('Next: review the move').click();
      await button('Sign the move').click({ timeout: 90_000 });
      const sent = page.waitForResponse((r) => (r.request().postData() ?? '').includes('"sendTransaction"'), { timeout: 90_000 });
      await button('Ask my wallet to sign').click();
      await sent;
      await page.reload();
    });

    let move;
    await test.step('testnet: the move landed, with one signature', async () => {
      await expect.poll(async () => {
        const { records } = await horizon.transactions().forAccount(owner).order('desc').limit(1).call();
        [move] = records;
        return move.operation_count === 1 && move.signatures.length === 1 && move.source_account === owner;
      }, { timeout: 60_000 }).toBe(true);
      expect(signed).toBe(1);
    });

    let close;
    await test.step('connected again, the account is recognised as moved, then closed', async () => {
      await button('Connect wallet').click();
      await expect(page.getByRole('heading', { name: 'This account has already moved' })).toBeVisible({ timeout: 60_000 });
      await expect(button('Next: make your keys')).toHaveCount(0);
      await button('Close the old account').click();
      await page.getByLabel('Send the last XLM to').fill(makers.issuer.publicKey(), { timeout: 60_000 });
      await button('Close the account').click();
      await button('Ask my wallet to sign').click();
      await button("Next: check nothing's left").click({ timeout: 180_000 });
      expect(signed, 'one signature for the move, one for the close').toBe(2);
      await expect(horizon.loadAccount(owner), 'the old account no longer exists').rejects.toThrow();
    });

    await test.step('nothing left behind: all five assets, checked against the move\'s own transaction', async () => {
      await expect(page.getByText('Nothing left behind', { exact: true })).toBeVisible({ timeout: 90_000 });
      const rows = page.getByRole('list', { name: 'Each asset, before and after' }).getByRole('listitem');
      await expect(rows).toHaveCount(5);
      await expect(rows.getByLabel('All moved', { exact: true })).toHaveCount(5);
      const href = await page.getByRole('link', { name: 'Download the record' }).getAttribute('href');
      const record = JSON.parse(decodeURIComponent(href.slice(href.indexOf(',') + 1)));
      expect(record.transactions.move.hash).toBe(move.hash);
      expect([record.nothingLeftBehind.pass, record.allChecksPassed]).toEqual([true, true]);
      close = record.transactions.close.hash;
    });

    await test.step('reloaded once more, the closed account leads to its safe, which holds everything', async () => {
      await page.reload();
      await button('Connect wallet').click();
      await expect(page.getByText('It is closed, and everything went into its safe.')).toBeVisible({ timeout: 60_000 });
      await button('Open its safe').click();
      await expect(page.getByRole('list', { name: 'What the safe holds' }).getByRole('listitem')).toHaveCount(5, { timeout: 60_000 });
    });
    console.log(`interrupted move ${move.hash}\nits close ${close}`);
  } finally {
    for (const w of Object.values(words)) w.fill('');
  }
});
