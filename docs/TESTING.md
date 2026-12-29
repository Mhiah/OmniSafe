# Testing

What each group of tests proves, what no test reaches, the security scan, and
why there is no formal proof. GitHub runs the builds, the offline tests, Scout
and the coverage measurement on every push. OmniSafe is not audited.

- [What the tests prove](#what-the-tests-prove)
- [Security scan (Scout)](#security-scan-scout)
- [Formal verification: not done, and why](#formal-verification-not-done-and-why)

## What the tests prove

`cargo test` runs 48 contract tests (safe 26, mover 16, demo token 6), with
real ML-DSA-87 keys and signatures, and 67 tests of the
[Rust SDK and command line](#the-rust-sdk-and-command-line).

### The invariant: nothing is left behind

After any migration the old
account holds no token at all and only the XLM it kept for fees, and the safe
holds everything else. `contracts/mover/src/invariant.rs` checks this on 96
accounts generated with [proptest](https://crates.io/crates/proptest) each
run: up to 12 classic tokens and 4 Soroban-only tokens, balances from zero to
the largest a classic asset allows, the tokens listed in any order, and
different amounts of XLM kept back. About one in five also holds a token that
keeps 1 unit back on transfer; for those the whole migration must fail and
nothing may move. Fixed edge cases are checked every time too: XLM only,
every token at zero, all XLM kept for fees, and the largest balances. In the
run on 2026-12-17: 96 accounts, 831 tokens, up to 17 in one account, all
passed.

### Forged signatures

`contracts/safe/src/fuzz.rs` sends 600 forged
ML-DSA-87 signatures to the safe and checks every one is refused: 200 with
one flipped bit, 150 with up to 16 bytes overwritten, 50 random, all zeros,
all `0xFF`, 50 valid signatures over a different payload, 100 by other keys,
and 48 made with the wrong signing context. 15 signatures or keys of the
wrong length are refused too. Each forgery is also checked outside the
contract with two ML-DSA libraries: RustCrypto
[`ml-dsa`](https://crates.io/crates/ml-dsa), which the Stellar network itself
uses, and [`fips204`](https://crates.io/crates/fips204), an independent
implementation used as the reference. Both refuse every one. The same test
shows they agree when it matters: both derive the same key from the same seed,
and the contract accepts a signature made by `fips204`.

### Replayed on a real testnet account

`contracts/mover/src/replay.rs` runs
the migration offline against the real ledger state of a testnet account,
saved in `contracts/mover/test_fixtures/real-account/`. The account
[`GBLV2RZK…KLW5`](https://stellar.expert/explorer/testnet/account/GBLV2RZKBPXHRARM5L2BR2DFKQC3N7GMDWPHFAV6EF4GNNQOCSFTKLW5)
holds 6 classic tokens (one trustline empty, one holding 1 stroop, one holding
922,337,203,685.4775807, the largest balance a classic asset allows), a token
that lives only on Soroban, and 9,999.99994 XLM. The snapshot holds the
account, its trustlines, the issuer, the token contracts, the deployed mover
and the safe code (release v0.1.0), exactly as they were at ledger 6299480, and the test first
checks every balance in it is what was sent on testnet
([trustlines](https://stellar.expert/explorer/testnet/tx/4b297f2ca66c3f68fb04dbd8fedf62157dea221f167c6296fbef5ffd1ae2ecd1),
[payments](https://stellar.expert/explorer/testnet/tx/58fd3a1eea44ed902bdd398b1f3fe30decc1c887ff5af7052fbddb1edd065ccc),
[Soroban token](https://stellar.expert/explorer/testnet/tx/3e7b4ed7219af0094ada1def9a42dbdfd78d064bb0affb28dc27239aee5164a7)).
With the mover as deployed on testnet, and again with the mover built from
this repo, all 7 tokens move in full and the account keeps only its reserve
plus 1 XLM for closing it; listing XLM as "move in full" is refused. Only the
owner's signature is mocked; the ML-DSA-87 key proofs are real.

The snapshot is made by [`tools/rpc-snapshot`](../tools/rpc-snapshot), a small
tool built for this repo: `stellar snapshot create` in CLI 30.0.1 leaves out
accounts, trustlines and contract code
([reproduction](upstream/stellar-cli-snapshot-create.md); related open
issue [stellar/stellar-cli#1739](https://github.com/stellar/stellar-cli/issues/1739)).
`npm run snapshot-account` saves it again.

### Each contract

Safe:
- The main key authorizes; the backup key and other keys don't.
- A signature with one flipped bit is refused, and a signature only covers its own payload.
- Creation fails unless both keys sign, and if they're the same key, each for exactly that reason.
- Key changes need the safe's own authorization.
- Rotation moves authorization to the new key, which must sign too.
- A backup change waits out the delay; once finished, the old backup can no longer start a recovery and the new one can.
- The current backup key can cancel a backup change it didn't start; the main key and other keys can't, and a signed cancel can't be reused.
- A second backup change on top of a pending one, a key already in use, or a new backup key that didn't sign is refused.
- A finished recovery drops a backup change the old main key started.
- Recovery waits out the delay, can be cancelled by the main key, and can't be replayed. It refuses a key the safe already uses, and cancelling one that never started is refused.
- A backup change can't finish if its new key has become the main key meanwhile.
- A known limit, held by a test: one new key named for both a recovery and a backup change can end up as both keys ([why it's accepted](SECURITY-REVIEW.md#4-one-key-can-become-both-main-and-backup)).
- The signed messages match the shared vectors in `scripts/test/vectors.json`.

Mover:
- One call creates the safe at the predicted address and moves every listed token in full and the given XLM.
- The new safe accepts only the main key.
- A token that lives only on Soroban moves in full alongside the classic ones.
- A token that doesn't fully leave the old account (a test token that keeps 1 unit back) fails the whole move with `LeftBehind`, and nothing moves, not even the tokens listed before it.
- XLM can't be listed as "move in full"; a negative XLM amount, a bad key proof or a missing owner signature moves nothing.
- A known limit, held by a test: a token that keeps a cut of each transfer still moves, and arrives short ([why it's accepted](SECURITY-REVIEW.md#3-the-mover-checks-what-left-not-what-arrived)).
- One safe per owner.

Demo token: mint and transfer, no overspending or negative amounts, transfers
need the sender's authorization, an allowance is spent once, a balance can't
pass the largest possible amount, and spending 0 needs no allowance.

### Contract coverage

`cargo test` runs 93.5% of the lines of contract code, measured
with [cargo-llvm-cov](https://github.com/taiki-e/cargo-llvm-cov) 0.9.4 on
2026-12-22, test files left out:

| File | Lines covered | Line coverage |
| --- | --- | --- |
| `contracts/safe/src/lib.rs` | 277 of 289 | 95.8% |
| `contracts/mover/src/lib.rs` | 64 of 66 | 97% |
| `contracts/demo-token/src/lib.rs` | 106 of 123 | 86.2% |
| **All contract code** | 447 of 478 | **93.5%** |

What no test reaches, so you know exactly where the gaps are:
- **Two safe functions the Rust tests don't call:** `fingerprint` (a read
  helper) and `extend` (keeps the safe alive; the client calls it on testnet).
- **The rest:** code generated by `#[contracttype]`, and demo-token functions
  nothing in OmniSafe uses (`burn`, `burn_from`, `name`, an expiry check).

The Coverage workflow (`.github/workflows/coverage.yml`) measures it again on
every push and fails if the number in
[`docs/coverage.json`](coverage.json), which the badge shows, no longer
matches.

### The Rust SDK and command line

Their tests (54 and 10, and 3 README examples that are compiled, one of them
run) work offline on real testnet answers saved in
`crates/omnisafe-sdk/tests/fixtures/testnet.json`:

- All three published records pass, and come out of reading and writing
  unchanged.
- 17 forged records, each made to agree with itself, are each caught by the
  chain in exactly the checks that should catch them: a changed amount, a token
  left out or renamed, XLM moved between lines, another safe, account,
  destination, transaction or deployment. 15 that contradict themselves are
  caught with no network.
- The real signed move is changed in every way a hostile page or token might
  try (another destination, an `approve`, a nested call, an unlisted token, a
  second transfer, a missing one, a wrong amount, other keys or delay, a
  second authorization, a wasteful fee), and each is refused. Any one changed byte, in 192
  random tries a run, is noticed.
- The deployed mover and safe run on a real account's saved ledger state, and
  the SDK reads back the same safe address, signed messages, authorization
  and stored keys as the contracts themselves.
- For real, altered and random inputs, the SDK's ML-DSA-87 answer is the same
  as `fips204`'s.
- A server that swaps a transaction, leaves out entries or sends odd data gets
  an error, never a pass.
- Every blocker of a full move is shown from a real account's answer, changed
  to have it.
- The command line has no command that signs, sends or takes a key, its exit
  statuses are fixed, and a secret key pasted by mistake is never printed.

They cover 95.4% of the lines of the two crates
([`docs/coverage-sdk.json`](coverage-sdk.json)), measured apart from the
contracts. What they don't reach is mostly text for rare answers.

### The JavaScript client and the web app

`npm test` runs 196 offline tests: 73 of the JavaScript client and these pages and 123 of the web app's step flow, key handling, wallet connection, holdings view, review, signing, close, check, safe, security headers, site files and desktop layout (`npm run test:web` runs only those 123). The client tests cover:
- Keys made from all 25 of NIST's ML-DSA-87 key generation vectors match exactly.
- ML-DSA-87 key and signature sizes, the `omnisafe/v1` context, a flipped bit failing, and the signed messages (setup, rotate, backup change and its cancel) matching the same vectors the Rust tests check.
- The safe's `rotate` call (`rotateOp`, used to replace the main key) carries exactly the new key and its signature, which is valid at the safe's current nonce and at no other. The backup change and recovery calls (start, stop, finish) carry exactly the keys and signatures the safe checks, at its nonce: a stop is signed over the waiting key's fingerprint, and a recovery by both the backup key and the new key; a call that should ask no approval is refused if it asks the fee account for one.
- Balances parse exactly, including the largest possible classic balance, which floating point would round.
- Issuer approval: a token whose issuer hasn't approved the safe, and a frozen holding, each stop the move with a message naming what to do; clawback only warns; an ordinary token raises nothing.
- What the move's signature authorizes: the exact expected tree passes; a token that asks for more authorization inside its transfer, an unlisted contract, a transfer to anywhere but the safe, a wrong amount, a missing token, a different root call or another owner is each refused.
- Against a simulated network: a call that needs a restore sends the restore first, paid by the signer, then simulates again; a call that doesn't sends nothing extra; expired or missing entries show no lifetime left.
- Against a simulated network and clock: a transaction confirmed only after the wait is reported as it landed; one never included is called expired only once testnet has closed a ledger past its time limit, and is never resent on its own; a device clock 10 minutes fast never makes a live transaction look expired; if testnet never gets that far, or its history no longer reaches back to the limit, there is no verdict; the time to sign is counted from testnet's latest ledger with the device's clock slow, right or fast; one refused at sending says nothing happened, without waiting; an already-accepted duplicate is waited for; a failure on-chain is reported at once.
- A wallet-style signer (one that never hands over its secret key, as a browser wallet doesn't) is asked to sign once, and what it returns is what gets sent.
- Preparing a call for a wallet to sign (`prepareCall`) assembles it unsigned and sends nothing; a failed simulation, one that needs a restore first (a second transaction to sign), or a failed authorization check each refuse it before any signature is asked for.
- Preparing a call the safe approves (`prepareSafeCall`, used by the web app to send from the safe): the safe's approval is signed with its ML-DSA-87 key and the call simulated again so the fee covers the safe's check, while the fee account is left to sign and nothing is sent; approval asked of any other address, or of the fee account itself, or a needed restore, refuses it before any signing. Both kinds of address approval testnet returns (the older kind and Protocol 30's V2) are read.
- The safe's main key signs exactly the call asked for: a token that also wants the safe's XLM (beside the send, under it or two levels down), a spender for it or a new main key, or that swaps the amount, the receiver or the whole call, is refused before any signing, and so is a key change with anything added. Both ways the client signs for a safe (`prepareSafeCall` in the web app, `callAsSafe` in the scripts) are tested, and the same calls with nothing added are signed.
- A swap from the safe (`scripts/lib/swap.mjs`): it is signed only when the exchange asks for that exact swap and its one payment to the pool. Eighteen other requests are each refused before any signing, among them a larger payment, a second transfer (also when hidden under the payment), a spender, a new main key, a lower least amount and approval asked of the fee account. Without being told of the payment the client still refuses. A plain send may not carry one.
- Read-only checks (balances, the "nothing left behind" check) fetch no account first, so an RPC answer that wrongly says an account doesn't exist can't break them. If the connection drops before any answer arrives, or testnet's server says its queue is full, a read is asked again, up to 4 times; any other answer from the network, even an error, is never retried. Nothing that moves money is retried this way.
- Building a transaction reads its source account first. That read is asked again, up to 4 times, when RPC wrongly says "Account not found" (seen on testnet on 2026-12-17 for a funded account) or gives no answer. If RPC still denies the account, Horizon is asked too, and if Horizon has it, or can't be asked, RPC is asked for about a minute more (on 2026-12-19 it denied a funded account for longer than 4 tries take). The time limit for signing starts only once the account is found. Nothing is signed or sent meanwhile, an account that really doesn't exist still fails, and any other answer is not retried.
- The [migration record](RESULTS.md#migration-records): a complete move says nothing was left behind; one unit of a token left at the old address, a token short in the safe, an old account still open, or XLM off by one stroop each makes it say no; a failed check elsewhere in the run is kept; a secret key or a bad hash can't go into a record.
- The mainnet part of `npm run verify` (`scripts/lib/mainnet-check.mjs`): the published record of the mainnet run passes only when the chain agrees with it. Fifteen disagreements are each refused, among them other code at the mover's address, a missing transaction, a refused spend that succeeded, a different fee, a second signature, a hidden call, a token or XLM amount off by one unit and an old account that still exists. On 2026-12-22 eight falsified copies of the record were also checked against mainnet itself and all eight were refused.
- A fee too large for a transaction to declare (over 429.4967295 XLM) goes in a fee bump that the same account signs and pays; one stroop less doesn't. The most it could cost is what is shown and checked, the time limit is the wrapped transaction's, a wallet is still asked only once, and [a real wrapped move](../crates/omnisafe-sdk/tests/fixtures/wrapped-move.json) is read back after a reload, but not one that someone else paid for. A test account gets more Friendbot accounts' XLM only when storage costs that much, and still works if the price can't be read or an extra account fails.
- Every link between the README, [Judging](../JUDGING.md) and these pages opens a file and a heading that exist, and every test named in [Evidence](EVIDENCE.md) is in the file it links to.
- The table in [Benchmarks](BENCHMARKS.md) is exactly what its evidence file gives, and every failed run's reason is on the page.

The web app tests (`web/test/`) cover:
- The step flow (`web/src/flow.js`): no screen opens before the one before it is done; a blocker in the holdings keeps the keys screen closed; Review opens only once both backups are checked; making a key again, or changing the recovery delay, undoes the review; the recovery delay defaults to 7 days, gets a warning under 1 day, and refuses anything under 60 seconds; once the move is sent, the keys, the delay and the earlier screens are locked; an unknown result keeps the same transaction, so a second one is never signed; an expired or failed move unlocks signing again; the close destination must be a G or M address other than the old account; the state holds only fingerprints, never a seed.
- Key handling (`web/src/keys.js`): a 32-byte seed is exactly 24 BIP39 words and back (standard vectors and random seeds); typed words ignore spaces and capitals but refuse a wrong count, an unknown word or a bad checksum, without repeating the words in the error; keys come from `crypto.getRandomValues`, and a missing, short or all-zero source is refused; the check asks for three different random positions spread over all 24 words, and passes only with all three right; keys are wiped after use (also on an error), when replaced, and when the page is left; working out the move borrows both keys without wiping them, and only once both backups are checked; a new main key is lent only once its backup is checked, and kept for another try until it is wiped; nothing writes to the console; and no file under `web/src` (the test finds them itself, so a new one can't be left out) uses storage, cookies, the console or the network.
- Wallet connection (`web/src/wallet.js`, `web/src/test-signer.js`, against a stand-in wallet): a wallet on testnet signs exactly the transaction it is given, once, for testnet; a wallet on another network is refused with the network named; a wallet that hands back a different transaction is refused, so nothing is sent; a refusal, a missing wallet and a bad address each give a plain sentence; the test account is funded once by Friendbot and signs without its secret ever being reachable; and a failed funding leaves no test account.
- The holdings view (`web/src/holdings.js`, screen 2): amounts are exact and grouped, with every decimal place, up to the largest classic balance; each holding is listed with its kind, XLM first; blockers from the account and from token issuers are both shown and stop the move, while clawback only warns; an account not yet on testnet says so and can't continue; holding only XLM is an empty state, not an error; what goes to the step flow is plain data; and a token contract ID to add must be a `C...` address that isn't XLM or already listed.
- The review (`web/src/review.js`, screen 4): every token moves in full and the XLM above the reserve, the most the fee can be and a little for the close; what the one signature must authorize is exactly the amounts shown; an account that changed since it was last read says so; too little XLM to pay the fee and keep the reserve blocks signing and says how much more is needed, and so does having nothing to move; new account or issuer blockers stop signing while clawback only warns; and every recovery delay offered reads plainly and is one the step flow accepts.
- Signing (`web/src/sign.js`, screen 5, against a stand-in network and wallet): the move is checked, then signed, then its hash noted, then sent, in that order; a check that finds anything beyond the move, a needed restore or a failure while building stops before the wallet is asked; a wallet that says no sends nothing; every answer from the network becomes one plain outcome, and with no answer the hash is kept to ask about that same transaction; the step flow then refuses a second signature, while a failed, expired or refused move allows one; and a later look calls a transaction expired only when testnet shows it, whatever the device's clock says. While a wallet is asked to sign (`web/src/screens/tx.jsx`), the page explains Freighter's mistaken fee warning and no other.
- The close (`web/src/close.js`, screen 6): an address that asks for a memo ([SEP-29](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0029.md)) is refused, because the close adds none, and an `M...` address is not (also checked against real testnet accounts on 2026-12-19); it sends all the old account's XLM less the fee (the base fee for each trustline removed and for the merge), and removes every trustline while Soroban tokens, which have none, are left out; a token that arrived since the move, an account blocker or too little XLM for the fee stops it; an account already gone can't be closed again; the last XLM goes only to a G or M address that exists on testnet and isn't the old account (an M address is checked by the account behind it, and a refused address is never looked up); and the close transaction sets each trustline to zero, then merges into the address given, an exchange's M address kept whole.
- The check (`web/src/verify.js`, screen 7), built on the same [migration record](RESULTS.md#migration-records) as `npm run demo`: a complete move and close says nothing was left behind, with every XLM accounted for; one unit of a Soroban token at the old address, an old account still open (its classic tokens then read, not assumed), a token short in the safe, or XLM off by one stroop each says no, in a plain sentence; and the record to download holds public data only and refuses a secret key or a bad hash.
- The safe (`web/src/safe.js`, screen 8): its balances are exact, XLM first; fees are paid by a G account that is neither the closed old account nor the safe; a send is exact, never more than the safe holds, with the token's decimal places, to a G or C address other than the safe (an M address is refused for now); and typed words are matched to the safe's keys by fingerprint, so the backup key's words, or any other key's, are refused before anything is signed; and only the current main key's words replace the main key, with a new key that is neither of the safe's keys; each time-locked change is started and stopped only by its own key (a backup change by the main key, stopped by the backup key; a recovery by the backup key, stopped by the main key); a change counts as done only when testnet's state, read back, shows it; and a waiting change is ready only a few seconds after its time, with the time left said in words.
- The security headers (`web/test/headers.test.mjs`): the Content-Security-Policy in `web/app/index.html` and the one `vercel.json` sends are the same, the header adding only what a page can't set itself (no framing, HTTPS only); scripts come from the site only, with no inline scripts or eval; the page may contact only the testnet RPC, Horizon and Friendbot; fonts come from the site; and the other headers (HSTS, no sniffing, no framing, no referrer, camera, microphone, location, payment and USB off) are sent.
- The test account (`web/src/test-tokens.js`, `web/src/test-signer.js`, against a stand-in network): it gets two classic tokens, TUSD and TEUR, and DSOR, which lives only on Soroban, all made fresh by throwaway accounts whose secrets are never handed out; if any of them can't be made within a minute, a new account with only XLM is used and the page says so, never one that has some of them;
- Opening a safe again (`web/src/open.js`, against a stand-in testnet): the old account's address or the safe's own finds the safe and every token the move named; only a contract running exactly the released safe code is opened; a typed secret key is refused with a warning; when testnet no longer says what moved in, the safe still opens and says so; and no step of a move can run beside an opened safe. Also checked on testnet on 2026-12-21: the browser journey reloads the page, opens the same safe both ways, and sends from it; and a separate run opened a safe holding a token while its old account was still open and a recovery was waiting, both ways, saw all three, and finished the recovery from the page ([`74b6fe5a…`](https://stellar.expert/explorer/testnet/tx/74b6fe5a00d7512d7220484b7e48cdf76cb4469d1c72ddda4c6898d390aed329));
- An interrupted move (`web/src/resume.js`, against [the record Horizon keeps of a real move](../web/test/fixtures/move-record.json)): the amounts, the XLM balance before the move and what the one signature allowed are read back exactly from the move's own transaction, and another account's transaction or a failed one is refused; the account then goes straight to its close, with no way to start a second move; if the safe was used since, the page says so and shows what the move transferred; XLM that arrived after the move is called extra, not lost; and a classic token whose contract nobody has created is named, and its contract is created by a throwaway account, not the user's;
- The fee limit (`prepareCall`): a call whose fee could go above the most the user was shown is refused before signing. On testnet the fee never went above it, so the refusal itself is only tested offline;
- The landing page (`web/test/landing.test.mjs`): it runs no scripts, has the app's colours, every link and picture is there, and its amounts, transactions and test counts are the ones in the evidence and the README;
- The proof page (`web/test/proof.test.mjs`): it runs no scripts, every link on it leads somewhere, and its transactions, amounts and counts are the ones in the saved evidence;
- The site files (`web/test/site.test.mjs`): the page has its link-preview tags, with the full address of a 1200 × 630 preview image that exists, plus its tab and home-screen icons, the tab icon being exactly the logo in `web/brand/logo.js`; both headers, of the landing page and the app, show the same logo without a background (`web/logo.svg`) in front of the name in capitals; and Vercel builds `site/` with `npm run build:site`, leaving out esbuild's metafile, while only files with a content hash in their name are cached for good.

### On testnet

`npm run demo` runs 24 checks on testnet, all listed in
[the result](RESULTS.md#the-demo-run)'s evidence file, including that the
shared deployment has at least 60 days of lifetime left and that every token
can reach the safe.
`node scripts/prove-issuer-approval.mjs` runs 5 more for
[tokens that need the issuer's approval](RESULTS.md#tokens-that-need-the-issuers-approval).
`node scripts/prove-swap.mjs` runs 7 for [a swap from the safe](RESULTS.md#a-swap-from-the-safe).
`npm run browser-proof` runs 18 in a web page, testnet move included
([Run it in a browser](VERIFY.md#run-the-client-in-a-browser)).
`npm run e2e:web` drives the web app itself through the whole journey,
through an interrupted one and through one at a very high fee, on testnet in a headless browser ([Build and test](VERIFY.md#build-and-test)).

GitHub runs the builds, all the offline tests and the coverage measurement on
every push (the badges at the top of the README). The Build workflow also checks the contracts it
builds are byte for byte the Wasm deployed on testnet. A tag starting with `v`
runs the Release workflow instead ([Verified build](VERIFY.md#verified-build)), which
first runs the web app's end-to-end tests on testnet and builds nothing if
it fails.

## Security scan (Scout)

[Scout](https://github.com/CoinFabrik/scout-audit) by CoinFabrik scans Soroban
contracts for known kinds of bugs. It runs on every push
(`.github/workflows/scout.yml`, through
[`coinfabrik/scout-actions`](https://github.com/CoinFabrik/scout-actions)),
and the full report is in each run's summary.

The first scan, on 2026-12-17 with Scout 0.3.19, reported 39 findings. Every
one was read against the code, and each decision and its reason is in
[`docs/scout/reviewed.json`](scout/reviewed.json). After the fixes, Scout
reports 26, all reviewed. It has reported 3 more since soroban-sdk 30.1.0 came
out on 2026-12-18, one per contract: "use the latest version of Soroban".

| Decision | Findings | What it means |
| --- | --- | --- |
| Fixed in the demo token | 3 | Adding to a balance now fails with `Overflow` past the largest amount instead of stopping with a generic error. A real bug: `transfer_from` of 0 with no allowance failed, and now does nothing. Each has a test. |
| Fixed in the safe and the mover, deployed in v0.1.0 | 10 | The nonce counter now uses a checked addition and fails with its own `NonceOverflow` error (safe #10). 9 reads of values the constructor always writes now fail with a named `NotSetUp` error (safe #9, mover #4) instead of a generic one. None could fail in practice (the nonce would need 2^64 key changes, and the release build already stopped on overflow rather than wrap). They were held for the redeploy so the code and what is deployed never differ. |
| False positive | 18 | 13 "should emit an event": each function already does, through Soroban's `#[contractevent]`, which Scout doesn't see. 2 "storage without access control" that are a local list, not storage. 3 subtractions in the demo token that come right after a check making them safe. |
| Accepted or intended | 8 | The mover's token list (the owner chooses it and signs every transfer; the invariant test covers any list); demo token details that match Stellar's own token. |
| Accepted: soroban-sdk 30.0.0, not 30.1.0 | 3 | Nothing 30.1.0 changed is used by these contracts, and no security advisory covers 30.0.0, which the deployed v0.1.0 was built with. The review counts for 30.1.0 only, so the next version fails CI until it is read too. |

CI fails on any finding not in that list (`scripts/scout-check.mjs`), so a new
one can't go by unread. Scout scans the three contracts only, not the Rust SDK
and command line. It is a scanner, not an audit: OmniSafe is still not audited.

## Formal verification: not done, and why

We looked at formal verification for the safe and skipped it. As of
2026-12-17, neither tool we found for Soroban can reason about the one check
the safe depends on, `ml_dsa_87_verify` (CAP-87, Protocol 30):

- **Certora's Sunbeam prover** ([CertoraProver](https://github.com/Certora/CertoraProver),
  with [`cvlr-soroban`](https://github.com/Certora/cvlr-soroban) 0.5.0, which is
  on soroban-sdk 30.0.0) models the Soroban host functions in
  [`src/main/resources/soroban/env.json`](https://github.com/Certora/CertoraProver/blob/master/src/main/resources/soroban/env.json).
  Its crypto functions there are SHA-256, Keccak-256, Ed25519, secp256k1 and
  secp256r1. `ml_dsa_87_verify` isn't one of them, and a GitHub code search of
  the repository for `ml_dsa` found nothing.
- **Komet** by Runtime Verification ([runtimeverification/komet](https://github.com/runtimeverification/komet),
  latest release v0.1.89 on 2026-08-20) defines the host functions it supports
  in `src/komet/kdist/soroban-semantics/host/`; none are crypto functions, and
  a code search for `ml_dsa` found nothing.

Without a model of the signature check, a proof could only cover the
bookkeeping around it (nonces, waiting periods, who may cancel what), and a
partial proof is easy to mistake for a full one. What we did instead: the
"nothing left behind" invariant on generated accounts, 600 forged signatures
cross-checked against two independent ML-DSA libraries, a replay on a real
account's ledger state, and Scout on every push
([What the tests prove](#what-the-tests-prove)). These tests check many cases
but do not prove every case.
