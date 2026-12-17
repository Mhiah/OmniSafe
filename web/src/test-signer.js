// "Try it with a test account": a throwaway testnet account, made in this
// page and funded by Friendbot, for anyone without a wallet. Its secret key
// stays inside this closure: it is never returned, shown, logged or stored,
// and it is gone when the page is closed. Testnet only, and labelled so on
// every screen.
import { Keypair, TransactionBuilder } from '@stellar/stellar-sdk';
import { TESTNET, fund as friendbot } from '../../scripts/lib/omnisafe.mjs';
import { checkedSigner } from './wallet.js';

/** Makes and funds a test account. Returns { address, kind: 'test', signer }. */
export async function createTestAccount({ fund = friendbot, random = () => Keypair.random() } = {}) {
  const kp = random();
  const address = kp.publicKey();
  await fund(address);
  const signer = checkedSigner(address, async (xdrB64) => {
    const tx = TransactionBuilder.fromXDR(xdrB64, TESTNET.passphrase);
    tx.sign(kp);
    return tx.toXDR();
  });
  return { address, kind: 'test', signer };
}
