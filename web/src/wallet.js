// Connecting a Stellar wallet through Stellar Wallets Kit 2.8.0, and turning
// it into a signer the client library accepts (walletSigner). Testnet only.
//
// The wallet only ever sees whole transactions to sign. A wallet that hands
// back a different transaction than the one it was given is refused, so what
// gets sent is always what the page built and showed.
import { TransactionBuilder } from '@stellar/stellar-sdk';
import { TESTNET, toHex, walletSigner } from '../../scripts/lib/omnisafe.mjs';

export class WalletError extends Error {}

const hashOf = (xdrB64) => toHex(TransactionBuilder.fromXDR(xdrB64, TESTNET.passphrase).hash());

/**
 * A walletSigner for `address` whose signing goes through `sign(xdr)`, which
 * returns the signed XDR. Refuses a result for a different transaction.
 */
export function checkedSigner(address, sign) {
  return walletSigner(address, async (xdrB64) => {
    const signed = await sign(xdrB64);
    if (typeof signed !== 'string' || hashOf(signed) !== hashOf(xdrB64)) {
      throw new WalletError('the wallet returned a different transaction from the one it was asked to sign, so nothing was sent');
    }
    return signed;
  });
}

/**
 * Connects the wallet: asks it for access, checks it is on testnet, and
 * returns { address, kind: 'wallet', signer }. `kit` is StellarWalletsKit
 * (passed in so tests can use a stand-in), already given its modules.
 */
export async function connectWallet(kit) {
  let address;
  try {
    ({ address } = await kit.fetchAddress());
  } catch (e) {
    throw new WalletError(walletErrorMessage(e));
  }
  if (typeof address !== 'string' || !/^G[A-Z2-7]{55}$/.test(address)) throw new WalletError('the wallet did not give an account address');
  const net = await kit.getNetwork().catch(() => null);
  if (net?.networkPassphrase !== TESTNET.passphrase) {
    throw new WalletError(`your wallet is on ${net?.network ? `"${net.network}"` : 'another network'}, not testnet. Switch it to Testnet, then connect again.`);
  }
  const signer = checkedSigner(address, async (xdrB64) => {
    try {
      const { signedTxXdr } = await kit.signTransaction(xdrB64, { address, networkPassphrase: TESTNET.passphrase });
      return signedTxXdr;
    } catch (e) {
      throw new WalletError(walletErrorMessage(e));
    }
  });
  return { address, kind: 'wallet', signer };
}

/** A short, plain sentence for a wallet error. Never includes transaction data. */
export function walletErrorMessage(e) {
  const raw = String(e?.message ?? e?.error?.message ?? e ?? '').toLowerCase();
  if (/reject|denied|declined|cancel|closed|user/.test(raw)) return 'the wallet said no, or its window was closed. Nothing was sent.';
  if (/not (installed|found|available|detected)|no wallet|unavailable|is not connected/.test(raw)) {
    return 'no wallet was found. Install Freighter, set it to Testnet, then reload this page.';
  }
  return 'the wallet could not be reached. Check that it is unlocked and on Testnet, then try again.';
}
