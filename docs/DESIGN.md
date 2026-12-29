# Design

How the move works, what each key can do, and why it is built this way. What
isn't done or can't be done is in the README's [limits](../README.md#limits).

- [How it works](#how-it-works)
- [Security model](#security-model)
- [Tokens that live only on Soroban](#tokens-that-live-only-on-soroban)
- [The contracts](#the-contracts)
- [Why our own safe, not OpenZeppelin's smart account](#why-our-own-safe-not-openzeppelins-smart-account)
- [Other projects we found](#other-projects-we-found)
- [Measured cost](#measured-cost)
- [Project layout](#project-layout)
- [Built with](#built-with)

## How it works

The whole move is two transactions from the old wallet. Everything after that
is authorized by ML-DSA-87.

| # | Transaction | Signed by | What happens on-chain |
| --- | --- | --- | --- |
| 1 | `mover.migrate(owner, main key + proof, backup key + proof, recovery delay, tokens, XLM amount)` | the old `G...` key, once | The mover deploys the owner's safe at an address known in advance (one per owner). The safe's constructor checks that both ML-DSA-87 keys signed its setup message. The mover then transfers the full balance of each listed token and the given XLM from the old account to the safe, and fails the whole transaction if any listed token still has a balance in the old account. |
| 2 | `changeTrust(limit 0)` for each classic token, then `accountMerge` | the old `G...` key (optional) | Removes the now-empty trustlines and deletes the old account. Its last XLM goes to a `G...` address the owner chooses. |
| — | Any spend or key change on the safe | the safe's main ML-DSA-87 key (or the backup key, for recovery) | Soroban asks the safe to approve, which runs its `__check_auth`. It accepts only an ML-DSA-87 signature by the main key over Soroban's 32-byte authorization payload, which binds the network, a nonce, an expiry ledger and the exact calls. |

The client side (`scripts/lib/omnisafe.mjs`) does the rest: it reads the
account, makes the keys, works out how much XLM can move (everything above the
minimum balance, minus the most the transaction could charge), checks the
authorization before signing, signs the safe's authorizations with ML-DSA-87,
and runs the completeness checks.

**A slow network never gives a wrong answer.** Every transaction carries a
time limit (2 minutes). If the network hasn't confirmed one after about a
minute, it may still land, so the client doesn't call it failed and doesn't
send it again. It keeps looking until testnet has closed a ledger past the
time limit without it. Both the limit and that decision use testnet's own
ledger times, never the device's clock: a slow clock would cut the time to
sign short, and a fast one would call a transaction expired while it could
still land. So the answer is that it succeeded, that it failed on-chain, or
that it expired without being included, which means nothing happened and it is
safe to send again. If testnet can't say yet, the client says that instead. A transaction the network refuses outright says so in
the same words.

## Security model

What each key can do with a safe, as the contract enforces it:

| Action | Who can do it | Takes effect | Who can stop it |
| --- | --- | --- | --- |
| Spend, or any call that needs the safe's approval | the main key | at once | nobody |
| Rotate the main key | the main key, and the new key signs too | at once | nobody |
| Start a backup change | the main key, and the new backup key signs too | after the recovery delay, when anyone calls `finish_backup_change` | the current backup key (`cancel_backup_change`); a finished recovery also drops it |
| Start a recovery (main key lost) | the backup key and the new main key, both signing | after the recovery delay, when anyone calls `finish_recovery` | the main key (`cancel_recovery`) |

- **Every key change is proven by a signature** over a message bound to the
  network, the safe, the action and the safe's current nonce
  ([`docs/MESSAGES.md`](MESSAGES.md)). The nonce moves on with every
  change, so a signed message works once.
- **A stolen backup key** can start a recovery, but the owner's main key
  cancels it during the wait. The thief can start another, and can also cancel
  every attempt to replace the backup key, because the backup key's veto is
  what protects the owner from a stolen main key. So the way out is to cancel
  the recovery and then send everything to another account the owner controls.
- **A stolen main key** can spend at once; nothing in a single-key account can
  prevent that. What it can't do any more is quietly swap the backup key: the
  change waits, and the owner's backup key cancels it. The owner can also use
  the backup key to recover, though a thief holding the main key can cancel
  that recovery.
- **What the old wallet signs.** One authorization, checked before signing:
  `migrate`, plus one full transfer per asset from the old account to the
  safe. A listed Soroban token runs its own code during the move, so the
  client refuses to sign if that token asks for anything more.
- **What the main key signs.** Sending a token from the safe also runs that
  token's code, so a hostile one could ask the same signature to cover the
  safe's XLM or a new main key. The safe's contract accepts whatever its main
  key signed, so the client stops this before signing: the approval must be
  for exactly the call that was asked for, compared byte for byte, with
  nothing under it (`safeAuthProblems`). Key changes get the same check. A
  token that really needs a second approval to be sent can't be sent with
  this client. The one exception is a swap (`scripts/lib/swap.mjs`, not in the
  web app): the exchange's payment may sit under it, once, compared the same
  way ([a real one](RESULTS.md#a-swap-from-the-safe)).
- **Only the safe's own authorization is post-quantum.** The transaction that
  carries it is still signed by its submitter with Ed25519, as every Stellar
  transaction is today.

## Tokens that live only on Soroban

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

Two contracts do the work. A third is a token for the demo and the tests.

### Safe (`contracts/safe`)

A Stellar contract account. Every authorization it gives, for a token
transfer or any other call, runs `__check_auth`, which accepts only an
ML-DSA-87 signature by the owner's main key, made with the context string
`omnisafe/v1`.

- **Keys proven at creation.** Both keys sign a setup message before the safe
  exists, so a mistyped key can't lock the money away. Main and backup must
  differ at creation (the [security review](SECURITY-REVIEW.md#4-one-key-can-become-both-main-and-backup)
  shows the one way they could later match).
- **Rotation.** The main key can replace itself at once. The new key must sign too.
- **Backup change, with a wait.** The main key can replace the backup key, but
  the change only takes effect after the same waiting period as a recovery,
  and the current backup key can cancel it during the wait.
- **Recovery.** If the main key is lost, the backup key and a new key start a
  recovery that only takes effect after the waiting period. The main key can
  cancel it during the wait. A finished recovery also drops any backup change
  still pending, because the old main key started it.
- **Keys stored as fingerprints.** Two ML-DSA-87 public keys are 5,184 bytes.
  The safe stores 32-byte SHA-256 fingerprints to keep storage rent low; the
  full key travels with each signature and must match.
- **Rent.** Each call extends only the safe's own record. Anyone can call
  `extend()` to keep the safe and the shared safe code alive longer.

### Mover (`contracts/mover`)

Creates the owner's safe and moves their funds into it in one call. Stellar
allows one contract call per transaction, so doing it step by step would mean a
separate signed transaction for the deploy and for each token.

- One safe per owner. Its address is known before the move, so the app can
  show it first.
- Each listed token is moved in full, then checked to be zero in the old
  account; otherwise the whole move fails (`LeftBehind`).
- XLM is moved by amount, because the old account must keep its minimum
  balance. Listing the XLM token "in full" is refused (`XlmNotAllowedInFull`).

### Demo token (`contracts/demo-token`)

Demo only. A minimal SEP-41 token that exists purely on Soroban, with no
classic asset behind it. The demo and the mover tests use it to prove that the
move takes such tokens and that the completeness check reads them on-chain.
Its admin can mint freely; it is not for real value.

## Why our own safe, not OpenZeppelin's smart account

OpenZeppelin's [Stellar contracts library](https://github.com/OpenZeppelin/stellar-contracts)
has an audited smart account (`packages/accounts`). We checked whether the safe
should be built on it instead, against
[v0.8.0](https://github.com/OpenZeppelin/stellar-contracts/releases/tag/v0.8.0)
(released 2026-10-20, on soroban-sdk 30.0.0, the same as ours), on 2026-12-17.
We kept our own safe, for these reasons:

- **It has no ML-DSA verifier.** Its signers are a `Delegated` address or an
  `External` verifier contract plus key bytes
  ([`storage.rs`](https://github.com/OpenZeppelin/stellar-contracts/blob/main/packages/accounts/src/smart_account/storage.rs)),
  and the verifiers it ships are Ed25519 and WebAuthn
  ([`verifiers/`](https://github.com/OpenZeppelin/stellar-contracts/tree/main/packages/accounts/src/verifiers));
  the repository has no file or folder named for ML-DSA, Dilithium or
  post-quantum.
- **An ML-DSA-87 key doesn't fit its signer.** An `External` signer's key is
  capped at 256 bytes (`MAX_EXTERNAL_KEY_SIZE` in
  [`smart_account/mod.rs`](https://github.com/OpenZeppelin/stellar-contracts/blob/main/packages/accounts/src/smart_account/mod.rs));
  an ML-DSA-87 public key is 2,592 bytes. It would have to be stored as a
  hash, with the full key sent in every signature.
  [pq-kit](https://github.com/iamsenpaimarie/pq-kit) (unaudited) does this on
  testnet, and a [request for an ML-DSA verifier](https://github.com/OpenZeppelin/stellar-contracts/issues/1014)
  in the library itself has been open since 2026-12-04. Today the ML-DSA-87
  check would still be our own or a third party's verifier contract, and that
  check is the part that matters here. The audits
  ([`audits/`](https://github.com/OpenZeppelin/stellar-contracts/tree/main/audits),
  smart accounts reviewed in v0.5.0 to v0.8.0) would not cover it.
- **The safe must never accept a quantum-vulnerable key.** A `G...` address is
  an Ed25519 key. OpenZeppelin's account can add a `Delegated` address as a
  signer by design; ours has no way to add any signer that isn't ML-DSA-87, so
  "only quantum-safe keys can move these funds" holds because of the code, not
  because of how an account was configured.
- **Recovery has to be quantum-safe too.** OpenZeppelin's package has an
  audited social-recovery policy with a waiting period
  ([`social_recovery.rs`](https://github.com/OpenZeppelin/stellar-contracts/blob/main/packages/accounts/src/policies/social_recovery.rs)),
  but its guardians are addresses, and a `G...` guardian is again an Ed25519
  key. Each guardian would have to be an ML-DSA account of its own. The
  safe's backup key is an ML-DSA-87 key held by the owner, so recovery, like
  every other step, needs a quantum-safe signature
  ([Security model](#security-model)).
- **Small enough to read.** The safe is one file of about 400 lines of code
  (`contracts/safe/src/lib.rs`), checked by its tests, the forged-signature
  fuzz test and Scout.

What this costs, said plainly: OpenZeppelin's account is audited and ours is
not. If OpenZeppelin ships an ML-DSA verifier, building the safe on it is worth
looking at again.

## Other projects we found

The closest projects we found, and what their own repositories say they do (the
first five checked on 2026-12-19, the rest on 2026-12-16):

| Project | What it does | Moves an existing account? |
| --- | --- | --- |
| [Lattice Will](https://github.com/Afar88/lattice-will) | ML-DSA-65 vault with heirs | Yes, in one transaction: its factory creates the vault and moves a list of assets into it. Its app passes XLM and USDC. Its README describes no step that closes the old account. |
| [STEQ Wallet](https://github.com/muammeryldrm42/STEQ-WALLET) | ML-DSA-87 wallet, live on mainnet | Yes, from the old wallet's recovery words. Each asset is its own transaction, and the old account stays open with up to 4 XLM to pay fees. Changing the vault's key later can close it. |
| [Lifeboat](https://github.com/codemagician1949/lifeboat) | Account with guardians; ML-DSA-65 keys guard rescue and rule changes | Yes, XLM and USDC, one transfer each. The old account keeps its minimum reserve. |
| [Turq](https://github.com/isaacnewton123/turq-wallet) | ML-DSA-65 wallet with a quantum-exposure audit of `G...` accounts | Its README says the audit then guides a move into its contract account. |
| [LumenWipe](https://github.com/LumenWipe/lumenwipe) | Empties and closes any Stellar account, including offers and DeFi positions | Not into a quantum-safe account: it converts tokens to XLM and merges into a wallet or exchange address. |
| [Stellar PQC Migration Toolkit](https://github.com/devprom6/stellar-pqc-toolkit) | Exposure scanner for `G...` accounts; plans for simulation and migration | No. Its own `PROJECT_STATUS.md` lists the migration orchestrator, the migration registry contract and the migration wizard as stubbed, and the code raises "not implemented". |
| [QuasarPQ](https://github.com/quasarpq-labs) | Quantum-exposure scanner and a hash-based (Merkle WOTS+) contract account | We found no step that moves an existing account's assets into it. It uses WOTS+, not ML-DSA. |
| [BellVault](https://github.com/Y1chenovo/bellvault-stellar), [Lattis](https://github.com/cecon123/lattis), [AegisPQ](https://github.com/mevlanayalcin/aegispq-stellar), [Veil-30](https://github.com/zlx2/veil-30), [OrbitGuard](https://github.com/dljsanz/orbitguard) | ML-DSA treasuries, vaults and agent accounts, several with CAP-84 deposit addresses | Their descriptions are about new vaults and accounts, not moving an existing one. |

How we searched: GitHub and a web search for Stellar ML-DSA, post-quantum and
migration projects on 2026-12-15, repeated on 2026-12-16 and 2026-12-19. New
projects appeared between those searches and more may since, so this list may be
incomplete. It shows what we found, not proof that nothing else exists. We read
what these projects publish; we did not run them. Crossmint has a
[guide on post-quantum wallet migration](https://www.crossmint.com/learn/post-quantum-wallet-migration)
(an article, dated 8 Dec 2026), not a tool.

## Measured cost

On testnet, from [the demo run](RESULTS.md#the-demo-run):

| Transaction | Fee | Size |
| --- | --- | --- |
| Full move: create the safe, check both ML-DSA-87 key proofs, move 2 classic tokens, 1 Soroban token and XLM | 0.76 XLM | 31,548 bytes |
| Spend from the safe with one ML-DSA-87 signature | 0.0027 XLM | 8,208 bytes |

The same move, the same size, cost 0.55 XLM in a run on 2026-12-16 on the
earlier deployment; the fee is what the network charged at the time.

Most of the fee is rent for the safe's storage, and its price moves: on 2026-12-22
the same move cost 161 test XLM ([why](BENCHMARKS.md#why-the-fees-are-so-high)).

The per-transaction size limit is 132.1 KB. Most of the move's size is the two
2,592-byte keys and two 4,627-byte proofs, which appear once in the call and
once in its authorization.

CPU, from the contract tests (`cargo test cost -- --nocapture`):

| Call | CPU instructions | Share of the 400M per-transaction limit |
| --- | --- | --- |
| One ML-DSA-87 authorization by the safe | 4,332,531 | 1.1% |
| Full move: create the safe, check both key proofs, move 3 tokens | 10,545,001 | 2.6% |

**A cost we found and fixed:** the first testnet move cost 44.6 XLM. Almost
all of it was storage rent: each new safe was extending the lifetime of the
shared safe code, and Stellar charges rent on code by its size in memory. Each
safe now extends only its own small record, and the shared code is extended
once at deployment. The move dropped to 0.41 XLM (with 2 tokens; 0.55 to
0.76 XLM with 3 tokens in later runs).

## Project layout

| Path | What it is |
| --- | --- |
| `contracts/safe` | The ML-DSA-87 contract account |
| `contracts/mover` | Creates the safe and moves the funds in one call |
| `contracts/demo-token` | Demo only: a token that lives purely on Soroban, used by the demo and the mover tests |
| `crates/omnisafe-sdk` | Read-only Rust library: holdings, what a move allows, and records checked against the chain |
| `crates/omnisafe-cli` | `omnisafe`, the command line over it |
| `scripts/lib/omnisafe.mjs` | Client library: ML-DSA-87 keys, signed messages, listing, the authorization check, move, spend, key changes, close |
| `scripts/lib/swap.mjs` | Swaps a token the safe holds on Soroswap. Not in the web app |
| `scripts/demo.mjs` | The one-command testnet demo |
| `scripts/benchmark.mjs` | Repeats the move with different holdings and measures each one ([Benchmarks](BENCHMARKS.md)) |
| `scripts/lib/record.mjs` | Builds the migration record of a move |
| `scripts/publish-record.mjs` | Pushes migration records to [`Mhiah/omnisafe-records`](https://github.com/Mhiah/omnisafe-records) |
| `scripts/keep-alive.mjs` | Extends the shared deployment's lifetime on testnet (`npm run keep-alive`) |
| `scripts/deploy-release.mjs` | Deploys on testnet from a GitHub release, after checking its sums and attestation |
| `scripts/prove-facts.mjs` | The testnet checks the design rests on |
| `scripts/prove-issuer-approval.mjs` | The testnet proof for tokens that need the issuer's approval |
| `scripts/prove-swap.mjs` | The testnet proof that a safe can swap |
| `scripts/test/` | Offline JavaScript tests and the message vectors shared with the Rust tests |
| `scripts/browser/` | The browser proof page (`npm run browser-proof`) |
| `web/spike/` | The wallet spike: a real wallet signs the move through Stellar Wallets Kit 2.8.0 (`npm run spike`; results in `docs/evidence/wallet-spike.json`) |
| `web/index.html`, `web/src/landing.css`, `web/images/` | The landing page: plain HTML and CSS, no scripts |
| `web/proof/index.html` | The [proof page](https://omnisafe.myacxt.site/proof/): the main claims and what proves them, in plain HTML with the landing page's styles |
| `web/app/index.html`, `web/src/` | The web app (React, Radix and Tailwind, built by esbuild): step flow, keys, wallet connection and every screen (`npm run dev:web`) |
| `web/test/` | Offline tests of the web app's flow, keys and wallet code |
| `web/e2e/` | Its browser tests on testnet (`npm run e2e:web`) |
| `web/design/` | Draws the design directions the web app was chosen from |
| `plans/web-app/` | The web app plan: screens, design rules, build order and decisions |
| `.npmrc` | `ignore-scripts=true`: no package runs its own install script |
| `scripts/verify-claims.mjs` | Rechecks the claims in the README and these pages with no keys (`npm run verify`) |
| `scripts/lib/mainnet-check.mjs` | Its mainnet part: compares the record of the one mainnet run with the chain |
| `scripts/scout-check.mjs` | Fails CI on any Scout finding not yet reviewed |
| `scripts/coverage-check.mjs` | Fails CI if `docs/coverage.json` (the coverage badge) no longer matches the tests |
| `scripts/snapshot-account.mjs` | Makes the real testnet account and saves its snapshot (`npm run snapshot-account`) |
| `contracts/mover/test_fixtures/real-account/` | That account's ledger snapshot, replayed by `cargo test` |
| `tools/rpc-snapshot/` | Built for this repo: saves a ledger snapshot from RPC, because `stellar snapshot create` 30.0.1 leaves out accounts, trustlines and code |
| `docs/upstream/` | Bugs found in Stellar tools, with reproductions (not reported upstream) |
| `.github/workflows/` | Build, Tests, Scout and Coverage on every branch push; Release (build, attest, publish) on a `v` tag |
| `docs/coverage.json` | Contract coverage, read by the badge and checked by CI |
| `docs/coverage-sdk.json` | The same for the Rust SDK and command line |
| `JUDGING.md`, `docs/EVIDENCE.md` | Each official criterion and each main claim, with its proof |
| `docs/EXTERNAL-VALIDATION.md` | Outside reviews (none yet) and what a reviewer needs |
| `docs/SECURITY-REVIEW.md`, `docs/BENCHMARKS.md` | The self-review and the measured moves |
| `docs/RESULTS.md`, `docs/DESIGN.md`, `docs/TESTING.md`, `docs/VERIFY.md`, `docs/WEB-APP.md` | The README's detail: testnet results, design, tests, how to check it all, and the web app |
| `docs/RUST-SDK.md` | The Rust SDK: before and after, decisions and limits |
| `docs/scout/reviewed.json` | Every Scout finding, with the decision and the reason |
| `deployments/testnet.json` | Deployed contract IDs, Wasm hashes and their transactions |
| `docs/evidence/` | Saved results of the testnet runs |
| `docs/MESSAGES.md` | Exact bytes each key signs |
| `docs/HANDOVER.md` | Project notes: what was built and decided, and when (the README and these pages are current) |
| `rust-toolchain.toml` | Pins Rust 1.97.0 so the build reproduces the deployed Wasm |
| `AGENTS.md` | Guide for contributors: build, test and the rules for changes |
| `LICENSE` | MIT |

## Built with

- [Soroban Rust SDK 30.0.0](https://crates.io/crates/soroban-sdk), Rust 1.97.0, [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1
- [CAP-87: ML-DSA Signature Verification](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)
- [`ml-dsa`](https://crates.io/crates/ml-dsa) 0.1.3 (in the Rust SDK to check signatures, and in the contract tests to make real keys and signatures)
- [`fips204`](https://crates.io/crates/fips204) 0.5.1 (Rust tests only: an independent ML-DSA library the fuzz test checks against)
- [`proptest`](https://crates.io/crates/proptest) 1.12.0 (Rust tests only: generates the accounts for the invariant test)
- In the Rust SDK and command line: [`stellar-xdr`](https://crates.io/crates/stellar-xdr) 30.0.0, [`stellar-strkey`](https://crates.io/crates/stellar-strkey) 1.0.0, [`ed25519-dalek`](https://crates.io/crates/ed25519-dalek) 2.2, [`serde`](https://crates.io/crates/serde), [`thiserror`](https://crates.io/crates/thiserror), [`ureq`](https://crates.io/crates/ureq) 2 and [`clap`](https://crates.io/crates/clap) 4
- `tools/rpc-snapshot` (built here; uses [`soroban-ledger-snapshot`](https://crates.io/crates/soroban-ledger-snapshot) 30.0.0, [`stellar-xdr`](https://crates.io/crates/stellar-xdr) 30.0.0, [`ureq`](https://crates.io/crates/ureq))
- [Scout](https://github.com/CoinFabrik/scout-audit) 0.3.19 and [`scout-actions`](https://github.com/CoinFabrik/scout-actions) v3.2 (security scan in CI)
- [`actions/attest-build-provenance`](https://github.com/actions/attest-build-provenance) v4.2.2 and the [GitHub CLI](https://cli.github.com) (build attestation and its check)
- [`cargo-llvm-cov`](https://github.com/taiki-e/cargo-llvm-cov) 0.9.4, installed in CI by [`taiki-e/install-action`](https://github.com/taiki-e/install-action) v2.91.3 (coverage)
- [`@noble/post-quantum`](https://www.npmjs.com/package/@noble/post-quantum) 0.8.0 (ML-DSA-87 keys and signatures in JavaScript)
- [`@noble/hashes`](https://www.npmjs.com/package/@noble/hashes) 2.5.0 (SHA-256 in JavaScript, in Node.js and the browser)
- [`@stellar/stellar-sdk`](https://www.npmjs.com/package/@stellar/stellar-sdk) 17.5.0, Node.js 22
- [esbuild](https://esbuild.github.io) 0.28.2 (development only: bundles the browser proof and the web app)
- [Playwright](https://playwright.dev) 1.66.0 (development only: the web app's end-to-end test, and drawing its preview image and icons)
- [Font Awesome Free](https://fontawesome.com) 7.3.1 icons in the web app ([CC BY 4.0](https://fontawesome.com/license/free))
- [Vercel](https://vercel.com) (static hosting and the security headers: [`vercel.json`](../vercel.json))
- The web app's own packages, each with the reason it is there: [`web/bundle-packages.json`](../web/bundle-packages.json)
