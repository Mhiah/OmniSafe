# OmniSafe

**Move everything in an existing Stellar account into a quantum-safe account, in one signature.**

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
on Protocol 30 ("Bell"). Testnet only. Not audited.

> **Status:** both contracts are deployed on testnet and the full move runs
> end to end with one command (`npm run demo`), with every step checked
> automatically. The web app is in progress. This README only claims what runs
> today; each part is added here as it lands.

## The result, on testnet

One run of `npm run demo` on 2026-12-16. Every row is a real testnet transaction.

The old account held XLM, two classic tokens (TUSD, TEUR) and **DSOR, a token
that lives only on Soroban**. Horizon's balance list for the account shows
TUSD and TEUR only; DSOR is found by reading its contract.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | The account holding 9,999.99998 XLM, 250 TUSD, 90 TEUR and 1,234.5678901 DSOR signed **once**. Before signing, OmniSafe checked that the signature authorizes only `migrate` and four full transfers into the safe. The mover created the safe and moved all of the TUSD, TEUR and DSOR and 9,997.40 XLM into it. Fee 0.51 XLM. | [658802…](https://stellar.expert/explorer/testnet/tx/658802a2d3d6a2909ec7d816c9f1e1c214cb1be4c3c66bbd63ce2bb54c6c57f7) |
| Spend with the main key | The safe sent 10 XLM, authorized by an ML-DSA-87 signature. Fee 0.0027 XLM. | [691783…](https://stellar.expert/explorer/testnet/tx/691783955bd2d1eff6dded60f7e0d3c5e9557b952b994ddafebe144498c7c157) |
| Spend with any other key | Refused on-chain by the safe's own `WrongKey` error (#1). Nothing moved. | [949b56…](https://stellar.expert/explorer/testnet/tx/949b565df11bfa4a83636dd503cc699cce271cd62b513dc618a56490022c92d8) |
| Close the old account | Its 2 empty trustlines were removed and the account was deleted. Its last 2.09 XLM went to a `G...` address. | [663140…](https://stellar.expert/explorer/testnet/tx/66314057eedecc6745742134439b1565f6e4a96b0286c602aae76853d67dc17a) |

**Nothing left behind:**

- The old account no longer exists, so it holds no XLM and no classic tokens.
- DSOR, read from its contract after the close, is 0.0000000 at the old address.
  Closing an account doesn't remove Soroban balances, so this is checked, not assumed.
- Every XLM is accounted for: 9,997.3985907 moved + 0.5144578 move fee +
  2.0869015 sent at close + 0.0000300 close fee = 9,999.9999800, exactly what
  the account held.

The demo runs 14 checks itself, exits with an error if any fails, and saves
every result and hash to `docs/evidence/demo-latest.json`. The DSOR token used
in this run is
[`CAWVVZ45…D456IP`](https://stellar.expert/explorer/testnet/contract/CAWVVZ45GAGXRHVBD2PLW4CGYB5ZCF3UMHAOUXSQ3L5YAIZNQND456IP)
(deployed in [ba1043…](https://stellar.expert/explorer/testnet/tx/ba1043e92fdc171d8f7c380438fa6ee2f55a34daa2577a46867efc85e22f5895),
minted to the old account in [44296e…](https://stellar.expert/explorer/testnet/tx/44296e2578a17c92588920640fc8a92c21a9be8174ad8f3f5429bc07f7f4a73b)).

## The problem

A normal Stellar account address (`G...`) *is* its Ed25519 public key, so the
key guarding the money is public from the day the account is made. That's safe
today. A large enough quantum computer could turn a public key into the private
key and sign for the account.

Stellar's Quantum Preparedness Plan adds quantum-safe (ML-DSA) signers to `G...`
accounts in Q1 2027. Until then, the only way to put money that already exists
behind a quantum-safe key is to move it into a contract account that checks
ML-DSA signatures, which Protocol 30 (CAP-87) made possible. Doing that by hand
means making an ML-DSA key (no normal wallet makes one), deploying a contract
account, moving every asset one by one while keeping XLM back for fees, and
closing the old account. Miss a step and money stays behind on the exposed key.

## What OmniSafe does

1. **Lists everything** the old account holds: XLM and classic tokens from the
   account itself, plus any token that lives only on Soroban, which the owner
   adds by contract ID (see below).
2. **Makes two ML-DSA-87 keys** in the browser: a main key for everyday use and
   a backup key kept offline.
3. **Checks what the one signature would authorize**, before anything is
   signed. The move's simulation shows every call the old account's signature
   covers. OmniSafe refuses to sign unless that is exactly the mover's
   `migrate` plus, for each asset, one transfer of its full balance from the
   old account into the safe, with nothing nested inside any transfer.
4. **Moves everything in one signed transaction.** The old wallet signs once.
   The mover contract creates the owner's safe and moves the full balance of
   every token, plus all XLM above the minimum the account must keep, and
   checks on-chain that every listed token balance in the old account is now zero.
5. **Closes the old account** in a second, optional transaction. Its last XLM
   (the minimum balance Stellar requires an open account to keep) goes to a
   `G...` address the owner picks, because Stellar doesn't let an account be
   closed into a contract.
6. **Checks that nothing was left behind**, and shows the result. Soroban
   token balances are read on-chain again after the close, because closing an
   account doesn't remove them.

From then on the money can only be moved with the owner's ML-DSA-87 signature.

### Tokens that live only on Soroban

Most tokens on Stellar are classic assets: the account holds them through a
trustline, Horizon lists them in the account's balances, and closing the
account requires them to be gone. A token written as its own Soroban contract
is different. Its balances are data inside that contract, keyed by the
holder's address. Horizon doesn't list them, and nothing can find every such
token an address holds. Closing the `G...` account doesn't touch them either:
the balance stays at the old address, guarded by the exposed Ed25519 key.

So "the old account is closed" is not proof that nothing was left. OmniSafe
handles these tokens like this:

- The owner adds each one by its contract ID (`C...`). OmniSafe reads its
  symbol, decimals and balance from the contract itself.
- The mover moves it in full with everything else, and fails the whole move if
  any of it stays (`LeftBehind`).
- After the close, OmniSafe reads each one again from its contract and checks
  the old address holds zero.

The demo proves this on testnet with DSOR, a demo-only token
(`contracts/demo-token`) that has no classic asset behind it.

## The contracts

### Safe (`contracts/safe`)

A Stellar contract account. Every authorization it gives, for a token
transfer or any other call, runs `__check_auth`, which accepts only an
ML-DSA-87 signature by the owner's main key.

- **Keys proven at creation.** Both keys sign a setup message before the safe
  exists, so a mistyped key can't lock the money away.
- **Rotation.** The main key can replace itself, or replace the backup key.
  The new key must sign too.
- **Recovery.** If the main key is lost, the backup key and a new key start a
  recovery that only takes effect after a waiting period. The main key can
  cancel it during the wait, which protects against a stolen backup key.
- **Keys stored as fingerprints.** Two ML-DSA-87 public keys are 5,184 bytes.
  The safe stores 32-byte SHA-256 fingerprints to keep storage rent low; the
  full key travels with each signature and must match.

### Mover (`contracts/mover`)

Creates the owner's safe and moves their funds into it in one call. Stellar
allows one contract call per transaction, so doing it step by step would mean a
separate signed transaction for the deploy and for each token.

- One safe per owner. Its address is known before the move, so the app can
  show it first.
- Each listed token is moved in full, then checked to be zero in the old account.
- XLM is moved by amount, because the old account must keep its minimum balance.

## Proven on testnet (step 1)

Run with throwaway accounts on 2026-12-15, before the contracts were written:

| Question | Answer | Transaction |
| --- | --- | --- |
| Can an account be closed straight into a contract address? | No. The transaction format refuses a contract as the destination. | Refused before sending |
| Can a token move from a `G...` account to a contract address? | Yes, in full, with no trustline needed on the contract side. | [895b3e…](https://stellar.expert/explorer/testnet/tx/895b3eb424117ca233f8572fd323d9f9a91d606936928df02607bf7b4263da05) |
| Can all the XLM move? | No. The network keeps the minimum balance. | Refused in simulation |
| Can all XLM above the minimum move? | Yes. | [b3d601…](https://stellar.expert/explorer/testnet/tx/b3d60107abc41faf76c005515f1019d5e0a9a62cea0733cb796c83da5e49e04a) |
| Can the old account then be closed into a `G...` account? | Yes, after removing the empty trustline. The account is deleted. | [b4f099…](https://stellar.expert/explorer/testnet/tx/b4f099ecc19341fbaa18e5dac4aa5712edddb428c9775ba54cde7c799dd3c70d) |

## Measured cost

On testnet (from the run above):

| Transaction | Fee | Size |
| --- | --- | --- |
| Full move: create the safe, check both ML-DSA-87 key proofs, move 2 classic tokens, 1 Soroban token and XLM | 0.51 XLM | 31,548 bytes |
| Spend from the safe with one ML-DSA-87 signature | 0.0027 XLM | 8,208 bytes |

The per-transaction size limit is 132.1 KB. Most of the move's size is the two
2,592-byte keys and two 4,627-byte proofs, which appear once in the call and
once in its authorization.

CPU, from the contract tests:

| Call | CPU instructions | Share of the 400M per-transaction limit |
| --- | --- | --- |
| One ML-DSA-87 authorization by the safe | 4,337,222 | 1.1% |
| Full move: create the safe, check both key proofs, move 3 tokens | 10,499,353 | 2.6% |

**A cost we found and fixed:** the first testnet move cost 44.6 XLM. Almost
all of it was storage rent: each new safe was extending the lifetime of the
shared safe code, and Stellar charges rent on code by its size in memory. Each
safe now extends only its own small record, and the shared code is extended
once at deployment. The move dropped to 0.41 XLM.

## What the tests prove

`cargo test` runs 29 tests (safe 16, mover 9, demo token 4), with real
ML-DSA-87 keys and signatures.

Safe:
- The main key authorizes; the backup key and other keys don't.
- A signature with one flipped bit is refused, and a signature only covers its own payload.
- Creation fails unless both keys sign, and if they're the same key.
- Key changes need the safe's own authorization.
- Rotation moves authorization to the new key, which must sign too.
- Changing the backup key stops the old backup from starting a recovery.
- Recovery waits out the delay, can be cancelled by the main key, and can't be replayed.

Mover:
- One call creates the safe at the predicted address and moves every listed token in full and the given XLM.
- The new safe accepts only the main key.
- A token that lives only on Soroban moves in full alongside the classic ones.
- A token that doesn't fully leave the old account (a test token that keeps 1 unit back) fails the whole move with `LeftBehind`, and nothing moves, not even the tokens listed before it.
- XLM can't be listed as "move in full"; a bad key proof or a missing owner signature moves nothing.
- One safe per owner.

`npm test` runs 15 offline tests of the JavaScript client:
- ML-DSA-87 key and signature sizes, the `omnisafe/v1` context, a flipped bit failing, and the signed messages matching the same vectors the Rust tests check.
- Balances parse exactly, including the largest possible classic balance, which floating point would round.
- What the move's signature authorizes: the exact expected tree passes; a token that asks for more authorization inside its transfer, an unlisted contract, a transfer to anywhere but the safe, a wrong amount, a missing token, a different root call or another owner is each refused.

## How to run

### Requirements

- Rust through [rustup](https://rustup.rs). `rust-toolchain.toml` pins Rust
  1.97.0 with the `wasm32v1-none` target, and rustup installs it on the first
  build.
- [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1

With these exact versions the build reproduces the deployed contracts byte for
byte: `stellar contract build` prints the same Wasm hashes as
`deployments/testnet.json` (safe `61a24c17…`, mover `a136ba26…`), so anyone can
check that the code on testnet is this code.

### Build and test

```bash
git clone https://github.com/Mhiah/OmniSafe
cd OmniSafe
rustup target add wasm32v1-none
stellar contract build   # the mover's tests deploy the built safe
cargo test
```

### Run the whole move on testnet

Needs Node.js 22.12 or later. Uses throwaway testnet accounts only; nothing
touches your own wallet.

```bash
npm install
npm run demo
```

It makes an account holding XLM, two classic tokens and one Soroban-only
token, lists everything in it, makes the ML-DSA-87 keys, checks what the one
signature would authorize, moves everything into a safe with it, spends
from the safe with the main key and with a wrong key, closes the old account,
then checks that nothing was left behind. It prints a link for every
transaction and saves them to `docs/evidence/demo-latest.json`. It exits with
an error if any check fails.

It uses the contracts already deployed on testnet (`deployments/testnet.json`).
If your build of the safe differs, or testnet has been reset, it deploys your
build first.

### Deployed on testnet

| Item | Value |
| --- | --- |
| Mover contract | [`CCPQWLMVDGGDO44E2N4SCQUJNB3ASZGP22SX4US2O2XJM4SZXZIPPAJ6`](https://stellar.expert/explorer/testnet/contract/CCPQWLMVDGGDO44E2N4SCQUJNB3ASZGP22SX4US2O2XJM4SZXZIPPAJ6) |
| Safe Wasm hash | `61a24c17796b49908a06b19566523b66951e9fd0da9674404ed8b00a03314b97` |
| Safe made in the run above | [`CBFW5K6ZHHMBNNUEAED4WCPGAAWHUWOPG5NEENLNDPTRXVXKILDK7KI5`](https://stellar.expert/explorer/testnet/contract/CBFW5K6ZHHMBNNUEAED4WCPGAAWHUWOPG5NEENLNDPTRXVXKILDK7KI5) |

## Project layout

| Path | What it is |
| --- | --- |
| `contracts/safe` | The ML-DSA-87 contract account |
| `contracts/mover` | Creates the safe and moves the funds in one call |
| `contracts/demo-token` | Demo only: a token that lives purely on Soroban, used by the demo and the mover tests |
| `scripts/demo.mjs` | The one-command testnet demo |
| `scripts/lib/omnisafe.mjs` | Client library: ML-DSA-87 keys, signed messages, list, move, spend, close |
| `scripts/prove-facts.mjs` | The step 1 testnet checks the design rests on |
| `deployments/testnet.json` | Deployed contract IDs and their transactions |
| `docs/evidence/` | Saved results of every testnet run |
| `docs/MESSAGES.md` | Exact bytes each key signs |
| `AGENTS.md` | Short guide for agents and judges |

## Known limits

- **Only the safe's own authorization is post-quantum.** The Stellar
  transaction that carries it is still signed by its submitter with Ed25519,
  as every Stellar transaction is today.
- **The last ~1 XLM can't go into the safe.** An open account must keep a
  minimum balance, and a closing account can only send it to another `G...`
  account. OmniSafe shows this amount plainly and lets the owner choose where it goes.
- **The move itself is signed with the old Ed25519 key.** That's safe today,
  because no quantum computer can forge it yet. It's the last time that key is used.
- **Keys live in software.** Most wallets and hardware devices don't create
  ML-DSA keys yet.
- **Soroban-only tokens must be listed by the owner.** Nothing on Stellar can
  list every Soroban token an address holds, so OmniSafe moves and checks the
  ones the owner adds. A Soroban token nobody lists is not moved, and the
  completeness check can't know it exists.
- **A token that needs the issuer's approval may block the move.** If a token
  won't let the safe receive it, the whole move fails and nothing moves.
- **If both keys are lost, the money is stuck.** Nobody can move it.
- **Not audited.** Testnet only. Don't use it with real funds.

## Built with

- [Soroban Rust SDK 30.0.0](https://crates.io/crates/soroban-sdk)
- [CAP-87: ML-DSA Signature Verification](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)
- [`ml-dsa`](https://crates.io/crates/ml-dsa) (Rust tests only, to make real keys and signatures)
- [`@noble/post-quantum`](https://www.npmjs.com/package/@noble/post-quantum) 0.8.0 (ML-DSA-87 keys and signatures in JavaScript)
- [`@stellar/stellar-sdk`](https://www.npmjs.com/package/@stellar/stellar-sdk) 17.5.0
