// The one mainnet proof run (scripts/mainnet-proof.mjs, scripts/deploy-release.mjs
// --network mainnet). Nothing under web/ imports this: the website and the app
// stay on testnet (a test checks).
//
// Mainnet has no Friendbot, so a throwaway deployer account is funded with real
// XLM by the owner of this repo. Its key is made here with Web Crypto randomness
// and kept in a file only this user can read (~/.omnisafe-mainnet/, mode 600),
// outside the repository, so XLM sent to it is not lost if a run stops halfway.
// The key is never printed, logged, committed or sent anywhere; only its public
// G address is shown. When the run is over and the account is closed, the file
// is deleted (`forgetKey`). The safe's ML-DSA keys are never written anywhere:
// they live in memory for one run.
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve, sep } from 'node:path';
import { Networks } from '@stellar/stellar-sdk';
import { Keypair } from './omnisafe.mjs';

export const MAINNET = {
  // A public RPC that needs no key, listed by Stellar (developers.stellar.org/docs/data/apis/rpc/providers).
  rpcUrl: process.env.OMNISAFE_MAINNET_RPC || 'https://mainnet.sorobanrpc.com',
  horizonUrl: 'https://horizon.stellar.org',
  passphrase: Networks.PUBLIC,
  explorer: 'https://stellar.expert/explorer/public',
  // Mainnet's ledgers are busy: the minimum of 100 stroops was passed over until
  // it expired (2026-12-21; 95% of recent payments bid 12,124 or less). At most
  // 0.004 XLM per operation, and two operations, as in closing the old account,
  // still fit in the 0.01 XLM that planXlm leaves for them.
  inclusionFee: '40000',
};

/**
 * `fetch`, asked again (up to `tries` times) when the connection drops before
 * the whole answer arrives, so one dropped connection doesn't stop the proof
 * run halfway. An answer from the network is never retried.
 *
 * Sending can be repeated too: it is the same signed transaction, which can
 * only be included once. But when the first answer was lost, that transaction
 * may already be waiting or in a ledger, and then the network refuses the
 * second offer (TRY_AGAIN_LATER, or an old sequence number). That refusal does
 * not mean nothing happened, so it is passed on as DUPLICATE: the library then
 * waits until the transaction is included or its time limit has passed.
 */
export const patientFetch = (ask, { tries = 10, sleep = (ms) => new Promise((r) => setTimeout(r, ms)) } = {}) => async (url, init) => {
  const sending = typeof init?.body === 'string' && init.body.includes('"sendTransaction"');
  for (let i = 1; ; i++) {
    try {
      const r = await ask(url, init);
      let body = await r.text();
      if (sending && i > 1) {
        const j = JSON.parse(body);
        if (['ERROR', 'TRY_AGAIN_LATER'].includes(j.result?.status)) {
          j.result.status = 'DUPLICATE';
          delete j.result.errorResultXdr;
          body = JSON.stringify(j);
        }
      }
      return new Response(body, { status: r.status, statusText: r.statusText, headers: r.headers });
    } catch (e) {
      if (i >= tries || e?.name === 'AbortError') throw e;
      await sleep(1_000 * i);
    }
  }
};

const REPO = resolve(new URL('../..', import.meta.url).pathname);

/** Where the deployer key lives. Never inside the repository. */
export function keyDir(dir = process.env.OMNISAFE_MAINNET_DIR || join(homedir(), '.omnisafe-mainnet')) {
  const d = resolve(dir);
  if (d === REPO || d.startsWith(REPO + sep)) throw new Error('the mainnet key must be kept outside the repository');
  return d;
}

const keyFile = (name, dir) => {
  if (!/^[a-z-]+$/.test(name)) throw new Error(`not a key name: ${name}`);
  return join(keyDir(dir), `${name}.secret`);
};

/**
 * A Stellar key kept in its file: made the first time when `create` is set,
 * read back after that. Returns a Keypair. The deployer, and during `move` the
 * throwaway old account and issuer, so that their XLM can still be reached if
 * a run stops halfway.
 */
export function storedKey(name, { dir, create = false } = {}) {
  const f = keyFile(name, dir);
  if (existsSync(f)) {
    const mode = statSync(f).mode & 0o777;
    if (mode & 0o077) throw new Error(`${f} can be read by other users (mode ${mode.toString(8)}): fix it with chmod 600`);
    return Keypair.fromSecret(readFileSync(f, 'utf8').trim());
  }
  if (!create) throw new Error(`no mainnet ${name} key yet${name === 'deployer' ? ': run `node scripts/mainnet-proof.mjs address` first' : ''}`);
  mkdirSync(keyDir(dir), { recursive: true, mode: 0o700 });
  const kp = Keypair.fromRawEd25519Seed(Buffer.from(globalThis.crypto.getRandomValues(new Uint8Array(32))));
  writeFileSync(f, kp.secret() + '\n', { mode: 0o600, flag: 'wx' });
  return kp;
}

export const deployerKey = (opts = {}) => storedKey('deployer', opts);

/** Deletes a key file. Only call it once that account is closed. */
export function forgetKey(name, { dir } = {}) {
  rmSync(keyFile(name, dir), { force: true });
}
