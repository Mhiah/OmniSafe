# Evidence

Each main claim, what proves it and how to check it. The commands need the
[setup](../README.md#how-to-run). They use no keys of yours.

`npm run verify` rechecks the rows marked **V** in one go
([its output](VERIFY.md#recheck-the-claims-in-one-command)). An offline test
fails if a link or a test named on this page stops existing.

- [The move](#the-move)
- [The one signature](#the-one-signature)
- [The safe](#the-safe)
- [The deployed code](#the-deployed-code)
- [The app](#the-app)
- [Mainnet](#mainnet)
- [What we don't claim](#what-we-dont-claim)

## The move

| Claim | Proof | Check it |
| --- | --- | --- |
| **V** One signature moved XLM, two classic tokens and a Soroban-only token | [Transaction](https://stellar.expert/explorer/testnet/tx/82caf0ec8cb4bbc19c0794ba0d85ca457c5c704f3f9933c3005a53805be6dcd1), [saved run](evidence/demo-2026-12-17T15-16.json) | `npm run demo` |
| Nothing is left behind, for any mix of tokens | [`nothing_is_left_behind_across_generated_accounts`](../contracts/mover/src/invariant.rs): 96 accounts each run | `cargo test invariant` |
| If a listed token would stay behind, nothing moves | [`a_token_that_does_not_fully_leave_fails_the_whole_move`](../contracts/mover/src/test.rs) | `cargo test does_not_fully_leave` |
| It moves what a real testnet account held | [`a_real_testnet_account_with_the_deployed_mover`](../contracts/mover/src/replay.rs): 7 tokens, in full | `cargo test replay` |
| 24 of 25 measured moves worked | [Results](BENCHMARKS.md#results), [saved run](evidence/benchmark-2026-12-22T12-03.json), [24 records](evidence/benchmark-records) | `node scripts/benchmark.mjs` |
| The old account was closed | [Transaction](https://stellar.expert/explorer/testnet/tx/6ea775a4c197b7b8b7732cc3f8de32de048bd5bdbf2760b6cb280486bf7e6a86) | `npm run demo` |
| **V** Every published record matches the chain, checked by separate Rust code | [Records](https://github.com/Mhiah/omnisafe-records), [`a_forged_record_that_agrees_with_itself_is_caught_by_the_chain`](../crates/omnisafe-sdk/tests/verify.rs) | `cargo run -p omnisafe-cli -- verify-record --all` |
| Tokens that need the issuer's approval wait for it | [Testnet run](RESULTS.md#tokens-that-need-the-issuers-approval), [saved run](evidence/issuer-approval.json) | `node scripts/prove-issuer-approval.mjs` |

## The one signature

| Claim | Proof | Check it |
| --- | --- | --- |
| It allows the move and nothing else | [`the move authorizes exactly migrate and full transfers to the safe`](../scripts/test/client.test.mjs) | `npm test` |
| Anything more is refused before signing | [`a token that asks for more authorization inside its transfer is refused`](../scripts/test/client.test.mjs) | `npm test` |
| A separate program refuses the same things | [`anything_beyond_the_move_is_refused`](../crates/omnisafe-sdk/tests/movement.rs), on the real testnet move | `cargo test -p omnisafe-sdk` |
| The fee can't pass the most you were shown | [`a call that could cost more than the user was shown is refused unsigned`](../scripts/test/network.test.mjs) | `npm test` |
| A slow network never leads to a second signature | [`never included by its time limit: EXPIRED, which means safe to send again`](../scripts/test/network.test.mjs) | `npm test` |

## The safe

| Claim | Proof | Check it |
| --- | --- | --- |
| **V** Any other key is refused on-chain | [Refused transaction](https://stellar.expert/explorer/testnet/tx/4755dc8b8fef88b789849a34185fe2c749a009ca56708dcd95dabc8df2c40f9b), [`backup_key_and_other_keys_cannot_authorize`](../contracts/safe/src/test.rs) | `cargo test cannot_authorize` |
| 600 forged signatures are refused | [`hundreds_of_forged_signatures_are_all_refused`](../contracts/safe/src/fuzz.rs), two independent libraries agree | `cargo test fuzz` |
| Keys are made as the standard says | [25 NIST vectors](../scripts/test/nist-ml-dsa-87-keygen.json) | `npm test` |
| A new key must sign too, so a mistyped key can't lock you out | [`rotate_needs_the_new_key_to_sign`](../contracts/safe/src/test.rs), [`creation_fails_if_the_backup_key_did_not_sign`](../contracts/safe/src/test.rs) | `cargo test sign` |
| The backup key recovers a lost main key after a wait | [Start](https://stellar.expert/explorer/testnet/tx/1cc2041e045c8028cdd9ce89a715889e282790682a955c5aa1d4e13db05f9555), [finish](https://stellar.expert/explorer/testnet/tx/44727dbe90a1a2729403c8737d5821e7562dc4d492a90d828ae92b6a065d9237) on testnet | `npm run demo` |
| The main key can stop a recovery | [Stopped on testnet](https://stellar.expert/explorer/testnet/tx/9fc4a1280212a70b4195e50f6de97ade6d69939e3def041be95371d727f8b03e), [`main_key_can_cancel_a_recovery_and_old_signatures_stop_working`](../contracts/safe/src/test.rs) | `npm run demo` |
| A hostile token can't use a send to take the safe's other money | [Finding 1](SECURITY-REVIEW.md#1-a-hostile-token-could-empty-the-safe-when-sent), [`the safe signs exactly the call asked for`](../scripts/test/network.test.mjs) | `npm test` |
| **V** The safe can swap on another app's contract | [Transaction](https://stellar.expert/explorer/testnet/tx/919f9b27413863dfbf9277c5e5fabd25c9d8bcef38d7514abfbc09b801483ce7), [results](RESULTS.md#a-swap-from-the-safe), [saved run](evidence/safe-swap.json). By script, not in the web app. | `node scripts/prove-swap.mjs` |
| An exchange that asks for more than the swap is refused before signing | [`a swap that asks the safe for anything more, or anything else, is refused before any signing`](../scripts/test/swap.test.mjs) | `npm test` |
| A move uses 2.6% of the CPU limit | [`migrate_cost_fits_network_limits`](../contracts/mover/src/test.rs) | `cargo test cost -- --nocapture` |

## The deployed code

| Claim | Proof | Check it |
| --- | --- | --- |
| **V** Testnet runs the code in this repo | [Hashes](../deployments/testnet.json) | `stellar contract build` prints the same ones |
| **V** GitHub built and attested it | [Release v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0), [`release.yml`](../.github/workflows/release.yml) | [Verified build](VERIFY.md#verified-build) |
| Every Scout finding has a decision and a new one fails CI | [Decisions](scout/reviewed.json) | [Scout runs](https://github.com/Mhiah/OmniSafe/actions/workflows/scout.yml) |
| Tests run 93.5% of contract lines and 95.4% of the Rust library and command line | [Contracts](coverage.json), [Rust](coverage-sdk.json) | [Coverage runs](https://github.com/Mhiah/OmniSafe/actions/workflows/coverage.yml) |

## The app

| Claim | Proof | Check it |
| --- | --- | --- |
| The whole journey works in a browser | [`the whole journey on testnet`](../web/e2e/journey.spec.mjs) | `npm run e2e:web` or [the live site](https://omnisafe.myacxt.site) |
| **V** It works with a real Freighter wallet | [Results](RESULTS.md#the-web-app-with-a-real-wallet), [18 December](evidence/wallet-run-2026-12-18.json), [22 December](evidence/wallet-run-2026-12-22.json) | open the linked transactions |
| **V** A move can be finished after the page is reloaded | [Done with Freighter](RESULTS.md#closing-after-a-reload), [`a move interrupted by a reload`](../web/e2e/interrupted.spec.mjs) | `npm run e2e:web` |
| Keys stay in memory and are never stored | [`keys.test.mjs`](../web/test/keys.test.mjs) | `npm test` |
| The page can contact only testnet's servers and Friendbot | [`headers.test.mjs`](../web/test/headers.test.mjs) | `npm run check:live` |

## Mainnet

| Claim | Proof | Check it |
| --- | --- | --- |
| **V** One signature moved 3.31 real XLM and a test token | [Transaction](https://stellar.expert/explorer/public/tx/17637d3d687ecc4f2df7ca0df361507adae7a41a816f2b96b8b27df9a7524216) | `npm run verify` |
| **V** The backup key's spend was refused | [Refused transaction](https://stellar.expert/explorer/public/tx/8eeca85735373584878904f4df77acdfffa44d932c5a06d4e879da03c9b48618) | `npm run verify` |
| **V** Nothing was left behind | [Close](https://stellar.expert/explorer/public/tx/85770ca83747269adf581e905444d5ef7cf104305d21983061905849ea7205cc), [record of the run](../deployments/mainnet-proof.json) | `npm run verify` |

It was one run of a script with throwaway keys. It shows that the contracts work
on mainnet, not that they are ready for real money.

## What we don't claim

- **An audit.** The [security review](SECURITY-REVIEW.md) is our own.
- **Outside users or reviewers.** [None so far](EXTERNAL-VALIDATION.md).
- **A formal proof.** [Why there isn't one](TESTING.md#formal-verification-not-done-and-why).
- **Being first.** [Other projects](DESIGN.md#other-projects-we-found) also move
  funds into a quantum-safe account.
- **Safety from every quantum attack.** The fee is still paid and signed for by
  an ordinary Stellar account ([limits](../README.md#limits)).
