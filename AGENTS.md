# OmniSafe — guide for agents and judges

## What this repo is

A tool that moves everything in an existing Stellar account (`G...`) into a
contract account that can only be spent from with an ML-DSA-87 post-quantum
signature (Protocol 30, CAP-87). See README.md for the idea and design, and
docs/MESSAGES.md for the exact signed bytes.

## Layout

| Path | What it is |
| --- | --- |
| `contracts/safe` | The ML-DSA-87 contract account (`__check_auth`, rotation, backup change with a wait, recovery) |
| `contracts/mover` | Creates the safe and moves the funds in one call |
| `contracts/demo-token` | Demo only: a token that lives purely on Soroban (no trustline), used by the demo and mover tests |
| `scripts/lib/omnisafe.mjs` | JavaScript client for Node.js and the browser: keys, messages, list, authorization check, move, spend, key changes, close |
| `scripts/demo.mjs` | One-command testnet demo |
| `scripts/verify-claims.mjs` | Rechecks the README's claims with no keys (`npm run verify`) |
| `scripts/test/` | Offline JavaScript tests and the shared message vectors |
| `scripts/browser/` | Browser proof page: the same client in a web page, with a testnet move |
| `docs/MESSAGES.md` | Exact bytes each key signs |
| `docs/HANDOVER.md` | Project notes from 2026-12-15 (a snapshot; README.md is current) |
| `CLAUDE.md` | Extra rules for Claude Code sessions |

## Requirements

- Rust 1.97.0 with the `wasm32v1-none` target, pinned by `rust-toolchain.toml`
  (rustup installs it on first use). This exact version rebuilds both contracts
  to the Wasm hashes in `deployments/testnet.json`; a newer Rust gives different
  bytes, and the demo would then redeploy.
- Stellar CLI 30.0.1

## Build and test

```bash
rustup target add wasm32v1-none
stellar contract build   # must come first: the mover's tests deploy the built safe
cargo test               # 42 tests, incl. the "nothing left behind" invariant, the forged-signature fuzz test and the replay of a real testnet account
```

JavaScript client tests (offline, no network):

```bash
npm install
npm test     # 129 tests (42 client, 87 web app)
npm run e2e:web  # the web app's journey on testnet, in headless Chromium (about a minute; needs `npx playwright install --with-deps --only-shell chromium` once)
npm run build:site   # site/, exactly what Vercel serves (vercel.json)
npm run check:live   # the live site's headers, preview tags, icons and caching
```

To recheck every claim in README.md with no keys (build hashes, tests,
deployed hashes, attestations, every linked transaction, every migration
record):

```bash
npm run verify           # exits 1 if any claim fails; --quick skips the test suites
```

Contract coverage (needs `cargo install cargo-llvm-cov`; CI checks
`docs/coverage.json` against it):

```bash
cargo llvm-cov --workspace --ignore-filename-regex '(test|fuzz|invariant|replay)\.rs$' --json --summary-only --output-path cov.json
node scripts/coverage-check.mjs cov.json   # --write to update docs/coverage.json
```

The JavaScript tests check the same message vectors as the Rust tests
(`scripts/test/vectors.json`), so the contract and the client build identical
signed bytes.

The client must stay browser-safe: no `node:*` imports and no `Buffer` in
`scripts/lib/omnisafe.mjs` (Web Crypto for randomness, `@noble/hashes` for
SHA-256, `Uint8Array` for bytes). `npm run browser-proof` bundles it with
esbuild and serves a page at http://127.0.0.1:8787/proof.html that runs 18
checks, including a testnet move.

To print measured CPU and memory costs:

```bash
cargo test cost -- --nocapture
```

## Run the demo on testnet

Needs Node.js 22.12 or later. Throwaway accounts only.

```bash
npm install
npm run demo
```

Exit code 0 means every check passed. Results and transaction hashes go to
`docs/evidence/demo-<start time>.json` (copied to `demo-latest.json`), and the
migration record to `docs/evidence/record-latest.json`. `npm run demo:publish`
also pushes the record to github.com/Mhiah/omnisafe-records (needs push
rights; `scripts/publish-record.mjs`). A record holds public data only.
`npm run keep-alive` extends the shared deployment's lifetime. Deployed contract IDs are in
`deployments/testnet.json`; the demo redeploys if your safe build differs or
testnet was reset (that needs a built `target/`, so run `stellar contract build` first).

No environment variables or secrets are needed.

## Verified build

The testnet contracts are the files of GitHub release v0.1.0, built and
attested by `.github/workflows/release.yml` on a `v*` tag, and deployed with
`node scripts/deploy-release.mjs v0.1.0` (which checks the sums and the
attestation first). Check them with no keys:

```bash
stellar contract info build --contract-id CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A --network testnet
gh release download v0.1.0 --repo Mhiah/OmniSafe
gh attestation verify omnisafe_mover.wasm --repo Mhiah/OmniSafe
```

A change to either contract needs a new tag, release and deployment, so the
code and what is deployed never differ.

## Status

Done: contracts, tests, Scout in CI, the attested release v0.1.0 and its
testnet deployment, the one-command demo (24 checks,
including every key change, the deployment's lifetime and issuer approval),
`node scripts/prove-issuer-approval.mjs` for tokens that need the issuer's
approval (5 checks), and the browser proof (18 checks). The web app is not
built yet; README.md lists what else is open under "What's not done yet".

## Rules for changes

- Every function that moves money or changes a key keeps a test for its
  success case and each way it can be refused.
- The mover must leave every listed token at zero in the old account, or fail.
- No secrets in the repo: no seeds, secret keys or `.env` files.
