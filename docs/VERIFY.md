# Run it and verify it

How to build, test and run OmniSafe, and how to check what it claims without
trusting this repo's word for it. None of it needs a key or a wallet.

- [Requirements](#requirements)
- [Build and test](#build-and-test)
- [Run the whole move on testnet](#run-the-whole-move-on-testnet)
- [Recheck the claims in one command](#recheck-the-claims-in-one-command)
- [Check it by hand](#check-it-by-hand)
- [Verified build](#verified-build)
- [Rust SDK and command line](#rust-sdk-and-command-line)
- [Run the client in a browser](#run-the-client-in-a-browser)
- [Deployed on testnet](#deployed-on-testnet)
- [Keeping the deployment alive](#keeping-the-deployment-alive)
- [Troubleshooting](#troubleshooting)

## Requirements

- **Linux.** Tested on Ubuntu (under WSL on Windows). macOS should work but
  is untested; on Windows, use WSL rather than native Windows.
- **Rust** through [rustup](https://rustup.rs). `rust-toolchain.toml` pins Rust
  1.97.0 with the `wasm32v1-none` target, and rustup installs it on the first
  build.
- **[Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1.**
  `soroban-sdk` 30 needs it to build the contracts.
- **Node.js 22.12 or later**, for the client tests and the demo.
- **A current browser** (tested in Chromium 156), only for the browser proof.

With these exact versions the build reproduces the deployed contracts byte for
byte: `stellar contract build` prints the same Wasm hashes as
`deployments/testnet.json` (safe `7a420eb1…`, mover `eec90f21…`). See
[Verify it yourself](#check-it-by-hand).

On 2026-12-19 the commands in the README and on this page were followed from a fresh clone, with
empty cargo and npm caches, on Ubuntu with these tools already installed:
the build gave the deployed hashes, and every test, `npm run verify`, the demo,
the browser proof and the end-to-end test passed. The first try of the demo
stopped when testnet RPC denied an existing account; the client now waits that
out ([What the tests prove](TESTING.md#what-the-tests-prove)). On 2026-12-22 the README's
commands were followed from a fresh clone again and all of them worked
([times](BENCHMARKS.md#from-a-fresh-clone)).

**Environment variables: none.** No secrets, API keys or `.env` file are
needed. The demo makes throwaway testnet accounts and funds them from
Friendbot.

## Build and test

```bash
git clone https://github.com/Mhiah/OmniSafe
cd OmniSafe
stellar contract build   # first: the mover's tests deploy the built safe
cargo test               # 118 tests, about 4 minutes with the first build
npm install
npm test                 # 196 offline tests
```

The web app's commands and browser tests are on [its own page](WEB-APP.md).

## Run the whole move on testnet

```bash
npm run demo
```

It first checks that the shared deployment has at least 60 days of lifetime
left (and extends it if not). Then it makes an account holding XLM, two
classic tokens and one Soroban-only token, lists everything in it, makes the
ML-DSA-87 keys, checks that every token can reach the safe and what the one
signature would authorize, moves everything into a safe with it, spends from
the safe with the main key and with a wrong key, closes the old account, and
checks that nothing was left behind. Then it runs every key change on the
safe: rotate, a backup change cancelled by the backup key, a recovery
cancelled by the main key, and a backup change and a recovery each finished
after the 60-second wait.

It prints a link for every transaction, saves them to
`docs/evidence/demo-<start time>.json` (and a copy as `demo-latest.json`),
and exits with an error if any check fails. It also writes the run's
[migration record](RESULTS.md#migration-records) to `docs/evidence/record-latest.json`.
`npm run demo:publish` does the same and pushes the record to
[`Mhiah/omnisafe-records`](https://github.com/Mhiah/omnisafe-records); that
needs push rights to the repo, so for a run of your own use `npm run demo`, or
set `OMNISAFE_RECORDS_REMOTE` to a repo of yours.
It takes about 8 minutes, two of them the 60-second waits.

It uses the contracts already deployed on testnet (`deployments/testnet.json`).
If your build of the safe differs, or testnet has been reset, it deploys your
build first and updates that file.

## Recheck the claims in one command

One command rechecks what the README and these pages say about the code, testnet
and the one mainnet run, with no keys, no account and nothing sent: it only
builds, runs the tests and reads testnet, mainnet, GitHub's attestations and the
records repo.

```bash
npm ci
npm run verify              # or: npm run verify -- --quick, to skip the test suites
```

It needs the [requirements](#requirements), and exits with an error if
any claim fails. If a network drops a connection, it asks again (up to 4
times); a check that still can't run counts as a failure. Mainnet is read
through the public server `mainnet.sorobanrpc.com`; set `OMNISAFE_MAINNET_RPC`
to use another. Its output on 2026-12-22, which takes 2 to 3 minutes with everything already built:

```text
1. The code in this repo is the deployed code
   PASS  the contracts build
   PASS  the safe builds to the Wasm hash in deployments/testnet.json (7a420eb16eb7b58d…)
   PASS  the mover builds to the Wasm hash in deployments/testnet.json (eec90f2141f54be7…)

2. The tests pass
   PASS  cargo test: every contract, SDK and command-line test passes (118 passed)
   PASS  npm test: every client test passes (196 passed)

3. Testnet runs exactly that code, built and attested by GitHub
   PASS  the deployed mover has the mover hash (CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A)
   PASS  a safe it created runs the safe hash (CBIM75RRPRLRTK2A3QTWA2NY3GZNYXR33PMRQDBE63OMFJQZ6EETVQGC)
   PASS  GitHub's attestation for the mover names release v0.1.0, built by release.yml from Mhiah/OmniSafe (cec39f2)
   PASS  GitHub's attestation for the safe code names release v0.1.0, built by release.yml from Mhiah/OmniSafe (cec39f2)
   PASS  the mover and the safe code are live on testnet (not archived) (175 days left, 175 days left, 175 days left)

4. Every transaction linked in the README, docs and evidence happened, as described
   PASS  all 168 transactions exist on testnet (65 linked in the README, docs and website, the rest in docs/evidence and deployments) (168 found on Horizon)
   PASS  each succeeded or was refused exactly as the evidence says (refused spends failed on-chain, everything else succeeded)

5. Every migration record in Mhiah/omnisafe-records still holds on-chain
   PASS  the records repo lists records (3 records)
   PASS  2026-12-18T19-11-22Z-CD3IYV6A.json: old account closed, nothing at the old address, move on-chain (no Soroban-only token read at the old address: 0)
   PASS  2026-12-17T17-11-48Z-CBIM75RR.json: old account closed, nothing at the old address, move on-chain (DSOR read at the old address: 0)
   PASS  2026-12-17T16-09-03Z-CDG23MUM.json: old account closed, nothing at the old address, move on-chain (DSOR read at the old address: 0)

6. A separate checker, written in Rust, agrees
   PASS  omnisafe status: testnet runs the published contracts (6 checks)
   PASS  omnisafe verify-record --all: every amount, fee and signature in every record matches the chain (3 records, 62 checks)

7. The one mainnet run happened as its published record says
   PASS  the mainnet mover and the safe it made run the same code as testnet (CA4ILQGUWS54JN5UQHL7N3Z3FI3NNTXEWOHAASFBG4XSAHJ23QXSTREL)
   PASS  the mover and the safe code are live on mainnet (not archived) (119 days left, 119 days left, 119 days left)
   PASS  all 13 mainnet transactions happened as recorded: the backup key's spend failed, the rest succeeded and every recorded fee matches (13 found on Horizon)
   PASS  the move carries one signature and it allowed only the move: all 100 PROOF and the recorded XLM, into the safe (17637d…)
   PASS  nothing was left behind on mainnet: the old account is gone, the safe holds the 100 PROOF and every XLM is accounted for (50000800 of 50000800 stroops)

23 of 23 claims rechecked and true.
```

What it doesn't recheck, said plainly:
- the Scout scan (it needs Docker or Scout's own install) and coverage (it
  needs `cargo-llvm-cov`): GitHub runs both on every push; see their badges;
- why mainnet refused the backup key's spend: the chain shows that it failed, but
  servers keep the reason (`WrongKey`) for only about a week, so it is in
  [mainnet-proof.json](../deployments/mainnet-proof.json), recorded during the run;
- the measured costs, which `cargo test cost` and each transaction's fee on
  stellar.expert show;
- statements about other projects (the comparison, OpenZeppelin, the formal
  tools), which link their sources and say when they were checked.

The next section does the same checks by hand.

## Check it by hand

1. **GitHub built the deployed code from this repo.**
   `stellar contract info build --contract-id CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A --network testnet`
   names the attested GitHub run, and `gh attestation verify` checks the
   release files ([Verified build](#verified-build) shows both outputs).

2. **The deployed code is this code.** Build, then compare the hashes with the
   deployment file:

   ```bash
   stellar contract build          # prints the Wasm hash of each contract
   cat deployments/testnet.json    # safeWasmHash, moverWasmHash
   ```

3. **The code running on testnet has those hashes.** Download it and hash it:

   ```bash
   stellar contract fetch --network testnet \
     --id CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A -o mover.wasm
   stellar contract fetch --network testnet \
     --id CCUTFZGM6H5NEEJRFJIQX22BVGNQ27ZDLTX5KLQ4F4W5CCEBRSARWLKY -o safe.wasm
   sha256sum mover.wasm safe.wasm  # eec90f21…, 7a420eb1…
   ```

4. **Every transaction happened.** Each hash in the README, on these pages and
   in the files in `docs/evidence/` opens on
   [stellar.expert](https://stellar.expert/explorer/testnet).

5. **Run it again yourself** with `npm run demo`, and
   `node scripts/prove-issuer-approval.mjs` for tokens that need the issuer's
   approval, `node scripts/prove-swap.mjs` for a swap from the safe and
   `npm run browser-proof` for the browser. Each makes new
   accounts and a new safe, so you get your own transactions to check.

## Verified build

The contracts on testnet were not built on a laptop. GitHub built them from a
tagged commit, signed a record of that build, and the deployment was made from
exactly those files:

1. **Build.** Pushing the tag `v0.1.0` ran
   [`.github/workflows/release.yml`](../.github/workflows/release.yml)
   ([run](https://github.com/Mhiah/OmniSafe/actions/runs/50085307044)) on
   commit `cec39f2`. It builds both contracts with Rust 1.97.0 and Stellar CLI
   30.0.1, the same versions as every other workflow.
2. **Source in the Wasm.** Each contract carries
   `source_repo=github:Mhiah/OmniSafe` in its own metadata
   ([SEP-55](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0055.md),
   draft), so tools can find the build from the contract on-chain alone.
3. **Attestation.** [`actions/attest-build-provenance`](https://github.com/actions/attest-build-provenance)
   signs a [SLSA provenance](https://slsa.dev/provenance/v1) record for both
   files through GitHub's Sigstore service: which repo, commit, workflow and
   run made them.
4. **Release.** The two Wasm files and their SHA-256 sums are published as
   [release v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0).
5. **Deploy from the release.** [`scripts/deploy-release.mjs`](../scripts/deploy-release.mjs)
   downloads the release, checks each file against its SHA-256 sum and with
   `gh attestation verify`, uploads exactly those bytes to testnet, checks the
   network reports the same hashes, then deploys the mover.

| Contract | Wasm SHA-256 |
| --- | --- |
| Safe | `7a420eb16eb7b58d939503c18720013f3d39f71ac77a017bcfb7f1262b3da095` |
| Mover | `eec90f2141f54be7d00ccea4fe7cd5501620318f502efaa9ab371d310397a031` |

**Check it from the contract on-chain**, with no keys and no download
(output from 2026-12-17, colours removed):

```console
$ stellar contract info build --contract-id CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A --network testnet
⚠️  This command displays information about the GitHub Actions run that attested to have built the wasm, and does not verify the source code. Please review the run, its workflow, and source code.
ℹ️  Network: Test SDF Network ; September 2015
🌎 Downloading contract spec: CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A
ℹ️  Wasm Hash: eec90f2141f54be7d00ccea4fe7cd5501620318f502efaa9ab371d310397a031
ℹ️  Source Repo: github:Mhiah/OmniSafe
ℹ️  Collecting GitHub attestation from https://api.github.com/repos/Mhiah/OmniSafe/attestations/sha256:eec90f2141f54be7d00ccea4fe7cd5501620318f502efaa9ab371d310397a031
✅ Attestation found linked to GitHub Actions Workflow Run:
     Repository: https://github.com/Mhiah/OmniSafe
     Ref:        refs/tags/v0.1.0
     Path:       .github/workflows/release.yml
     Git Commit: cec39f28ec3963fcd6109fd62709e82b1a826fd4
     Runner:     github-hosted
     Run:        https://github.com/Mhiah/OmniSafe/actions/runs/50085307044/attempts/1
```

The same command with `--wasm-hash 7a420eb16eb7b58d939503c18720013f3d39f71ac77a017bcfb7f1262b3da095`
gives the same run for the safe code. `stellar contract info meta --contract-id …`
also shows the Rust (1.97.0), SDK (30.0.0) and CLI (30.0.1) versions the
build recorded.

**Check the release files** with the [GitHub CLI](https://cli.github.com):

```console
$ gh release download v0.1.0 --repo Mhiah/OmniSafe
$ gh attestation verify omnisafe_mover.wasm --repo Mhiah/OmniSafe
Loaded digest sha256:eec90f2141f54be7d00ccea4fe7cd5501620318f502efaa9ab371d310397a031 for file://omnisafe_mover.wasm
Loaded 1 attestation from GitHub API

The following policy criteria will be enforced:
- Predicate type must match:................ https://slsa.dev/provenance/v1
- Source Repository Owner URI must match:... https://github.com/Mhiah
- Source Repository URI must match:......... https://github.com/Mhiah/OmniSafe
- Subject Alternative Name must match regex: (?i)^https://github\.com/Mhiah/OmniSafe/
- OIDC Issuer must match:................... https://token.actions.githubusercontent.com

✓ Verification succeeded!

The following 1 attestation matched the policy criteria

- Attestation #1
  - Build repo:..... Mhiah/OmniSafe
  - Build workflow:. .github/workflows/release.yml@refs/tags/v0.1.0
  - Signer repo:.... Mhiah/OmniSafe
  - Signer workflow: .github/workflows/release.yml@refs/tags/v0.1.0
```

`omnisafe_safe.wasm` verifies the same way.

What this does and doesn't prove:

- It proves the deployed bytes are what GitHub's runner built from commit
  `cec39f2` with that workflow. It doesn't prove that code is safe; read the
  code, the tests and the Scout results for that.
- As the CLI's own warning says, it doesn't recheck the source. For that,
  build it yourself: with Rust 1.97.0 and CLI 30.0.1, `stellar contract build`
  gives the same two hashes ([Verify it yourself](#check-it-by-hand)).
- There is no `stellar contract verify` command in Stellar CLI 30.0.1;
  `stellar contract info build` is the CLI's check.
- Stellar's shared [soroban-build-workflow](https://github.com/stellar-expert/soroban-build-workflow)
  can't be used yet: it installs Stellar CLI 28.1.0, which can't build
  `soroban-sdk` 30 contracts. So stellar.expert doesn't show a "verified"
  badge for these contracts. The attestation above is the same kind of record
  that workflow makes, from OmniSafe's own workflow.

## Rust SDK and command line

`omnisafe` checks OmniSafe's work from outside. It is separate Rust code from
the JavaScript client that makes the moves, it reads testnet only, and it never
signs, sends or asks for a key. It needs only Rust and the C compiler Rust
links with (no Node.js, no Stellar CLI):

```bash
cargo run -q -p omnisafe-cli -- verify-record --all    # every published migration record
cargo run -q -p omnisafe-cli -- status                 # the deployed contracts
cargo run -q -p omnisafe-cli -- inspect <G... or C...> # what an account holds, or a safe's state
cargo run -q -p omnisafe-cli -- plan <G...>            # what a move would take, and what blocks it
cargo run -q -p omnisafe-cli -- check-tx <XDR>         # does this move do only what it should?
```

`cargo install --path crates/omnisafe-cli` installs it as `omnisafe`. Add
`--json` for a machine-readable report. It exits 0 when everything holds, 1
when a check fails or something blocks the move, and 2 when the question
couldn't be answered.

For each record, `verify-record` decodes the two transactions itself and
checks every amount, fee and signature (shortened; the run on 2026-12-18):

```text
  PASS  the move transaction succeeded, and the old account itself signed it (87606f4f… in ledger 6300795)
  PASS  the safe is the only one the mover can make for this account (CBIM75RR…)
  PASS  both post-quantum keys signed for this safe (ML-DSA-87) (main 44ed05153b8cd532…, backup ca66c0367ce28110…)
  PASS  the signature moved every recorded asset in full into the safe, and allowed nothing else (3 assets and 9997.0929171 XLM)
  PASS  the move's fee is as recorded (0.7802614 XLM)
  PASS  the close removed every classic token's trustline (Stellar allows that only at zero) and closed the account (trustlines removed: TUSD, TEUR)
  PASS  no XLM came or went between the move and the close (2.1268015 XLM left when it was closed)
  …
21 of 21 checks hold.
```

`check-tx` is for before signing: give it the unsigned move transaction and it
says whether one signature would do anything but move everything into the
owner's own safe, or waste XLM on its fee.

The library, [`crates/omnisafe-sdk`](../crates/omnisafe-sdk), has its own
[README](../crates/omnisafe-sdk/README.md) with examples. What it changed, why it
is read-only, why there is no WebAssembly build and what it takes on trust are
in [`docs/RUST-SDK.md`](RUST-SDK.md).

## Run the client in a browser

```bash
npm run browser-proof    # then open http://127.0.0.1:8787/proof.html
```

This bundles the same `scripts/lib/omnisafe.mjs` for the browser (with
[esbuild](https://esbuild.github.io), a development tool only) and serves a
test page. The library uses no Node.js features: randomness comes from Web
Crypto, hashing from `@noble/hashes`, and bytes are plain `Uint8Array`, so it
needs no `Buffer` polyfill. The page checks that no `Buffer` exists in it.
Then it:

1. Makes ML-DSA-87 keys and checks sizes, the `omnisafe/v1` context, a flipped
   bit failing, and every signed message against the vectors the contracts check.
2. Makes a throwaway testnet account holding XLM and 250 TUSD, and **moves it
   into a new safe from the page**. The old account signs through a
   wallet-style signer, the same interface a browser wallet gives: the library
   gets only the public key and the signed transaction, never the secret key.
   Wallet extensions can't be driven by a test, so this "wallet" is a clearly
   labelled testnet-only signer in the page.
3. Spends from the safe with the main key, and shows a wrong key refused
   on-chain with the safe's `WrongKey` error.

On 2026-12-17 all 18 checks passed in Chromium 156, on the v0.1.0 mover: move
[6a3551…](https://stellar.expert/explorer/testnet/tx/6a355197132bd4754eea1a75f497364608e686d2f5e345058227501438dd291a),
spend [d95a8c…](https://stellar.expert/explorer/testnet/tx/d95a8cf8ef95c6ade6ab52709e430645bff884d2b4d8c9580286f4d42d6965ca),
wrong key refused [c86863…](https://stellar.expert/explorer/testnet/tx/c868639a57e6855e3209b2a57abc3e98f601a33b08fe348fdab4f21f5d53f841)
(results in `docs/evidence/browser-proof.json`). The page shows public key
fingerprints only.

## Deployed on testnet

| Item | Value |
| --- | --- |
| Release | [v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0), built and attested by GitHub ([Verified build](#verified-build)) |
| Mover contract | [`CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A`](https://stellar.expert/explorer/testnet/contract/CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A) (deployed in [307116…](https://stellar.expert/explorer/testnet/tx/3071165ad6d4dc87a294d3c6bf1052cb292a35d3177a1d3726e71571141c498d)) |
| Safe Wasm hash | `7a420eb16eb7b58d939503c18720013f3d39f71ac77a017bcfb7f1262b3da095` (uploaded in [415ca4…](https://stellar.expert/explorer/testnet/tx/415ca4f3ed9777c38e6e8ec21c435a67e08b32e4f4fa116c30210a8423f2c6ab)) |
| Mover Wasm hash | `eec90f2141f54be7d00ccea4fe7cd5501620318f502efaa9ab371d310397a031` (uploaded in [4a8435…](https://stellar.expert/explorer/testnet/tx/4a843534f923c93af0fb7a8716e9ca3ce3d71760f008f98366673501a998dbe4)) |
| Lifetime | Mover code, mover record and safe code extended to 180 days on 2026-12-17 ([7c70f6…](https://stellar.expert/explorer/testnet/tx/7c70f683193ef15548d06c4b751d6ee2b104071b51d31f7c652f2d16a604e193)) |
| Safe made in [the demo run](RESULTS.md#the-demo-run) | [`CCUTFZGM6H5NEEJRFJIQX22BVGNQ27ZDLTX5KLQ4F4W5CCEBRSARWLKY`](https://stellar.expert/explorer/testnet/contract/CCUTFZGM6H5NEEJRFJIQX22BVGNQ27ZDLTX5KLQ4F4W5CCEBRSARWLKY) |
| Earlier deployment | Mover `CCE26D34O7K7CUL3OUXMCFZRL2NSKEQGLUCZKYI42CNENOWON46EOEOH` (safe `87e1331c…`, mover `a136ba26…`), built locally before v0.1.0. Still on testnet; the evidence files dated 2026-12-16 used it. Use v0.1.0. |
| XLM token (testnet) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |

## Keeping the deployment alive

Everything stored on Soroban has a lifetime that someone must pay to extend.
When it runs out the entry is archived: nothing is lost, but it can't be used
until it is restored. The mover's code and record and the safe code are
shared by every user, so OmniSafe keeps them alive:

- **Extended to 180 days**, the most testnet allows, right after the v0.1.0
  deployment on 2026-12-17
  ([7c70f6…](https://stellar.expert/explorer/testnet/tx/7c70f683193ef15548d06c4b751d6ee2b104071b51d31f7c652f2d16a604e193)),
  so they last until about 2027-06-15. Each safe extends its own record when it
  is used.
- **Anyone can extend them again** with `npm run keep-alive`, which pays from a
  throwaway Friendbot account. Each demo run also checks them and extends them
  if any has under 60 days left.
- **If one expires anyway,** the client sees that the network asks for a
  restore, sends that restore, then makes the call. Without this, Stellar's
  library treats "restore needed" as a successful simulation and the call
  would be sent and fail.

## Troubleshooting

- **"your built safe differs from the saved deployment"**: your Rust version
  isn't 1.97.0 or the code has changed, so the demo deploys your build. That's
  fine for running it, but the hashes won't match `deployments/testnet.json`.
- **Friendbot errors when funding accounts**: Friendbot limits requests. Wait
  a minute and run the demo again.
- **"saved deployment not found on testnet"**: testnet was reset. The demo
  deploys again automatically (it needs `stellar contract build` first).
- **A step pauses for about 2 minutes on a slow connection**: the network
  hasn't confirmed a transaction yet, so the client waits for its time limit
  to pass before deciding. If it then says "expired without being included",
  nothing happened and you can run the demo again.
