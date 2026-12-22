# OmniSafe: guide for contributors

How to build, test and change this repo, for people and coding agents.
[README.md](README.md) explains the idea, the result and the limits, and links
to the detail in `docs/`: results, design, testing, verifying and the web app.
[docs/MESSAGES.md](docs/MESSAGES.md) has the exact bytes
each key signs.

OmniSafe moves everything in an existing Stellar account (`G...`) into a
contract account that only an ML-DSA-87 post-quantum signature can spend from
(Protocol 30, CAP-87). Testnet only. Not audited.

## Layout

| Path | What it is |
| --- | --- |
| `contracts/safe` | The ML-DSA-87 contract account (`__check_auth`, rotation, backup change with a wait, recovery) |
| `contracts/mover` | Creates the safe and moves the funds in one call |
| `contracts/demo-token` | Demo only: a token that lives purely on Soroban (no trustline), used by the demo and the mover tests |
| `crates/omnisafe-sdk` | Read-only Rust library: holdings, what a move allows, records checked against the chain |
| `crates/omnisafe-cli` | `omnisafe`, the command line over it |
| `scripts/lib/omnisafe.mjs` | JavaScript client for Node.js and the browser: keys, messages, listing, authorization check, move, spend, key changes, close |
| `scripts/demo.mjs` | The one-command testnet demo |
| `scripts/verify-claims.mjs` | Rechecks the claims in the README and docs with no keys (`npm run verify`) |
| `scripts/test/` | Offline client tests, and the message vectors shared with the Rust tests |
| `web/src/`, `web/test/`, `web/e2e/` | The web app, its offline tests, and its browser test on testnet |
| `deployments/testnet.json` | The deployed contracts, their Wasm hashes and transactions |
| `docs/evidence/` | Saved results of testnet runs |

The rest is in [docs/DESIGN.md](docs/DESIGN.md#project-layout).

## Requirements

- Rust 1.97.0 with the `wasm32v1-none` target, pinned by `rust-toolchain.toml`
  (rustup installs it on first use). This exact version rebuilds the contracts
  to the Wasm hashes in `deployments/testnet.json`; another gives different
  bytes.
- Stellar CLI 30.0.1. `soroban-sdk` 30 refuses to build Wasm without it. Don't
  set `STELLAR_CLI_VERSION` by hand to get past that check.
- Node.js 22.12 or later.

No environment variables or secrets are needed.

## Build and test

```bash
stellar contract build   # first: the mover's tests deploy the built safe
cargo test               # contracts (unit, invariant, fuzz, replay), Rust SDK and command line
npm install
npm test                 # client and web app, offline
npm run build:web        # the web app; fails if an unlisted package is bundled
npm run verify           # rechecks the README and docs; --quick skips the test suites
```

On testnet, with throwaway accounts only:

```bash
npm run demo             # the whole move, with a check after each step
npm run e2e:web          # the web app's journey in headless Chromium, 3 to 5 minutes
```

`npm run e2e:web` needs
`npx playwright install --with-deps --only-shell chromium` once.

Run the first block before every pull request. Run the demo when a contract or
the client's logic changes, and the browser test when the web app changes.

Other commands:

```bash
cargo test cost -- --nocapture   # measured CPU and memory costs
npm run dev:web                  # the web app at http://127.0.0.1:8790
npm run browser-proof            # the client's browser checks at http://127.0.0.1:8787/proof.html
npm run build:site               # site/, exactly what the live site serves
npm run check:live               # the live site's headers, previews, icons and caching
```

Coverage (needs `cargo install cargo-llvm-cov`). The contracts and the Rust SDK
are measured apart; CI compares them with `docs/coverage.json` and
`docs/coverage-sdk.json`:

```bash
cargo llvm-cov --workspace --exclude omnisafe-sdk --exclude omnisafe-cli --ignore-filename-regex '(test|fuzz|invariant|replay)\.rs$' --json --summary-only --output-path cov.json
node scripts/coverage-check.mjs cov.json         # --write to update docs/coverage.json
cargo llvm-cov -p omnisafe-sdk -p omnisafe-cli --ignore-filename-regex 'contracts/|/tests/' --json --summary-only --output-path sdk.json
node scripts/coverage-check.mjs sdk.json --sdk   # --write to update docs/coverage-sdk.json
```

## Rules for changes

**Contracts**

- Every function that moves money or changes a key keeps a test for its
  success case and for each way it can be refused.
- The mover must leave every listed token at zero in the old account, or fail.
- `contracts/safe` and `contracts/mover` are deployed from an attested release.
  Any change to them changes their Wasm hash, so it ships as a new release: tag
  `vX.Y.Z`, let the Release workflow build and attest it, then run
  `node scripts/deploy-release.mjs vX.Y.Z`. Never deploy contracts built
  locally.
- The signed message formats are fixed by `docs/MESSAGES.md` and
  `scripts/test/vectors.json`, which the Rust and JavaScript tests both check.
  If a format changes, update all three together.
- CI fails on any Scout finding not in `docs/scout/reviewed.json`. Read the
  finding, then fix it or add it there with the decision and the reason.

**Rust SDK and command line**

- They stay read-only: no signing, sending or key making, no secret as an
  input, testnet only.
- Keep them separate from the JavaScript client. They are there to catch its
  mistakes, so don't port its code or share logic with it.
- An answer that is missing or not understood is an error, never "nothing
  there". Errors never repeat what could be a secret key
  (`Error::not_a`).
- A new check in `verify` needs a test that makes it fail.

**Client and web app**

- `scripts/lib/omnisafe.mjs` must run in a browser: no `node:*` imports and no
  `Buffer`. Use Web Crypto for randomness, `@noble/hashes` for SHA-256 and
  `Uint8Array` for bytes.
- Time limits, and the decision that a transaction has expired, come from
  testnet's ledger times, never from the device's clock.
- A package added to the web app's bundle goes in `web/bundle-packages.json`
  with the reason it is there.

**Keys and secrets**

- Never print, log, commit or send anywhere a seed, a secret key, backup words
  or a Stellar secret key (`S...`). Show public-key fingerprints only.
- Keys made in the browser use `crypto.getRandomValues`. They stay in memory
  and in the backup the user saves, never in browser storage, analytics or
  error reports.
- No `.env` files in the repo. Evidence and migration records hold public data
  only.

**Claims**

- Don't say a feature works without a passing test or a real testnet run. Link
  the transaction when there is one.
- When code or the deployment changes, keep the numbers and quoted output in the
  README and `docs/` current. `npm run verify` checks them.
- A new claim in the README gets a row in
  [docs/EVIDENCE.md](docs/EVIDENCE.md), with its proof.
