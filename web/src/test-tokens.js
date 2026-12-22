// What a test account holds besides XLM, so that "Try it" shows everything
// moving at once: two ordinary Stellar tokens and one that lives only on
// Soroban. They are made fresh for each test account by a throwaway issuer
// and helper, both funded by Friendbot and forgotten afterwards. Testnet only;
// the tokens are worth nothing.
import { Address, Asset, Contract, Keypair, Operation, nativeToScVal } from '@stellar/stellar-sdk';
import { FEE_NEED, classic, deployDemoToken, fromHex, fund, fundEnough, invoke } from '../../scripts/lib/omnisafe.mjs';

/** The code of contracts/demo-token, already on testnet: each run makes a token from it, and uploads nothing. */
export const DEMO_TOKEN_WASM = '9f792c15049642b758d4c6e43f8607735d5fb1fc5226a1efa3eb827650aaab6b';

export const TEST_TOKENS = { TUSD: '250', TEUR: '90', DSOR: 12_345_678_901n }; // DSOR: 1,234.5678901

/** The throwaway issuer and helper, funded. */
export async function makeMakers({ fund: friendbot } = { fund: fundEnough }) {
  const makers = { issuer: Keypair.random(), helper: Keypair.random() };
  await Promise.all(Object.entries(makers).map(([role, k]) => friendbot(k.publicKey(), FEE_NEED[role])));
  return makers;
}

/**
 * Creates the contracts of classic `tokens` ({ asset }) that nobody has
 * created yet. Anyone may, so a throwaway Friendbot account does and pays:
 * the user's wallet is not asked.
 */
export async function createContracts(tokens, net = { fund, invoke }) {
  const payer = Keypair.random();
  await net.fund(payer.publicKey());
  for (const { asset } of tokens) await net.invoke(payer, Operation.createStellarAssetContract({ asset }));
}

/**
 * Gives `owner` (a signer) TUSD, TEUR and DSOR, made by `makers`. Returns the contract IDs of
 * those that live only on Soroban, which no account listing shows. Each of
 * the three accounts sends its own transactions, so they run side by side.
 */
export async function giveTestTokens(owner, { issuer, helper }, net = { classic, deployDemoToken, invoke }) {
  const to = owner.publicKey();
  const assets = ['TUSD', 'TEUR'].map((code) => new Asset(code, issuer.publicKey()));
  // One transaction that both sign: the owner accepts the tokens, the issuer sends them.
  const both = {
    publicKey: () => to,
    signTransaction: async (tx) => {
      const signed = await owner.signTransaction(tx);
      signed.sign(issuer);
      return signed;
    },
  };
  const [, , dsor] = await Promise.all([
    net.classic(both, assets.flatMap((asset) => [
      Operation.changeTrust({ asset }),
      Operation.payment({ source: issuer.publicKey(), destination: to, asset, amount: TEST_TOKENS[asset.code] }),
    ])),
    // Each classic token's contract, created once, which is what the mover calls.
    (async () => {
      for (const asset of assets) await net.invoke(issuer, Operation.createStellarAssetContract({ asset }));
    })(),
    (async () => {
      const { token } = await net.deployDemoToken(helper, fromHex(DEMO_TOKEN_WASM), { name: 'Demo Soroban Token', symbol: 'DSOR' });
      await net.invoke(helper, new Contract(token).call('mint', new Address(to).toScVal(), nativeToScVal(TEST_TOKENS.DSOR, { type: 'i128' })));
      return token;
    })(),
  ]);
  return [dsor];
}
