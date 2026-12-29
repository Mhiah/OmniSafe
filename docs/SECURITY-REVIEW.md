# Security review

**This is a self-review, not an audit.** It was done inside the project on
2026-12-22, on commit
[`97fe128`](https://github.com/Mhiah/OmniSafe/commit/97fe1281052ee09a7c8863a9065e1d73a7b89e11).
Nobody independent has audited OmniSafe. Finding nothing more does not mean
nothing is there.

It covers the safe and mover contracts, the JavaScript client, the web app,
the Rust checker, the dependencies and the release process. How the keys and
delays are meant to work is in [Design](DESIGN.md#security-model). What every
test proves is in [Testing](TESTING.md).

## Findings

Each one was reproduced by running code, unless its row says it was read from
the code. Severity is what it could cost an owner, weighed with how likely it is.

| | Severity | Finding | Status |
| --- | --- | --- | --- |
| [1](#1-a-hostile-token-could-empty-the-safe-when-sent) | High | Sending a hostile token could also take the safe's other money | **Fixed** in `97fe128` |
| [2](#2-after-a-reload-a-record-could-overstate-what-arrived) | Medium | After a page reload, the check could say a token arrived in full when it didn't | **Fixed** |
| [3](#3-the-mover-checks-what-left-not-what-arrived) | Low | A token that keeps a cut of each transfer arrives short and the mover allows it | Known limit |
| [4](#4-one-key-can-become-both-main-and-backup) | Low | One new key named for two changes at once can become main and backup | Known limit |
| [5](#5-no-fee-limit-on-sends-from-the-safe) | Low | The move has a fee limit, but sends from the safe don't | Known limit |
| [6](#6-build-steps-were-pinned-by-tag) | Low | The release workflow trusted version tags that their owners can move | **Fixed** |
| [7](#7-the-contract-accepts-any-recovery-delay) | Info | The contract accepts any recovery delay, even 0 | Known limit |
| [8](#8-typed-words-cant-be-erased-from-memory) | Info | JavaScript can't erase the 24 words from memory | Known limit |

### 1. A hostile token could empty the safe when sent

Sending a token runs that token's own code while the safe's approval is in
effect. The client signed whatever approval testnet's simulation asked of the
safe. A hostile token could ask for a second transfer, of the safe's XLM, and
the same signature would cover it. Someone would have had to get that token
into the safe and the owner would have had to send it.

- **Proof:** with the real safe contract, offline, sending 1 unit of such a
  token moved all 9,999 XLM to the attacker. It was never tried on testnet.
- **Fix:** the main key signs only if the approval is exactly the call asked
  for, with nothing under it (`safeAuthProblems` in
  [`scripts/lib/omnisafe.mjs`](../scripts/lib/omnisafe.mjs)). Key changes get
  the same check. The move always had one. Added on 2026-12-29, after this
  review: a swap may carry its one payment to the exchange, compared the same
  way ([a swap from the safe](RESULTS.md#a-swap-from-the-safe)).
- **Test:** ten variations, each refused before any signing, in
  [`scripts/test/network.test.mjs`](../scripts/test/network.test.mjs).

### 2. After a reload, a record could overstate what arrived

If the page is reloaded between the move and the close, the check reads the
move back from testnet. When the safe then holds less than was sent, the page
assumes the owner has spent some since. For a token that kept a cut (finding
3) that is wrong: with 500 sent and 495 in the safe, the record said "nothing
left behind" and 500 in the safe. Without a reload it said no, correctly.

- **Fix:** if the safe holds less of a token with its own code, the record uses
  what the safe holds now and doesn't pass. The page says that amount can't be
  confirmed: the owner may have spent some or the token may have kept a cut.
  XLM and classic assets always arrive in full, so they are not affected.
- **Test:** the short token, offline, in
  [`web/test/resume.test.mjs`](../web/test/resume.test.mjs) and
  [`web/test/verify.test.mjs`](../web/test/verify.test.mjs). An ordinary reload
  still passes on testnet in the browser tests.

### 3. The mover checks what left, not what arrived

After each transfer the mover checks the old account holds zero. It doesn't
check that the safe received the full amount. Stellar's classic assets always
arrive in full, so this concerns only tokens with their own code that keep a
cut. No mover could make such a token arrive whole. It could only refuse to
move it. The client reads the safe back afterwards and says what is short.

- **Test:** `known_limit_a_token_that_keeps_a_cut_still_moves` in
  [`contracts/mover/src/test.rs`](../contracts/mover/src/test.rs).
- **Next release:** compare the safe's balance too. It needs a new mover, so
  it isn't worth replacing the attested v0.1.0 for this alone.

### 4. One key can become both main and backup

If a recovery and a backup change are both started with the same new key, both
can finish. That key is then main and backup, so losing it loses the safe. It
takes signatures by the main key, the backup key and the new key, so nobody
else can cause it. The app makes a fresh random key for each change. Replacing
the main key separates them again.

- **Test:** `known_limit_one_new_key_named_twice_can_end_up_as_both_keys` in
  [`contracts/safe/src/test.rs`](../contracts/safe/src/test.rs).
- **Next release:** `finish_recovery` should refuse a key that is the backup.

### 5. No fee limit on sends from the safe

The app refuses a move whose fee could pass the most it showed. A send or key
change has no such limit: a prepared send with a 50 XLM fee was not refused. A
wallet shows the fee before signing. The test fee account signs without asking,
with Friendbot's test XLM. The safe itself never pays fees.

### 6. Build steps were pinned by tag

The workflows named GitHub Actions by version tag, which an action's owner can
point at other code. The release workflow can publish and attest a build, so it
mattered most there. Every action is now pinned to an exact commit.

### 7. The contract accepts any recovery delay

A delay of 0 would let a stolen backup key take over at once. The app offers 7
days, warns under 1 day and refuses under 60 seconds. The contract itself
doesn't check. Read from the code.

### 8. Typed words can't be erased from memory

Key bytes are overwritten after use. Words shown or typed are JavaScript
strings, which a page can't overwrite: the browser frees them in its own time.
They are never stored or sent. Read from the code and from how JavaScript works.

## What must always hold

| Rule | Checked by |
| --- | --- |
| After a move, the old account holds no listed token and exactly the XLM it kept; the safe holds the rest; nothing is created or lost | 96 generated accounts ([invariant test](TESTING.md#the-invariant-nothing-is-left-behind)) |
| If any listed token would stay behind, nothing moves at all | the same test, with a token that keeps 1 unit back |
| Only the main key spends | 600 forged signatures refused by the safe, RustCrypto `ml-dsa` and `fips204` ([test](TESTING.md#forged-signatures)) |
| A signed key change works once, on one safe, on one network | replay tests and [shared message vectors](MESSAGES.md) |
| A backup change or recovery waits out the delay and the other key can stop it | contract tests and, on testnet, `npm run demo` |
| The old key signs only the move; the safe's key signs only the call asked for | client tests; `omnisafe check-tx` for the move |
| With no answer from testnet, a second transaction is never signed | client and web app tests with a simulated network |

## ML-DSA-87 against the standard

- All 25 of NIST's key generation vectors for ML-DSA-87 give the same public
  and secret keys in the client's library
  ([test](../scripts/test/client.test.mjs)).
- Three implementations agree on valid and forged signatures: `@noble/post-quantum`
  signs in the client, the network verifies and `fips204` is the reference.
- **Not run:** NIST's signature verification vectors and Google's Wycheproof
  vectors. The network's own verifier is Stellar's code, not reviewed here.

## Dependencies

Checked against [osv.dev](https://osv.dev) on 2026-12-22: 302 Rust and 538
npm packages.

- **Rust:** 4 packages have an advisory, none reachable in a way that matters
  ([why](RUST-SDK.md#known-advisories-in-its-dependencies)).
- **npm:** 5 packages have one. None is in the web app's bundle
  ([details, with `npm audit`](WEB-APP.md#the-pages-security)).

## Source, release and deployment

`npm run verify` was run in full on 2026-12-22: 23 of 23 claims held. It builds
the contracts, compares them with the hashes on testnet, checks GitHub's
attestations, rechecks every linked transaction and reads the one mainnet run
back from mainnet. The separate Rust checker
recomputed all 3 published records: 62 checks held, the same results as the
JavaScript client wrote. A search of the whole git history found no secret key.

## What remains

- No independent audit. Don't use OmniSafe with real money.
- The client believes RPC and Horizon about balances and which transactions
  succeeded.
- A token's own contract decides what its balances say. A dishonest one can lie.
- A stolen main key can spend at once. A single-key account can't prevent that.
- Someone who controls the website or the computer could take the keys. The
  page's [strict policy](WEB-APP.md#the-pages-security) narrows this but can't
  remove it.
- Fees are still paid and signed for by an ordinary Ed25519 account.
