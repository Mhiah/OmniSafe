// "Try it" when testnet's storage price has soared, on testnet. The page is
// told a higher price than the real one: storage just over its target, as on
// 2026-12-22, with 30 times the growth in its price, and 430 XLM more for the
// move, which takes its fee past what a transaction can declare (429.4967295
// XLM). Everything it then sends is real.
// Testnet gives back what a fee doesn't use, so the move still costs its real
// price.
//
// The two keys' words are read into this test's memory, typed back without
// a value in any step name, never printed, and dropped when the test ends.
import { writeFileSync } from 'node:fs';
import { test, expect } from '@playwright/test';
import { Keypair, SorobanDataBuilder, TransactionBuilder, xdr } from '@stellar/stellar-sdk';
import { MAX_PLAIN_FEE, TESTNET, fund, horizon } from '../../scripts/lib/omnisafe.mjs';
import { makeKeys, walletStandIn } from './parts.mjs';

const EXTRA = 4_300_000_000n; // 430 XLM
// What testnet stored and its target on 2026-12-22. The growth only counts past
// the target, which has been raised since, so both are given here.
const STORED = 7_066_000_000n;
const TARGET = 7_000_000_000n;
/** Changes testnet's answers about the price, and nothing else. */
async function dearer(route) {
  const ask = route.request().postDataJSON();
  const isMove = ask?.method === 'simulateTransaction'
    && TransactionBuilder.fromXDR(ask.params.transaction, TESTNET.passphrase).operations[0].func?.invokeContract?.functionName?.toString() === 'migrate';
  if (!isMove && ask?.method !== 'getLedgerEntries') return route.continue();
  const response = await route.fetch();
  const body = await response.json();
  if (isMove && body.result?.transactionData) {
    const data = xdr.SorobanTransactionData.fromXDR(body.result.transactionData, 'base64');
    const more = BigInt(data.resourceFee) + EXTRA;
    body.result.transactionData = new SorobanDataBuilder(data).setResourceFee(String(more)).build().toXDR('base64');
    body.result.minResourceFee = String(more);
  }
  for (const e of body.result?.entries ?? []) {
    const val = xdr.LedgerEntryData.fromXDR(e.xdr, 'base64');
    const { contractLedgerCost: cost, liveSorobanStateSizeWindow: sizes } = val.configSetting ?? {};
    if (!cost && !sizes) continue;
    if (sizes) sizes.fill(STORED);
    if (cost) {
      cost.sorobanStateTargetSizeBytes = TARGET;
      cost.sorobanStateRentFeeGrowthFactor *= 30;
    }
    e.xdr = val.toXDR('base64');
  }
  return route.fulfill({ response, json: body });
}

test('try it when testnet storage is very dear: more test XLM, and a move whose fee needs a second envelope', async ({ page }) => {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const words = {};
  try {
    await page.route(`${TESTNET.rpcUrl}/**`, dearer);
    await page.goto('/app/');
    await test.step('the test account holds more than one Friendbot account gives', async () => {
      await button('Try it with a test account').click();
      await expect(button('Next: make your keys')).toBeEnabled({ timeout: 120_000 });
      await expect(page.getByRole('listitem').filter({ hasText: 'DSOR' }), 'with its tokens').toBeVisible();
      await button('Next: make your keys').click();
    });

    await test.step('two keys', async () => {
      await makeKeys(page, words);
      await button('Next: review the move').click();
    });

    await test.step('the move is signed, wrapped, sent and closed', async () => {
      await button('Sign the move').click({ timeout: 90_000 });
      await button('Sign with the test account').click();
      await button('Next: close the old account').click({ timeout: 180_000 });
      await button('Give it back to Friendbot, the account that funded this test account').click();
      await button('Close the account').click();
      await button('Close it with the test account').click();
      await button("Next: check nothing's left").click({ timeout: 180_000 });
    });

    await test.step('nothing left behind, and testnet shows the wrapper and who paid', async () => {
      await expect(page.getByText('Nothing left behind', { exact: true })).toBeVisible({ timeout: 90_000 });
      const href = await page.getByRole('link', { name: 'Download the record' }).getAttribute('href');
      const record = JSON.parse(decodeURIComponent(href.slice(href.indexOf(',') + 1)));
      expect([record.nothingLeftBehind.pass, record.allChecksPassed]).toEqual([true, true]);
      expect(BigInt(record.xlm.before) > 199_970_000_000n, 'two Friendbot accounts\' XLM').toBe(true);
      const move = await horizon.transactions().transaction(record.transactions.move.hash).call();
      expect(move.successful).toBe(true);
      expect(BigInt(move.max_fee) > MAX_PLAIN_FEE, 'its fee needed the wrapper').toBe(true);
      expect([move.fee_account, move.source_account]).toEqual([record.oldAccount, record.oldAccount]);
      expect(record.xlm.moveFee, 'the record has what was charged').toBe(String(move.fee_charged));
      expect(move.inner_transaction.signatures).toHaveLength(1);
      if (process.env.SAVE_RECORD) writeFileSync(process.env.SAVE_RECORD, `${JSON.stringify(record, null, 2)}\n`); // public data only
      console.log(`wrapped move ${move.hash}\ncould cost ${move.max_fee}, was charged ${move.fee_charged} stroops`);
    });
  } finally {
    for (const w of Object.values(words)) w.fill('');
  }
});

test('with a wallet, a fee past the limit is explained before anything is signed', async ({ page }) => {
  const button = (name) => page.getByRole('button', { name, exact: true });
  const words = {};
  let signed = 0;
  try {
    const owner = Keypair.random().publicKey();
    await fund(owner);
    await page.exposeFunction('__walletSign', () => { signed++; return ''; });
    await page.addInitScript(walletStandIn, { address: owner, passphrase: TESTNET.passphrase });
    await page.route(`${TESTNET.rpcUrl}/**`, dearer);
    await page.goto('/app/');
    await button('Connect wallet').click();
    await button('Next: make your keys').click({ timeout: 90_000 });
    await makeKeys(page, words);
    await button('Next: review the move').click();
    await expect(page.getByText(/storage price is very high right now: this move could cost [\d,.]+ XLM, more than a wallet can pay/)).toBeVisible({ timeout: 90_000 });
    await expect(page.getByRole('button', { name: 'Sign the move', exact: true, disabled: false })).toHaveCount(0);
    expect(signed).toBe(0);
  } finally {
    for (const w of Object.values(words)) w.fill('');
  }
});
