// "Try it with a test account": a throwaway testnet account, made in this
// page and funded by Friendbot, for anyone without a wallet. Its secret key
// stays inside this closure: it is never returned, shown, logged or stored,
// and it is gone when the page is closed. Testnet only, and labelled so on
// every screen.
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { TESTNET, fundEnough, paysLargeFees } from '../../scripts/lib/omnisafe.mjs';
import { checkedSigner } from './wallet.js';
import { giveTestTokens, makeMakers } from './test-tokens.js';

/** Makes a test account and funds it with enough for a move. Returns { address, kind: 'test', signer }. */
export async function createTestAccount({ fund = fundEnough, random = () => Keypair.random() } = {}) {
  const kp = random();
  const address = kp.publicKey();
  await fund(address);
  const signer = paysLargeFees(checkedSigner(address, async (xdrB64) => {
    const tx = TransactionBuilder.fromXDR(xdrB64, TESTNET.passphrase);
    tx.sign(kp);
    return tx.toXDR();
  }));
  return { address, kind: 'test', signer };
}

/**
 * The test account "Try it" starts with: it also holds the test tokens
 * (test-tokens.js). Adds { sorobanTokens, tokens: 'made' | 'failed' }. If the
 * tokens can't all be made within `limitMs`, a new account with only XLM is
 * used instead: one that has some of them might not be able to move.
 */
export async function createTestAccountWithTokens({ fund, makers = makeMakers, give = giveTestTokens, limitMs = 60_000, onStage = () => {} } = {}) {
  onStage('fund');
  const helpers = makers(); // funded beside the account, to save the wait
  helpers.catch(() => {}); // a failure is dealt with below
  const account = await createTestAccount({ fund });
  onStage('tokens');
  let timer;
  const tooLong = new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('making the test tokens took too long')), limitMs); });
  try {
    return { ...account, sorobanTokens: await Promise.race([helpers.then((h) => give(account.signer, h)), tooLong]), tokens: 'made' };
  } catch {
    onStage('fund');
    return { ...(await createTestAccount({ fund })), sorobanTokens: [], tokens: 'failed' };
  } finally {
    clearTimeout(timer);
  }
}
