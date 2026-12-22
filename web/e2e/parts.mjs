// What more than one browser test does.

const typeSecret = (field, text) => field.evaluate((el, v) => {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v);
  el.dispatchEvent(new Event('input', { bubbles: true }));
}, text);

/** Answers the page as the Freighter extension's content script does (@stellar/freighter-api 6.0.0). */
export function walletStandIn({ address, passphrase }) {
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

/** Makes, saves and checks both keys on the Keys screen. Their words stay in `words`, for the caller to drop. */
export async function makeKeys(page, words) {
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
}
