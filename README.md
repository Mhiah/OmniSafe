# OmniSafe

[![Build](https://github.com/Mhiah/OmniSafe/actions/workflows/build.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/build.yml)
[![Tests](https://github.com/Mhiah/OmniSafe/actions/workflows/tests.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/tests.yml)
[![Scout](https://github.com/Mhiah/OmniSafe/actions/workflows/scout.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/scout.yml)
[![Coverage](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FMhiah%2FOmniSafe%2Fmain%2Fdocs%2Fcoverage.json&query=%24.lines&suffix=%25&label=contract%20coverage)](https://github.com/Mhiah/OmniSafe/actions/workflows/coverage.yml)

[![SDK coverage](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FMhiah%2FOmniSafe%2Fmain%2Fdocs%2Fcoverage-sdk.json&query=%24.lines&suffix=%25&label=Rust%20SDK%20coverage)](https://github.com/Mhiah/OmniSafe/actions/workflows/coverage.yml)

**Move everything in an existing Stellar account into a post-quantum account, in one signature.**

**Try it: [omnisafe.myacxt.site](https://omnisafe.myacxt.site)** (testnet; the test account it offers needs no wallet, and holds XLM and three test tokens).

**The result:** on testnet, an existing account holding XLM, two classic
tokens and a token that lives only on Soroban signed **once**. Everything it
held moved into a new safe controlled only by ML-DSA-87 keys
([move](https://stellar.expert/explorer/testnet/tx/82caf0ec8cb4bbc19c0794ba0d85ca457c5c704f3f9933c3005a53805be6dcd1)),
the old account was closed, and a check on-chain found **nothing left
behind**, down to the last stroop of XLM. Closing is a second signature, and
its last 1 to 2 XLM goes to a `G...` address the owner picks. The demo writes a
[migration record](#migration-records) of its move and the web app offers one
to download; the ones we published are in
[omnisafe-records](https://github.com/Mhiah/omnisafe-records).
`npm run verify` rechecks what this README says about the code and testnet,
with no keys and no account.

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
on Protocol 30 ("Bell"). Testnet only. Not audited. MIT licensed.

## For judges, start here

None of these needs a Stellar account, a wallet or a key.

| What you'll see | Time | Where |
| --- | --- | --- |
| The whole journey, in your browser | a few minutes | [omnisafe.myacxt.site](https://omnisafe.myacxt.site), then **Try it with a test account** |
| The move: one signature, and four assets land in the safe | 1 min | [Move transaction](https://stellar.expert/explorer/testnet/tx/82caf0ec8cb4bbc19c0794ba0d85ca457c5c704f3f9933c3005a53805be6dcd1) on stellar.expert, then [the result](#the-result-on-testnet) |
| The same journey made by hand with a real wallet (Freighter) | 1 min | [The web app with a real wallet](#the-web-app-with-a-real-wallet) |
| Proof nothing was left behind, asset by asset | 1 min | A [migration record](https://github.com/Mhiah/omnisafe-records/blob/main/records/2026-12/2026-12-17T17-11-48Z-CBIM75RR.json) in [Mhiah/omnisafe-records](https://github.com/Mhiah/omnisafe-records) |
| The code on testnet is this repo's code, built and signed by GitHub | 2 min | [Verified build](#verified-build) and [release v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0) |
| What this README says about the code and testnet, rechecked on your machine | 2 to 3 min, plus a first build | `npm run verify` ([Recheck the claims in one command](#recheck-the-claims-in-one-command)) |
| Every amount, fee and signature in the published records, rechecked by a separate Rust program | seconds, plus a first build | `cargo run -p omnisafe-cli -- verify-record --all` (needs only Rust: [Rust SDK and command line](#rust-sdk-and-command-line)) |
| Tests, security scan and coverage, run by GitHub on every push | 1 min | The badges above |
| A wrong key refused on-chain | 1 min | [Refused spend](https://stellar.expert/explorer/testnet/tx/4755dc8b8fef88b789849a34185fe2c749a009ca56708dcd95dabc8df2c40f9b) (`WrongKey`, #1) |
| Why this isn't built on OpenZeppelin, and why there is no formal proof | 3 min | [Why our own safe](#why-our-own-safe-not-openzeppelins-smart-account), [Formal verification](#formal-verification-not-done-and-why) |
| The whole run again, with your own fresh transactions | about 8 min, plus a first build | `npm run demo` ([How to run](#how-to-run)); it makes its own throwaway testnet accounts |

> **Status:** both contracts are deployed on testnet from
> [release v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0),
> which GitHub built from this repo and attested. The full move, and every
> key change on the new account, runs end to end with one command
> (`npm run demo`), and every step is checked automatically. The same client
> library also runs in a web page, where it has made a real move on testnet
> ([Run it in a browser](#run-it-in-a-browser)). The web app is live at
> [omnisafe.myacxt.site](https://omnisafe.myacxt.site) ([The live site](#the-live-site)).
> This README only claims what runs today; see
> [What's not done yet](#whats-not-done-yet).

## Contents

- [For judges, start here](#for-judges-start-here)
- [The result, on testnet](#the-result-on-testnet)
  - [The web app with a real wallet](#the-web-app-with-a-real-wallet)
  - [Migration records](#migration-records)
- [The problem](#the-problem)
- [Who it's for](#who-its-for)
- [What OmniSafe does](#what-omnisafe-does)
- [How it works](#how-it-works)
- [Security model](#security-model)
- [Tokens that live only on Soroban](#tokens-that-live-only-on-soroban)
- [Tokens that need the issuer's approval](#tokens-that-need-the-issuers-approval)
- [The contracts](#the-contracts)
- [What's new compared with existing work](#whats-new-compared-with-existing-work)
- [Why our own safe, not OpenZeppelin's smart account](#why-our-own-safe-not-openzeppelins-smart-account)
- [Proven on testnet before building](#proven-on-testnet-before-building)
- [Measured cost](#measured-cost)
- [What the tests prove](#what-the-tests-prove)
- [Security scan (Scout)](#security-scan-scout)
- [Formal verification: not done, and why](#formal-verification-not-done-and-why)
- [Verified build](#verified-build)
- [How to run](#how-to-run)
- [Rust SDK and command line](#rust-sdk-and-command-line)
- [Recheck the claims in one command](#recheck-the-claims-in-one-command)
- [Verify it yourself](#verify-it-yourself)
- [Deployed on testnet](#deployed-on-testnet)
- [What's not done yet](#whats-not-done-yet)
- [Known limits](#known-limits)
- [Project layout](#project-layout)
- [Built with](#built-with)
- [Author and license](#author-and-license)

## The result, on testnet

One run of `npm run demo` on 2026-12-17, on the contracts from release
[v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0), which GitHub
built from this repo and attested ([Verified build](#verified-build)). Every
row is a real testnet transaction.

The old account held XLM, two classic tokens (TUSD, TEUR) and **DSOR, a token
that lives only on Soroban**. Horizon's balance list for the account shows
TUSD and TEUR only; DSOR is found by reading its contract.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | The account holding 9,999.99998 XLM, 250 TUSD, 90 TEUR and 1,234.5678901 DSOR signed **once**. Before signing, OmniSafe checked that the signature authorizes only `migrate` and four full transfers into the safe. The mover created the safe and moved all of the TUSD, TEUR and DSOR and 9,997.12 XLM into it. Fee 0.76 XLM. | [82caf0…](https://stellar.expert/explorer/testnet/tx/82caf0ec8cb4bbc19c0794ba0d85ca457c5c704f3f9933c3005a53805be6dcd1) |
| Spend with the main key | The safe sent 10 XLM, authorized by an ML-DSA-87 signature. Fee 0.0027 XLM. | [a7c089…](https://stellar.expert/explorer/testnet/tx/a7c089dca230ef4d838e7f65e1f0574e5a08b9e4a5f319e1ff0ed0618b9f87bd) |
| Spend with any other key | Refused on-chain by the safe's own `WrongKey` error (#1). Nothing moved. | [4755dc…](https://stellar.expert/explorer/testnet/tx/4755dc8b8fef88b789849a34185fe2c749a009ca56708dcd95dabc8df2c40f9b) |
| Close the old account | Its 2 empty trustlines were removed and the account was deleted. Its last 2.12 XLM went to a `G...` address. | [6ea775…](https://stellar.expert/explorer/testnet/tx/6ea775a4c197b7b8b7732cc3f8de32de048bd5bdbf2760b6cb280486bf7e6a86) |

**Nothing left behind:**

- The old account no longer exists, so it holds no XLM and no classic tokens.
- DSOR, read from its contract after the close, is 0.0000000 at the old address.
  Closing an account doesn't remove Soroban balances, so this is checked, not assumed.
- Every XLM is accounted for: 9,997.1204438 moved + 0.7563251 move fee +
  2.1231811 sent at close + 0.0000300 close fee = 9,999.9999800, exactly what
  the account held.

The DSOR token used in this run is
[`CBRPU2SC…C47Y67`](https://stellar.expert/explorer/testnet/contract/CBRPU2SC564CINCNFBNG7VYFCUFRYOKDGA5I52IXYYQ6D3NSYNC47Y67)
(deployed in [f439b4…](https://stellar.expert/explorer/testnet/tx/f439b4e93f5513e6c88d751cf02522d8d92c11e4b0132eb40e77412d251da3bb),
minted to the old account in [0ffd11…](https://stellar.expert/explorer/testnet/tx/0ffd1197938393553fed492300a5d463e28290cf5e92eccb99521ee98bffffc2)).

**Key changes on the same safe**, in the same run. The demo uses a 60-second
waiting period so it can finish in one run; a real owner would choose days.

| Step | What happened | Transaction |
| --- | --- | --- |
| Rotate the main key | Took effect at once. Approved by the old main key, signed by the new one. | [a736f0…](https://stellar.expert/explorer/testnet/tx/a736f0d062ae28525024792b672d362047f0909685e556390f7bc29d79b25b6c) |
| Main key starts a backup change | Nothing changed yet: the backup key stays until the wait is over. | [9b7d40…](https://stellar.expert/explorer/testnet/tx/9b7d40409b800f29a075f14ae80153d3ddf19b917620604b461d912733e58d09) |
| Backup key cancels it | The change it didn't start is gone; the backup key is unchanged. | [b96d89…](https://stellar.expert/explorer/testnet/tx/b96d89a0c0bad04882ba35e50438c82201c2269a0da5edd380bb09bbc760e420) |
| Backup key starts a recovery | Waits before it can take effect. | [c3a174…](https://stellar.expert/explorer/testnet/tx/c3a174abb30a5096c9824e6d6691e26403615c9770c4dae75377f1eb34f703de) |
| Main key cancels it | The main key is unchanged. | [9fc4a1…](https://stellar.expert/explorer/testnet/tx/9fc4a1280212a70b4195e50f6de97ade6d69939e3def041be95371d727f8b03e) |
| A wanted backup change | Started by the main key, then finished by anyone after the wait. | [b0acc1…](https://stellar.expert/explorer/testnet/tx/b0acc1a810f4175d59118d340045f901803fcdb94270da3fa7dfdb9bf74d463d), [84507d…](https://stellar.expert/explorer/testnet/tx/84507db63148f06fc23d9415999bbebafcccf8c03b9c0e7d425e448d664e2c89) |
| Recovery of a lost main key | Started by the new backup key and a new main key, finished after the wait. | [1cc204…](https://stellar.expert/explorer/testnet/tx/1cc2041e045c8028cdd9ce89a715889e282790682a955c5aa1d4e13db05f9555), [44727d…](https://stellar.expert/explorer/testnet/tx/44727dbe90a1a2729403c8737d5821e7562dc4d492a90d828ae92b6a065d9237) |
| Spend with the recovered key | Accepted: 1 XLM sent. | [2dffc1…](https://stellar.expert/explorer/testnet/tx/2dffc17bb11ab62035de9f51b7a051e46c33a299095bdbe362e1d12a205b2bf3) |
| Spend with the replaced main key | Refused on-chain with `WrongKey` (#1). | [564311…](https://stellar.expert/explorer/testnet/tx/564311b7e3992ee6971ca597e2f7ba49b82424c7c67211bf7a35f356c18a0370) |

The demo runs its checks itself (24 in this run), exits with an error if any
fails, and saves every result and hash. This run's file is
[`docs/evidence/demo-2026-12-17T15-16.json`](docs/evidence/demo-2026-12-17T15-16.json).
Earlier runs, on the contracts deployed before v0.1.0, are kept beside it in
`docs/evidence/`.

### The web app with a real wallet

On 2026-12-18 the builder used the [live site](https://omnisafe.myacxt.site)
by hand, start to finish, with their own Freighter wallet on testnet: a fresh
account of 10,000 XLM, both keys' 24 words written on paper.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | Freighter signed once, and 9,998.2444065 XLM moved into a new safe, [`CD3IYV6A…`](https://stellar.expert/explorer/testnet/contract/CD3IYV6A4GD2T4OS77WRSMYQ53GBJ7Q3CZGLG2CTJDI3X7GSEQZN7FV2). Fee 0.6483904 XLM. | [ee4e7d…](https://stellar.expert/explorer/testnet/tx/ee4e7d1ba7d6ce7cfb960a3b8817805b527106eaa9a969c56a9e185cad75bbc2) |
| Close | The old account was deleted, and its last 1.1071931 XLM went to another account in the same wallet. | [d315c5…](https://stellar.expert/explorer/testnet/tx/d315c5194c944bbd7fb0ff3b1fc0a60f6f782a2d7dd11142505fe98148576b9f) |
| Check | The page read testnet again and found nothing left behind: moved, sent and fees add up to exactly 10,000 XLM. | [record](https://github.com/Mhiah/omnisafe-records/blob/main/records/2026-12/2026-12-18T19-11-22Z-CD3IYV6A.json) |
| Send | 1 XLM left the safe, approved by the main key typed back in from paper. Freighter signed only to pay the 0.0026876 XLM fee. | [d621dc…](https://stellar.expert/explorer/testnet/tx/d621dc0d905e39f57e655418203148b927ce1c5ff457324f89f5153ff0e52273) |

It held XLM only; the demo above covers other tokens. The run also showed
three problems our tests had not, kept in
[`docs/evidence/wallet-run-2026-12-18.json`](docs/evidence/wallet-run-2026-12-18.json)
and dealt with since:

- **Freighter showed the new account as empty** and warned "INSUFFICIENT FUNDS
  FOR FEE", while testnet held 10,000 XLM for it. That is Freighter's to fix,
  and its cause isn't confirmed. The page now explains that one warning while
  the wallet is asked to sign, and says to refuse on any other.
- **The computer's clock was a minute slow**, which halved the 2 minutes to
  sign. Looking into it showed something worse: a fast clock could have called
  a transaction expired while it could still land. Testnet's ledger times now
  decide both. With the clock set 64 seconds slow and 10 minutes fast, real
  transactions went through on testnet
  ([146d83…](https://stellar.expert/explorer/testnet/tx/146d83e47906e59ae943fbbceab1cfbca1db19063c3a58eca85badf45c8309cb),
  [12dcab…](https://stellar.expert/explorer/testnet/tx/12dcabbb28b9032c5de898eb117d1087b98364c611f8eab6fb70c42a725e45dd)).
- **The page's sentences were not in their own font.** Something outside the
  page, probably a browser extension, seems to have set one. The page now
  keeps its font when that happens, which the browser test checks, and it now
  shows correctly on that computer.

### Migration records

Every demo migration also writes a **migration record**, and
`npm run demo:publish` pushes it to the data-only repo
[**Mhiah/omnisafe-records**](https://github.com/Mhiah/omnisafe-records),
whose README lists every record. One record per move, in JSON
(`omnisafe-migration-record/1`, built by `scripts/lib/record.mjs`):

- **What the old account held**, each asset by code, kind (classic or Soroban
  only) and contract, in exact integer units.
- **Where each asset is after the move:** the amount in the safe, read on-chain
  right after the move, and the amount left at the old address, read on-chain
  after the account was closed.
- **The XLM, to the stroop:** moved, fees, and the last XLM sent at close.
- **The move and close transactions**, with stellar.expert links.
- **`nothingLeftBehind.pass`**, true only if the old account is closed, every
  asset is in the safe in full with none left, and every XLM is accounted for;
  and every check of the run.
- **Where it came from:** the mover, the Wasm hashes, the release (v0.1.0),
  and the OmniSafe commit, with `dirty: true` if `contracts/` or `scripts/` had
  uncommitted changes when it ran.

Anyone can check a record against the chain with
`omnisafe verify-record` ([Rust SDK and command line](#rust-sdk-and-command-line)).

A record holds public data only: addresses, amounts and transaction hashes,
never a key. For example
[`CBIM75RR…` on 2026-12-17](https://github.com/Mhiah/omnisafe-records/blob/main/records/2026-12/2026-12-17T17-11-48Z-CBIM75RR.json):
nothing left behind, 24 of 24 checks, run from commit `71db86e` with
`dirty: false`. The first record,
[`CDG23MUM…`](https://github.com/Mhiah/omnisafe-records/blob/main/records/2026-12/2026-12-17T16-09-03Z-CDG23MUM.json),
also passed, but ran while the record code itself was not yet committed, so it
says `dirty: true`.

The web app offers the same record to download after a move. It names the
web app as its source instead of a commit. The one from the
[real-wallet run](#the-web-app-with-a-real-wallet) is
[`CD3IYV6A…`](https://github.com/Mhiah/omnisafe-records/blob/main/records/2026-12/2026-12-18T19-11-22Z-CD3IYV6A.json).

## The problem

A normal Stellar account address (`G...`) *is* its Ed25519 public key, so the
key guarding the money is public from the day the account is made. That's safe
today. A large enough quantum computer could turn a public key into the private
key and sign for the account.

Stellar plans to fix this for existing accounts. Its
[latest update](https://stellar.org/blog/foundation-news/stellars-quantum-preparedness-update)
aims for Q1 2027: a `G...` account will be able to add a quantum-safe signer
without changing its address or moving its balance. Until that ships, the only
way to put money that already exists behind a quantum-safe key is to move it into a contract account that checks
ML-DSA signatures, which Protocol 30 (CAP-87) made possible. Doing that by hand
means making an ML-DSA key (few wallets make one yet), deploying a contract
account, moving every asset one by one while keeping XLM back for fees, and
closing the old account. Miss a step and money stays behind on the exposed key.

## Who it's for

- **People keeping savings in an existing Stellar account.** XLM, stablecoins
  or other tokens held for years in an account whose public key has been
  visible since it was made. They want that money behind a quantum-safe key
  without learning how contract accounts work.
- **Anyone who has to show that a move was complete.** For example a small
  project or business whose account has one key and is rarely touched. Accounts
  with several signers are not supported: the move stops until the extra
  signers are removed, and a safe has a single spending key.
- **Wallet and tool builders.** The client library (`scripts/lib/omnisafe.mjs`)
  and the published message formats (`docs/MESSAGES.md`) let another wallet
  offer "move this account to a quantum-safe one" without designing it again.

**Why not just wait for Q1 2027?** For many people waiting is the right answer.
No quantum computer can break an Ed25519 key today, Stellar's plan says an
account [doesn't need to migrate](https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan)
to become quantum-safe, and adding a signer should be simpler than moving.
Stellar also says the [timing can change](https://developers.stellar.org/docs/build/quantum-readiness).
OmniSafe is for owners who want one of these:

- **ML-DSA-87 on their money now**, instead of when that upgrade arrives.
- **A contract account anyway**, with a backup key whose recovery waits and can
  be cancelled. Stellar's plan itself expects enterprise wallets to move to
  quantum-safe contract accounts in 2026.
- **An old account emptied and closed for good**, with a check that nothing was
  left in it. That stays useful after the upgrade.

The cost is real: the safe has a new address (`C...`), so it has to be updated
everywhere the old one is used, and
[some services don't support `C...` addresses yet](https://developers.stellar.org/docs/build/quantum-readiness).

**Who it is not for yet.** Anyone moving real money: it is not audited and runs
on testnet only. Anyone who needs a hardware wallet: most wallets and devices
don't make ML-DSA keys yet.

## What OmniSafe does

1. **Lists everything** the old account holds: XLM and classic tokens from the
   account itself, plus any token that lives only on Soroban, which the owner
   adds by contract ID (see [below](#tokens-that-live-only-on-soroban)).
2. **Makes two ML-DSA-87 keys**: a main key for everyday use and a backup key
   kept offline. The client makes them from Web Crypto randomness
   (`crypto.getRandomValues`), the same way in Node.js and in a browser, and
   keeps them in memory only.
3. **Checks that every token can reach the safe** and **what the one
   signature would authorize**, before anything is signed. A token whose
   issuer must approve holders stops the move until the issuer has approved
   the safe (see [below](#tokens-that-need-the-issuers-approval)). The
   move's simulation shows every call the old account's signature covers.
   OmniSafe refuses to sign unless that is exactly the mover's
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
  ([`docs/MESSAGES.md`](docs/MESSAGES.md)). The nonce moves on with every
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

## Tokens that need the issuer's approval

Some classic tokens, often regulated ones such as stablecoins, can only be
held by addresses their issuer has approved (the issuer's "authorization
required" setting). The new safe is a new address, so the issuer has to
approve it too. We tested what happens on testnet
(`scripts/prove-issuer-approval.mjs`, run on 2026-12-17 against the v0.1.0
mover, results in
[`docs/evidence/issuer-approval.json`](docs/evidence/issuer-approval.json)),
with a token RUSD that needs approval:

| Case | What happened | Transaction |
| --- | --- | --- |
| The client checks before signing, with the safe not yet approved | It stops and says: "RUSD needs its issuer (G…) to approve your safe address C… before the move. Nothing is sent until then." | none needed |
| The move sent anyway | Refused in simulation by the token itself (error #11, `BalanceDeauthorizedError` in Stellar's token contract), so nothing was sent. The owner still had all of the RUSD and XLM. | none, nothing sent |
| The issuer approves the safe's address, **before the safe exists** | Works, because the address is known in advance. The client then finds nothing in the way. | [3ca7bd…](https://stellar.expert/explorer/testnet/tx/3ca7bd27d493afdebf466300ffcfa38a167971811e3e71c0b10255aefbce9285) |
| The same move after approval | All 100 RUSD moved into the safe, 0 left. | [0cfd69…](https://stellar.expert/explorer/testnet/tx/0cfd69dbd306c3a02bd9ad3d24e5b1d09c9abcff6926b679ed1b2903a16f1760) |
| The safe spends it | 1 RUSD sent to another approved holder. | [43fd4c…](https://stellar.expert/explorer/testnet/tx/43fd4cee7b1b58f4ff34747cf2e2684bee017b18f063620a9f245c2501aeb275) |

So before signing, OmniSafe asks every classic token whether it accepts the
safe as a holder, and it stops if the answer is no. It also stops if the
issuer has frozen the old account's holding, because that can't be sent. If
the issuer can take a token back (clawback), OmniSafe warns that the issuer
keeps that power over the safe's balance too, but this doesn't stop the move.
The main demo runs the same check for TUSD and TEUR, which need no approval.

## The contracts

### Safe (`contracts/safe`)

A Stellar contract account. Every authorization it gives, for a token
transfer or any other call, runs `__check_auth`, which accepts only an
ML-DSA-87 signature by the owner's main key, made with the context string
`omnisafe/v1`.

- **Keys proven at creation.** Both keys sign a setup message before the safe
  exists, so a mistyped key can't lock the money away. Main and backup must
  differ at creation (see [Known limits](#known-limits) for the one way they
  could later match).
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

## What's new compared with existing work

Plain ML-DSA contract accounts already exist on Stellar, including Stellar's
own example ([`stellar/soroban-examples/ml_dsa_account`](https://github.com/stellar/soroban-examples/tree/main/ml_dsa_account)).
An ML-DSA account on its own is not the new part, and neither is moving funds
into one: other projects do that too, and one of them also does it in a single
transaction. We found no other tool that does all of this:

- moves the **full balance** of every classic token and of each Soroban-only
  token the owner lists, plus all the XLM Stellar lets an open account give up,
  with **one signature**, after checking that the
  signature allows nothing else;
- then **closes** the old account;
- then **checks on-chain that nothing was left**, and writes a record of it
  that anyone can recheck.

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

## Proven on testnet before building

Run with throwaway accounts on 2026-12-15, before the contracts were written
(`scripts/prove-facts.mjs`, results in `docs/evidence/step1-facts.json`):

| Question | Answer | Transaction |
| --- | --- | --- |
| Can an account be closed straight into a contract address? | No. The transaction format refuses a contract as the destination. | Refused before sending |
| Can a token move from a `G...` account to a contract address? | Yes, in full, with no trustline needed on the contract side. | [895b3e…](https://stellar.expert/explorer/testnet/tx/895b3eb424117ca233f8572fd323d9f9a91d606936928df02607bf7b4263da05) |
| Can all the XLM move? | No. The network keeps the minimum balance. | Refused in simulation |
| Can all XLM above the minimum move? | Yes. | [b3d601…](https://stellar.expert/explorer/testnet/tx/b3d60107abc41faf76c005515f1019d5e0a9a62cea0733cb796c83da5e49e04a) |
| Can the old account then be closed into a `G...` account? | Yes, after removing the empty trustline. The account is deleted. | [b4f099…](https://stellar.expert/explorer/testnet/tx/b4f099ecc19341fbaa18e5dac4aa5712edddb428c9775ba54cde7c799dd3c70d) |

## Measured cost

On testnet, from the run above:

| Transaction | Fee | Size |
| --- | --- | --- |
| Full move: create the safe, check both ML-DSA-87 key proofs, move 2 classic tokens, 1 Soroban token and XLM | 0.76 XLM | 31,548 bytes |
| Spend from the safe with one ML-DSA-87 signature | 0.0027 XLM | 8,208 bytes |

The same move, the same size, cost 0.55 XLM in a run on 2026-12-16 on the
earlier deployment; the fee is what the network charged at the time.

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

## What the tests prove

`cargo test` runs 42 contract tests (safe 22, mover 14, demo token 6), with
real ML-DSA-87 keys and signatures, and 67 tests of the
[Rust SDK and command line](#what-the-sdks-tests-prove).

**The invariant: nothing is left behind.** After any migration the old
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

**Forged signatures.** `contracts/safe/src/fuzz.rs` sends 600 forged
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

**Replayed on a real testnet account.** `contracts/mover/src/replay.rs` runs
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

The snapshot is made by [`tools/rpc-snapshot`](tools/rpc-snapshot), a small
tool built for this repo: `stellar snapshot create` in CLI 30.0.1 leaves out
accounts, trustlines and contract code
([reproduction](docs/upstream/stellar-cli-snapshot-create.md); related open
issue [stellar/stellar-cli#1739](https://github.com/stellar/stellar-cli/issues/1739)).
`npm run snapshot-account` saves it again.

Safe:
- The main key authorizes; the backup key and other keys don't.
- A signature with one flipped bit is refused, and a signature only covers its own payload.
- Creation fails unless both keys sign, and if they're the same key.
- Key changes need the safe's own authorization.
- Rotation moves authorization to the new key, which must sign too.
- A backup change waits out the delay; once finished, the old backup can no longer start a recovery and the new one can.
- The current backup key can cancel a backup change it didn't start; the main key and other keys can't, and a signed cancel can't be reused.
- A second backup change on top of a pending one, a key already in use, or a new backup key that didn't sign is refused.
- A finished recovery drops a backup change the old main key started.
- Recovery waits out the delay, can be cancelled by the main key, and can't be replayed.
- The signed messages match the shared vectors in `scripts/test/vectors.json`.

Mover:
- One call creates the safe at the predicted address and moves every listed token in full and the given XLM.
- The new safe accepts only the main key.
- A token that lives only on Soroban moves in full alongside the classic ones.
- A token that doesn't fully leave the old account (a test token that keeps 1 unit back) fails the whole move with `LeftBehind`, and nothing moves, not even the tokens listed before it.
- XLM can't be listed as "move in full"; a bad key proof or a missing owner signature moves nothing.
- One safe per owner.

Demo token: mint and transfer, no overspending or negative amounts, transfers
need the sender's authorization, an allowance is spent once, a balance can't
pass the largest possible amount, and spending 0 needs no allowance.

**Contract coverage.** `cargo test` runs 92.7% of the lines of contract code, measured
with [cargo-llvm-cov](https://github.com/taiki-e/cargo-llvm-cov) 0.9.4 on
2026-12-17, test files left out:

| File | Lines covered | Line coverage |
| --- | --- | --- |
| `contracts/safe/src/lib.rs` | 274 of 289 | 94.8% |
| `contracts/mover/src/lib.rs` | 63 of 66 | 95.5% |
| `contracts/demo-token/src/lib.rs` | 106 of 123 | 86.2% |
| **All contract code** | 443 of 478 | **92.7%** |

What no test reaches, so you know exactly where the gaps are:
- **Four refusals without a test of their own:** in the safe, `KeyInUse` when
  a backup change is finished but its new key has become the main key in the
  meantime, `KeyInUse` when a recovery names a new main key that is already
  in use, and `NoRecovery` when cancelling a recovery that was never started;
  in the mover, `BadAmount` for a negative XLM amount.
- **Two safe functions the Rust tests don't call:** `fingerprint` (a read
  helper) and `extend` (keeps the safe alive; the client calls it on testnet).
- **The rest:** code generated by `#[contracttype]`, and demo-token functions
  nothing in OmniSafe uses (`burn`, `burn_from`, `name`, an expiry check).

The Coverage workflow (`.github/workflows/coverage.yml`) measures it again on
every push and fails if the number in
[`docs/coverage.json`](docs/coverage.json), which the badge shows, no longer
matches.

<a id="what-the-sdks-tests-prove"></a>

**The Rust SDK and command line** (54 and 10 tests, and 3 README examples that
are compiled, one of them run) work offline on real testnet answers saved in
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

They cover 95.2% of the lines of the two crates
([`docs/coverage-sdk.json`](docs/coverage-sdk.json)), measured apart from the
contracts. What they don't reach is mostly text for rare answers.

`npm test` runs 161 offline tests: 51 of the JavaScript client and 110 of the web app's step flow, key handling, wallet connection, holdings view, review, signing, close, check, safe, security headers, site files and desktop layout (`npm run test:web` runs only those 110). The client tests cover:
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
- Read-only checks (balances, the "nothing left behind" check) fetch no account first, so an RPC answer that wrongly says an account doesn't exist can't break them. If the connection drops before any answer arrives, a read is asked again, up to 4 times; an answer from the network, even an error, is never retried. Nothing that moves money is retried this way.
- Building a transaction reads its source account first. That read is asked again, up to 4 times, when RPC wrongly says "Account not found" (seen on testnet on 2026-12-17 for a funded account) or gives no answer. If RPC still denies the account, Horizon is asked too, and if Horizon has it, or can't be asked, RPC is asked for about a minute more (on 2026-12-19 it denied a funded account for longer than 4 tries take). The time limit for signing starts only once the account is found. Nothing is signed or sent meanwhile, an account that really doesn't exist still fails, and any other answer is not retried.
- The [migration record](#migration-records): a complete move says nothing was left behind; one unit of a token left at the old address, a token short in the safe, an old account still open, or XLM off by one stroop each makes it say no; a failed check elsewhere in the run is kept; a secret key or a bad hash can't go into a record.

The web app tests (`web/test/`) cover:
- The step flow (`web/src/flow.js`): no screen opens before the one before it is done; a blocker in the holdings keeps the keys screen closed; Review opens only once both backups are checked; making a key again, or changing the recovery delay, undoes the review; the recovery delay defaults to 7 days, gets a warning under 1 day, and refuses anything under 60 seconds; once the move is sent, the keys, the delay and the earlier screens are locked; an unknown result keeps the same transaction, so a second one is never signed; an expired or failed move unlocks signing again; the close destination must be a G or M address other than the old account; the state holds only fingerprints, never a seed.
- Key handling (`web/src/keys.js`): a 32-byte seed is exactly 24 BIP39 words and back (standard vectors and random seeds); typed words ignore spaces and capitals but refuse a wrong count, an unknown word or a bad checksum, without repeating the words in the error; keys come from `crypto.getRandomValues`, and a missing, short or all-zero source is refused; the check asks for three different random positions spread over all 24 words, and passes only with all three right; keys are wiped after use (also on an error), when replaced, and when the page is left; working out the move borrows both keys without wiping them, and only once both backups are checked; a new main key is lent only once its backup is checked, and kept for another try until it is wiped; nothing writes to the console; and no file under `web/src` (the test finds them itself, so a new one can't be left out) uses storage, cookies, the console or the network.
- Wallet connection (`web/src/wallet.js`, `web/src/test-signer.js`, against a stand-in wallet): a wallet on testnet signs exactly the transaction it is given, once, for testnet; a wallet on another network is refused with the network named; a wallet that hands back a different transaction is refused, so nothing is sent; a refusal, a missing wallet and a bad address each give a plain sentence; the test account is funded once by Friendbot and signs without its secret ever being reachable; and a failed funding leaves no test account.
- The holdings view (`web/src/holdings.js`, screen 2): amounts are exact and grouped, with every decimal place, up to the largest classic balance; each holding is listed with its kind, XLM first; blockers from the account and from token issuers are both shown and stop the move, while clawback only warns; an account not yet on testnet says so and can't continue; holding only XLM is an empty state, not an error; what goes to the step flow is plain data; and a token contract ID to add must be a `C...` address that isn't XLM or already listed.
- The review (`web/src/review.js`, screen 4): every token moves in full and the XLM above the reserve, the most the fee can be and a little for the close; what the one signature must authorize is exactly the amounts shown; an account that changed since it was last read says so; too little XLM to pay the fee and keep the reserve blocks signing and says how much more is needed, and so does having nothing to move; new account or issuer blockers stop signing while clawback only warns; and every recovery delay offered reads plainly and is one the step flow accepts.
- Signing (`web/src/sign.js`, screen 5, against a stand-in network and wallet): the move is checked, then signed, then its hash noted, then sent, in that order; a check that finds anything beyond the move, a needed restore or a failure while building stops before the wallet is asked; a wallet that says no sends nothing; every answer from the network becomes one plain outcome, and with no answer the hash is kept to ask about that same transaction; the step flow then refuses a second signature, while a failed, expired or refused move allows one; and a later look calls a transaction expired only when testnet shows it, whatever the device's clock says. While a wallet is asked to sign (`web/src/screens/tx.jsx`), the page explains Freighter's mistaken fee warning and no other.
- The close (`web/src/close.js`, screen 6): an address that asks for a memo ([SEP-29](https://github.com/stellar/stellar-protocol/blob/master/ecosystem/sep-0029.md)) is refused, because the close adds none, and an `M...` address is not (also checked against real testnet accounts on 2026-12-19); it sends all the old account's XLM less the fee (the base fee for each trustline removed and for the merge), and removes every trustline while Soroban tokens, which have none, are left out; a token that arrived since the move, an account blocker or too little XLM for the fee stops it; an account already gone can't be closed again; the last XLM goes only to a G or M address that exists on testnet and isn't the old account (an M address is checked by the account behind it, and a refused address is never looked up); and the close transaction sets each trustline to zero, then merges into the address given, an exchange's M address kept whole.
- The check (`web/src/verify.js`, screen 7), built on the same [migration record](#migration-records) as `npm run demo`: a complete move and close says nothing was left behind, with every XLM accounted for; one unit of a Soroban token at the old address, an old account still open (its classic tokens then read, not assumed), a token short in the safe, or XLM off by one stroop each says no, in a plain sentence; and the record to download holds public data only and refuses a secret key or a bad hash.
- The safe (`web/src/safe.js`, screen 8): its balances are exact, XLM first; fees are paid by a G account that is neither the closed old account nor the safe; a send is exact, never more than the safe holds, with the token's decimal places, to a G or C address other than the safe (an M address is refused for now); and typed words are matched to the safe's keys by fingerprint, so the backup key's words, or any other key's, are refused before anything is signed; and only the current main key's words replace the main key, with a new key that is neither of the safe's keys; each time-locked change is started and stopped only by its own key (a backup change by the main key, stopped by the backup key; a recovery by the backup key, stopped by the main key); a change counts as done only when testnet's state, read back, shows it; and a waiting change is ready only a few seconds after its time, with the time left said in words.
- The security headers (`web/test/headers.test.mjs`): the Content-Security-Policy in `web/index.html` and the one `vercel.json` sends are the same, the header adding only what a page can't set itself (no framing, HTTPS only); scripts come from the site only, with no inline scripts or eval; the page may contact only the testnet RPC, Horizon and Friendbot; fonts come from the site; and the other headers (HSTS, no sniffing, no framing, no referrer, camera, microphone, location, payment and USB off) are sent.
- The test account (`web/src/test-tokens.js`, `web/src/test-signer.js`, against a stand-in network): it gets two classic tokens, TUSD and TEUR, and DSOR, which lives only on Soroban, all made fresh by throwaway accounts whose secrets are never handed out; if any of them can't be made within a minute, a new account with only XLM is used and the page says so, never one that has some of them;
- Opening a safe again (`web/src/open.js`, against a stand-in testnet): the old account's address or the safe's own finds the safe and every token the move named; only a contract running exactly the released safe code is opened; a typed secret key is refused with a warning; when testnet no longer says what moved in, the safe still opens and says so; and no step of a move can run beside an opened safe. Also checked on testnet on 2026-12-21: the browser journey reloads the page, opens the same safe both ways, and sends from it; and a separate run opened a safe holding a token while its old account was still open and a recovery was waiting, both ways, saw all three, and finished the recovery from the page ([`74b6fe5a…`](https://stellar.expert/explorer/testnet/tx/74b6fe5a00d7512d7220484b7e48cdf76cb4469d1c72ddda4c6898d390aed329));
- An interrupted move (`web/src/resume.js`, against [the record Horizon keeps of a real move](web/test/fixtures/move-record.json)): the amounts, the XLM balance before the move and what the one signature allowed are read back exactly from the move's own transaction, and another account's transaction or a failed one is refused; the account then goes straight to its close, with no way to start a second move; if the safe was used since, the page says so and shows what the move transferred; XLM that arrived after the move is called extra, not lost; and a classic token whose contract nobody has created is named, and its contract is created by a throwaway account, not the user's;
- The fee limit (`prepareCall`): a call whose fee could go above the most the user was shown is refused before signing. On testnet the fee never went above it, so the refusal itself is only tested offline;
- The site files (`web/test/site.test.mjs`): the page has its link-preview tags, with the full address of a 1200 × 630 preview image that exists, plus its tab and home-screen icons, the tab icon being exactly the logo in `web/src/logo.js`; and Vercel builds `site/` with `npm run build:site`, leaving out esbuild's metafile, while only files with a content hash in their name are cached for good.

`npm run demo` runs 24 checks on testnet, all listed in
[the result](#the-result-on-testnet)'s evidence file, including that the
shared deployment has at least 60 days of lifetime left and that every token
can reach the safe.
`node scripts/prove-issuer-approval.mjs` runs 5 more for
[tokens that need the issuer's approval](#tokens-that-need-the-issuers-approval).
`npm run browser-proof` runs 18 in a web page, testnet move included
([Run it in a browser](#run-it-in-a-browser)).
`npm run e2e:web` drives the web app itself through the whole journey, and
through an interrupted one, on testnet in a headless browser ([Build and test](#build-and-test)).

GitHub runs the builds, all the offline tests and the coverage measurement on
every push (the Build, Tests and Coverage badges at the top). The Build workflow also checks the contracts it
builds are byte for byte the Wasm deployed on testnet. A tag starting with `v`
runs the Release workflow instead ([Verified build](#verified-build)), which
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
[`docs/scout/reviewed.json`](docs/scout/reviewed.json). After the fixes, Scout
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

## Verified build

The contracts on testnet were not built on a laptop. GitHub built them from a
tagged commit, signed a record of that build, and the deployment was made from
exactly those files:

1. **Build.** Pushing the tag `v0.1.0` ran
   [`.github/workflows/release.yml`](.github/workflows/release.yml)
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
5. **Deploy from the release.** [`scripts/deploy-release.mjs`](scripts/deploy-release.mjs)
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
  gives the same two hashes ([Verify it yourself](#verify-it-yourself)).
- There is no `stellar contract verify` command in Stellar CLI 30.0.1;
  `stellar contract info build` is the CLI's check.
- Stellar's shared [soroban-build-workflow](https://github.com/stellar-expert/soroban-build-workflow)
  can't be used yet: it installs Stellar CLI 28.1.0, which can't build
  `soroban-sdk` 30 contracts. So stellar.expert doesn't show a "verified"
  badge for these contracts. The attestation above is the same kind of record
  that workflow makes, from OmniSafe's own workflow.

## How to run

### Requirements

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
[Verify it yourself](#verify-it-yourself).

On 2026-12-19 the commands in this README were followed from a fresh clone, with
empty cargo and npm caches, on Ubuntu with the tools above already installed:
the build gave the deployed hashes, and every test, `npm run verify`, the demo,
the browser proof and the end-to-end test passed. The first try of the demo
stopped when testnet RPC denied an existing account; the client now waits that
out ([What the tests prove](#what-the-tests-prove)).

**Environment variables: none.** No secrets, API keys or `.env` file are
needed. The demo makes throwaway testnet accounts and funds them from
Friendbot.

### Build and test

```bash
git clone https://github.com/Mhiah/OmniSafe
cd OmniSafe
stellar contract build   # first: the mover's tests deploy the built safe
cargo test               # 109 tests, about 4 minutes with the first build
npm install
npm test                 # 161 offline tests
```

The web app was built screen by screen (plan in
[`plans/web-app/plan.mdx`](plans/web-app/plan.mdx)): screen 1,
Connect; screen 2, What your account holds; screen 3, Make and save your
keys (each key's 24 words stay hidden until asked for, leave the page once
the user says they are written down, and are checked by typing three back);
and screen 4, Review the move (the account read again, the safe's address,
every amount, the most the fee can be, the recovery delay, and a confirm
dialog before the wallet is asked to sign); and screen 5, Sign the move
(what the signature allows checked first, one signature, and with no answer
yet the page keeps asking about that same transaction and never asks for a
second; on testnet a test account moved 9,998.3140888 XLM this way in
[130e9a…](https://stellar.expert/explorer/testnet/tx/130e9a56a0d1669417c03ec2c90dc30234dc1ceb2e5aaed054797d329c143ecf));
and screen 6, Close the old account (its empty trustlines removed and its
last XLM sent to an address that is checked first, in one transaction; on
testnet a test account gave its last 1.0981637 XLM back to Friendbot in
[bb5ab6…](https://stellar.expert/explorer/testnet/tx/bb5ab6992eb68897952a770117f5a027f003997b215fdc035e796addb9857e2a));
and screen 7, Nothing left behind (the old address and the safe read back
from testnet after the close, every asset before and after, every XLM
accounted for, and the migration record to download; on testnet a test
account moved in
[b3c022…](https://stellar.expert/explorer/testnet/tx/b3c02292d09fcc16e9cbe5968359c45ed698dd4ae843bf5171efd92e5582af2e),
closed in
[f706d7…](https://stellar.expert/explorer/testnet/tx/f706d702c4ba98def818a4b40f29cc2331e8d7ccbec8dcd8617c4e7ae3f7aaa4),
and the screen found nothing left behind: 9,998.3131750 XLM in the safe,
plus 0.5885917 and 0.0000100 in fees and 1.0982233 back to Friendbot,
exactly 10,000);
and the first part of screen 8, Your safe (what the safe holds, the account
that pays its fees, and sending from it: the main key loaded from its 24
words for that one send, checked against the safe, then wiped; on testnet
the backup key's words were refused before signing, and the main key sent
10 XLM from a safe in
[c0e084…](https://stellar.expert/explorer/testnet/tx/c0e084fe5cd6a5a66e2a39798638d4283cd236ac92fee9aedf562e756af6c82f),
its fee paid by a Friendbot-funded test account); and the second part,
Replace the main key (a new main key made and saved as on screen 3, then
the change approved by the current main key's words and read back from
testnet; on testnet the backup key's words and the new key's own words were
each refused before signing, the main key was replaced in
[d008c2…](https://stellar.expert/explorer/testnet/tx/d008c206bd8f3eebd52dea476f7f134b8aafa1643cb76112a476b145f2e0fcdd),
and afterwards the old main key's words were refused for a send while the
new key's sent 1 XLM in
[3f6f01…](https://stellar.expert/explorer/testnet/tx/3f6f01bac52f667f6b8b583f8c19dc6c8079b7436582c783db657b05f93e45d2));
and the third part, Change the backup key and Recover, the two changes
that wait out the safe's recovery delay (a backup change is started by the
main key and can be stopped by the current backup key; a recovery is
started by the backup key and can be stopped by the main key; once the
delay has passed, either is finished with no key). Waits are counted on
testnet's clock, read from its latest ledger, since a device's clock can be
off (the one used in testing ran 64 seconds behind). On testnet, with the
60-second demo delay, the wrong key was refused before signing for a start
and for a stop; a backup change was started, stopped, started again and
finished
([5907eb…](https://stellar.expert/explorer/testnet/tx/5907eb35b35d6a6a978a3cee509e49fd6bcc6f3152cebb08118eed5b95ac3921));
a recovery was started, stopped, started again and finished
([fb884c…](https://stellar.expert/explorer/testnet/tx/fb884cb4fe000d039e3d470ba5093413dd0d7073a278eb915c7fb22b2e9731f9));
and then the lost main key's words were refused for a send while the
recovered key's sent 1 XLM
([8c6741…](https://stellar.expert/explorer/testnet/tx/8c6741ed9b97bc7c4bb5e56fbaeec170aabc59556e8e8ea92151b3fa61d54f53)).
Starting a backup change or a recovery cost 0.09 to 0.1 XLM in fees there,
about 17 times a main key replacement. Almost all of it is rent (0.093 XLM
of the 0.099 for a backup change, from the fee breakdown testnet's RPC
gives). Starting a change adds the waiting key's fingerprint and its time to
the safe's record, about 76 bytes, and every call keeps that record alive
for 150 days, so 150 days of rent on the new bytes is paid at once.
Replacing the main key leaves the record the same size, and stopping or
finishing a change makes it smaller (no rent is refunded), so those cost
little. Avoiding it would need a contract change, which is out of scope for
v0.1.0.
To run it locally on testnet:

```bash
npm run dev:web          # builds web/dist and serves http://127.0.0.1:8790
```

An end-to-end test drives the built page in a real browser (Playwright
1.66.0, headless Chromium, a phone-sized window) through the whole journey
on testnet with the page's own test account
([`web/e2e/journey.spec.mjs`](web/e2e/journey.spec.mjs)), which holds XLM,
two classic tokens and one that lives only on Soroban. It makes and saves
both keys, signs the move, closes the old account into Friendbot, and waits
for the page to say nothing was left behind, for all four assets. Then from the safe it tries a
send with the backup key's words, which is refused before signing, and a
send of 1 XLM with the main key's words. It reloads the page, opens the same
safe again by its own address and by the closed account's (and is refused for
a contract that isn't a safe), and sends 1 of the Soroban-only token. It also asks Horizon
itself, not the page, whether:

- the move, the close and both sends succeeded;
- the old account is gone;
- the first fee account sent the one send and nothing else, so the refused send
  never reached testnet.

Throughout, it also checks that the page used no browser storage at all (no
localStorage, sessionStorage, IndexedDB, cookies or cache), contacted no
host but the site, the testnet RPC, Horizon and Friendbot, and broke no
Content-Security-Policy rule. A second, short test presses Connect wallet
with no wallet installed: the wallet code loads within the CSP, the page
says "No wallet was found", and only the wallets kit's own entries are
written (see [The page's security](#the-pages-security)).

A third test ([`web/e2e/interrupted.spec.mjs`](web/e2e/interrupted.spec.mjs))
interrupts a move. It connects a wallet, a stand-in that answers the page as
the Freighter extension does and signs with the test's own key, to an account
that also holds a token whose contract nobody has created. The page names that
token and creates its contract without asking the wallet. The test then signs
the move and reloads the page as soon as the move is sent, before any answer.
Connected again, the page says the account has already moved, closes it, and
finds nothing left behind for all five assets, with two wallet signatures in
all: one for the move and one for the close. On 2026-12-21 the move was
[8e886e…](https://stellar.expert/explorer/testnet/tx/8e886edaea8bb7f78d093d552180dd88889484619a48f78b581a63c318b258b2)
and the close
[9b35ac…](https://stellar.expert/explorer/testnet/tx/9b35ac0b346b6432a6507c1d5bfb3a3148112a89aeb6e401d6017c2ffce600c8).

The keys are throwaway testnet keys. Their words are typed into the page
without appearing in step names or logs, and the tests save no traces,
screenshots, videos or page snapshots. The first journey, then shorter, took
52 to 54 seconds in each of
two runs in a row on 2026-12-18 (moves
[f39241…](https://stellar.expert/explorer/testnet/tx/f39241ccbabb3e820d9f8151f05d8cbaece2f74bf63334932d5f5ad49f754285)
and
[58490e…](https://stellar.expert/explorer/testnet/tx/58490e7cf8f93429498ae0e54829606a3fffa23839871f7779718e42a1057873)).
Because it talks to testnet, GitHub runs it on demand (the End-to-end
workflow) and before every release, not on every push.

```bash
npx playwright install --with-deps --only-shell chromium   # once
npm run e2e:web          # about 2 minutes
```

### The page's security

Everything runs in one static page, with the keys in its memory, so
everything the page loads runs next to them. What it may do:

- **Content-Security-Policy.** Scripts come only from the site itself:
  no inline scripts, no eval, nothing from another host. The page may
  contact only the testnet RPC, Horizon and Friendbot. Fonts are served by
  the site. Inline styles are allowed, because the wallets kit writes its
  styles at run time and the dialog sets some on the page. The same policy
  is in [`web/index.html`](web/index.html) and in
  [`vercel.json`](vercel.json). The live site's header also forbids framing
  and plain HTTP, and sends HSTS, `nosniff`, no referrer, and camera,
  microphone, location, payment and USB off. `npm test` checks the two
  policies agree and stay this strict.
- **What is in the bundle.** Every package the page loads is listed in
  [`web/bundle-packages.json`](web/bundle-packages.json) with the reason it
  is there. `npm run build:web` lists them with their sizes (about 1.27 MB
  loaded with the page, 45 packages) and fails if one appears that isn't
  listed. The Build workflow runs that on every push.
- **The wallet code loads only when a wallet is used.** The wallets kit
  and its Freighter module (about 110 KB, 10 packages) are fetched when
  Connect wallet is pressed, never on the test-account path. (The Stellar
  SDK's contract client, about 48 KB more, is also split off, and the app
  never calls it.) The build
  fails if any of it loads with the page.
- **Storage.** The app's own code uses no storage, cookies, console or
  network calls of its own (a test scans every file in `web/src`), and
  keys live only in memory and on the user's paper. The wallets kit,
  once loaded, keeps a few entries of its own in `localStorage`: which
  wallet was used and, once connected, the account's public `G…` address.
  It never sees a key: the safe's keys never pass through it. Those
  entries stay after the page is closed, so someone using the same browser
  could see which account was connected; that address is public on the
  ledger anyway. A run with the test account stores nothing.
- **`npm audit`** reports 29 findings (8 high, 9 moderate, 12 low), all in
  packages the wallets kit installs for wallets this page doesn't use (the
  HOT wallet's NEAR and Solana SDKs, Reown AppKit and their dependencies:
  `zod`, `elliptic`, `secp256k1`, `jayson`, `stream-json`, `uuid`, and an old
  `semver`). None of them is in the bundle. The only flagged packages that
  are, the kit itself and `@stellar/freighter-api`, are flagged for what
  they depend on, and the bundled code includes none of that. The fix npm
  offers is to go back to wallets kit 1.9.5, a major version older.

### The live site

The web app is a static site hosted on Vercel, live at
[omnisafe.myacxt.site](https://omnisafe.myacxt.site) since 2026-12-18.
[`vercel.json`](vercel.json) tells Vercel to run `npm ci` and
`npm run build:site`, which builds the page and puts together `site/`: the
page, its built files, its icons and its link-preview image, and nothing
else (no sources, no tests, no esbuild metafile). Fonts and the split-off
wallet code have a content hash in their file names, so they are cached
for good; the page and `main.js` are not.

The logo, the Sliding O, is the O of OmniSafe as two halves sliding into
place: everything moving into one safe. It is drawn once, in
[`web/src/logo.js`](web/src/logo.js), and used by the Connect screen and
by `node web/brand/make-images.mjs`, which draws the link-preview image
([`web/og.png`](web/og.png), 1200 × 630) and the icons
([`web/favicon.svg`](web/favicon.svg),
[`web/apple-touch-icon.png`](web/apple-touch-icon.png)) in the page's own
look. They are committed, and a test fails if the tab icon stops matching
the logo.

Two checks run against the live site:

```bash
npm run check:live                                   # headers, preview tags and image, icons, caching, HTTPS, nothing extra served
E2E_BASE_URL=https://omnisafe.myacxt.site npm run e2e:web   # the same browser tests, on the live site
```

Both passed on 2026-12-18. The journey on the live site made a
[move](https://stellar.expert/explorer/testnet/tx/6c9d2471416f01eaccad5bb4f8e048fc6dc7d5a2fb12b3850e102bafd6780609),
a [close](https://stellar.expert/explorer/testnet/tx/70bdfd64ec55b8e8c04211ebca7ff9f81830e68b45c1b8b0eddc722823c4f2aa)
and a [send from the safe](https://stellar.expert/explorer/testnet/tx/679c8cc04a2415d66d3507c606e1a09f841c7b8ccc5781dd1a0a14f0ffa7b141),
with the page's own test account.

### Run the whole move on testnet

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
[migration record](#migration-records) to `docs/evidence/record-latest.json`.
`npm run demo:publish` does the same and pushes the record to
[`Mhiah/omnisafe-records`](https://github.com/Mhiah/omnisafe-records); that
needs push rights to the repo, so for a run of your own use `npm run demo`, or
set `OMNISAFE_RECORDS_REMOTE` to a repo of yours.
It takes about 8 minutes, two of them the 60-second waits.

It uses the contracts already deployed on testnet (`deployments/testnet.json`).
If your build of the safe differs, or testnet has been reset, it deploys your
build first and updates that file.

### Run it in a browser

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

### Keeping the deployment alive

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

### Troubleshooting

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

The library, [`crates/omnisafe-sdk`](crates/omnisafe-sdk), has its own
[README](crates/omnisafe-sdk/README.md) with examples. What it changed, why it
is read-only, why there is no WebAssembly build and what it takes on trust are
in [`docs/RUST-SDK.md`](docs/RUST-SDK.md).

## Recheck the claims in one command

One command rechecks what this README says about the code and testnet, with
no keys, no account and nothing sent: it only builds, runs the tests and reads
testnet, GitHub's attestations and the records repo.

```bash
npm ci
npm run verify              # or: npm run verify -- --quick, to skip the test suites
```

It needs the [requirements](#requirements) above, and exits with an error if
any claim fails. If testnet drops a connection, it asks again (up to 4
times); a check that still can't run counts as a failure. Its output on
2026-12-18, which takes 2 to 3 minutes with everything already built:

```text
1. The code in this repo is the deployed code
   PASS  the contracts build
   PASS  the safe builds to the Wasm hash in deployments/testnet.json (7a420eb16eb7b58d…)
   PASS  the mover builds to the Wasm hash in deployments/testnet.json (eec90f2141f54be7…)

2. The tests pass
   PASS  cargo test: every contract, SDK and command-line test passes (109 passed)
   PASS  npm test: every client test passes (161 passed)

3. Testnet runs exactly that code, built and attested by GitHub
   PASS  the deployed mover has the mover hash (CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A)
   PASS  a safe it created runs the safe hash (CBIM75RRPRLRTK2A3QTWA2NY3GZNYXR33PMRQDBE63OMFJQZ6EETVQGC)
   PASS  GitHub's attestation for the mover names release v0.1.0, built by release.yml from Mhiah/OmniSafe (cec39f2)
   PASS  GitHub's attestation for the safe code names release v0.1.0, built by release.yml from Mhiah/OmniSafe (cec39f2)
   PASS  the mover and the safe code are live on testnet (not archived) (179 days left, 179 days left, 179 days left)

4. Every transaction linked in the README and the evidence happened, as described
   PASS  all 69 transactions exist on testnet (53 linked in the README, the rest in docs/evidence and deployments) (69 found on Horizon)
   PASS  each succeeded or was refused exactly as the evidence says (refused spends failed on-chain, everything else succeeded)

5. Every migration record in Mhiah/omnisafe-records still holds on-chain
   PASS  the records repo lists records (3 records)
   PASS  2026-12-18T19-11-22Z-CD3IYV6A.json: old account closed, nothing at the old address, move on-chain (no Soroban-only token read at the old address: 0)
   PASS  2026-12-17T17-11-48Z-CBIM75RR.json: old account closed, nothing at the old address, move on-chain (DSOR read at the old address: 0)
   PASS  2026-12-17T16-09-03Z-CDG23MUM.json: old account closed, nothing at the old address, move on-chain (DSOR read at the old address: 0)

6. A separate checker, written in Rust, agrees
   PASS  omnisafe status: testnet runs the published contracts (6 checks)
   PASS  omnisafe verify-record --all: every amount, fee and signature in every record matches the chain (3 records, 62 checks)

18 of 18 claims rechecked and true.
```

What it doesn't recheck, said plainly:
- the Scout scan (it needs Docker or Scout's own install) and coverage (it
  needs `cargo-llvm-cov`): GitHub runs both on every push; see their badges;
- the measured costs, which `cargo test cost` and each transaction's fee on
  stellar.expert show;
- statements about other projects (the comparison, OpenZeppelin, the formal
  tools), which link their sources and say when they were checked.

The steps below do the same checks by hand.

## Verify it yourself

Everything above can be checked without trusting this README.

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

4. **Every transaction happened.** Each hash in this README and in the
   files in `docs/evidence/` opens on
   [stellar.expert](https://stellar.expert/explorer/testnet).

5. **Run it again yourself** with `npm run demo`, and
   `node scripts/prove-issuer-approval.mjs` for tokens that need the issuer's
   approval, and `npm run browser-proof` for the browser. Each makes new
   accounts and a new safe, so you get your own transactions to check.

## Deployed on testnet

| Item | Value |
| --- | --- |
| Release | [v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0), built and attested by GitHub ([Verified build](#verified-build)) |
| Mover contract | [`CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A`](https://stellar.expert/explorer/testnet/contract/CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A) (deployed in [307116…](https://stellar.expert/explorer/testnet/tx/3071165ad6d4dc87a294d3c6bf1052cb292a35d3177a1d3726e71571141c498d)) |
| Safe Wasm hash | `7a420eb16eb7b58d939503c18720013f3d39f71ac77a017bcfb7f1262b3da095` (uploaded in [415ca4…](https://stellar.expert/explorer/testnet/tx/415ca4f3ed9777c38e6e8ec21c435a67e08b32e4f4fa116c30210a8423f2c6ab)) |
| Mover Wasm hash | `eec90f2141f54be7d00ccea4fe7cd5501620318f502efaa9ab371d310397a031` (uploaded in [4a8435…](https://stellar.expert/explorer/testnet/tx/4a843534f923c93af0fb7a8716e9ca3ce3d71760f008f98366673501a998dbe4)) |
| Lifetime | Mover code, mover record and safe code extended to 180 days on 2026-12-17 ([7c70f6…](https://stellar.expert/explorer/testnet/tx/7c70f683193ef15548d06c4b751d6ee2b104071b51d31f7c652f2d16a604e193)) |
| Safe made in the run above | [`CCUTFZGM6H5NEEJRFJIQX22BVGNQ27ZDLTX5KLQ4F4W5CCEBRSARWLKY`](https://stellar.expert/explorer/testnet/contract/CCUTFZGM6H5NEEJRFJIQX22BVGNQ27ZDLTX5KLQ4F4W5CCEBRSARWLKY) |
| Earlier deployment | Mover `CCE26D34O7K7CUL3OUXMCFZRL2NSKEQGLUCZKYI42CNENOWON46EOEOH` (safe `87e1331c…`, mover `a136ba26…`), built locally before v0.1.0. Still on testnet; the evidence files dated 2026-12-16 used it. Use v0.1.0. |
| XLM token (testnet) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |

## What's not done yet

Said plainly, so nothing here is mistaken for finished:

- **Other wallets.** Freighter is the only wallet extension tried, on one
  computer.
- **Restoring an expired deployment has only been tested offline.** If the
  shared code or the mover's record ever expires, the client sends the restore
  the network asks for before the call, and then continues
  ([Keeping the deployment alive](#keeping-the-deployment-alive)). Nothing on
  testnet can be made to expire within the hackathon, so this path is checked
  against a simulated network response only.
- **After a reload.** The web app can open a safe again after a reload or on
  another computer, from the safe's address or the old account's, and use it as
  before, including finishing a recovery that was waiting. An account that
  moved but was never closed can be connected again and closed, with the same
  check that nothing was left behind; this was tested with a stand-in wallet,
  not the real Freighter extension. The page's own test account can't be: its
  key was only ever in the page. Opened by its own address more than about a week after the
  move, a safe lists only XLM until its other tokens are added by contract ID;
  the old account's address finds them all.
- **A token whose contract nobody has created yet.** Every classic Stellar
  token can have a contract on Soroban, but someone has to create it once, and
  until then it can't move. The page names the token and creates the contract
  with a Friendbot-funded account, which only testnet has.
- **Smaller gaps:** offers and unclaimed balances are read up to 200 with no
  paging; the web app accepts an exchange's muxed (`M...`) address for the
  close, but that has only been tested offline, and it can't send from the safe
  to one; the fee doesn't adjust when the network is busy; two contract
  tests check that creation fails but not the exact reason.
- **An independent review.** All evidence so far is from the builder's own runs.

## Known limits

- **Only the safe's own authorization is post-quantum.** The Stellar
  transaction that carries it is still signed by its submitter with Ed25519,
  as every Stellar transaction is today.
- **The last 1–2 XLM can't go into the safe.** An open account must keep a
  minimum balance (1 XLM, plus 0.5 XLM for each trustline or other entry), and
  a closing account can only send it to another `G...` account. In the demo
  it was 2.09 XLM. OmniSafe shows this amount plainly and lets the owner choose
  where it goes.
- **The move itself is signed with the old Ed25519 key.** That's safe today,
  because no quantum computer can forge it yet. It's the last time that key is used.
- **Keys live in software.** Most wallets and hardware devices don't create
  ML-DSA keys yet.
- **Soroban-only tokens must be listed by the owner.** Nothing on Stellar can
  list every Soroban token an address holds, so OmniSafe moves and checks the
  ones the owner adds. A Soroban token nobody lists is not moved, and the
  completeness check can't know it exists.
- **A token that needs the issuer's approval waits for the issuer.** OmniSafe
  can't approve the safe itself; it tells the owner which issuer must approve
  which address, and moves nothing until then
  ([details](#tokens-that-need-the-issuers-approval)).
- **Some accounts must be tidied up first.** OmniSafe lists what stops a move and
  signs nothing until it is gone: open trade offers, liquidity pool shares,
  unclaimed balances, data entries, extra signers (so multisig accounts), and
  reserves the account sponsors for others.
- **Paying fees needs a `G...` account.** A contract account can't pay network
  fees, so every spend from the safe is sent by some `G...` account.
- **The main and backup keys can end up the same, if the owner signs for it.**
  The safe refuses it at creation and in each change it starts, but a recovery
  and a backup change to the same new key, both waiting at once, can both
  finish. The new key has to sign both. Use different words for each key.
- **The main key has full control of spending.** Whoever holds it can spend
  at once and rotate it at once, like any single-key wallet. The wait on
  backup changes keeps the backup key in the owner's hands, but it does not
  stop a thief with the main key from spending. Keep the main key as safe as
  the money.
- **Choose a real recovery delay.** The safe accepts any delay, including 0,
  which would give no time to cancel a recovery or a backup change. The demo
  uses 60 seconds so it can finish within one run; for real money, choose days.
- **If both keys are lost, the money is stuck.** Nobody can move it.
- **Not audited.** Testnet only. Don't use it with real funds.

## Project layout

| Path | What it is |
| --- | --- |
| `contracts/safe` | The ML-DSA-87 contract account |
| `contracts/mover` | Creates the safe and moves the funds in one call |
| `contracts/demo-token` | Demo only: a token that lives purely on Soroban, used by the demo and the mover tests |
| `crates/omnisafe-sdk` | Read-only Rust library: holdings, what a move allows, and records checked against the chain |
| `crates/omnisafe-cli` | `omnisafe`, the command line over it |
| `scripts/lib/omnisafe.mjs` | Client library: ML-DSA-87 keys, signed messages, listing, the authorization check, move, spend, key changes, close |
| `scripts/demo.mjs` | The one-command testnet demo |
| `scripts/lib/record.mjs` | Builds the migration record of a move |
| `scripts/publish-record.mjs` | Pushes migration records to [`Mhiah/omnisafe-records`](https://github.com/Mhiah/omnisafe-records) |
| `scripts/keep-alive.mjs` | Extends the shared deployment's lifetime on testnet (`npm run keep-alive`) |
| `scripts/deploy-release.mjs` | Deploys on testnet from a GitHub release, after checking its sums and attestation |
| `scripts/prove-facts.mjs` | The testnet checks the design rests on |
| `scripts/prove-issuer-approval.mjs` | The testnet proof for tokens that need the issuer's approval |
| `scripts/test/` | Offline JavaScript tests and the message vectors shared with the Rust tests |
| `scripts/browser/` | The browser proof page (`npm run browser-proof`) |
| `web/spike/` | The wallet spike: a real wallet signs the move through Stellar Wallets Kit 2.8.0 (`npm run spike`; results in `docs/evidence/wallet-spike.json`) |
| `web/index.html`, `web/src/` | The web app (React, Radix and Tailwind, built by esbuild): step flow, keys, wallet connection and every screen (`npm run dev:web`) |
| `web/test/` | Offline tests of the web app's flow, keys and wallet code |
| `web/design/` | Draws the three design directions shown to Mia; she chose A, Ledger |
| `plans/web-app/` | The web app plan: screens, design rules, build order and decisions |
| `.npmrc` | `ignore-scripts=true`: no package runs its own install script |
| `scripts/verify-claims.mjs` | Rechecks the README's claims with no keys (`npm run verify`) |
| `scripts/scout-check.mjs` | Fails CI on any Scout finding not yet reviewed |
| `scripts/coverage-check.mjs` | Fails CI if `docs/coverage.json` (the coverage badge) no longer matches the tests |
| `scripts/snapshot-account.mjs` | Makes the real testnet account and saves its snapshot (`npm run snapshot-account`) |
| `contracts/mover/test_fixtures/real-account/` | That account's ledger snapshot, replayed by `cargo test` |
| `tools/rpc-snapshot/` | Built for this repo: saves a ledger snapshot from RPC, because `stellar snapshot create` 30.0.1 leaves out accounts, trustlines and code |
| `docs/upstream/` | Bugs found in Stellar tools, with reproductions (not reported upstream) |
| `.github/workflows/` | Build, Tests, Scout and Coverage on every branch push; Release (build, attest, publish) on a `v` tag |
| `docs/coverage.json` | Contract coverage, read by the badge and checked by CI |
| `docs/coverage-sdk.json` | The same for the Rust SDK and command line |
| `docs/RUST-SDK.md` | The Rust SDK: before and after, decisions and limits |
| `docs/scout/reviewed.json` | Every Scout finding, with the decision and the reason |
| `deployments/testnet.json` | Deployed contract IDs, Wasm hashes and their transactions |
| `docs/evidence/` | Saved results of the testnet runs |
| `docs/MESSAGES.md` | Exact bytes each key signs |
| `docs/HANDOVER.md` | Project notes: what was built and decided, and when (this README is current) |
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
- [Vercel](https://vercel.com) (static hosting and the security headers: [`vercel.json`](vercel.json))
- The web app's own packages, each with the reason it is there: [`web/bundle-packages.json`](web/bundle-packages.json)

## Author and license

Built by Mia ([Mhiah](https://github.com/Mhiah)), a solo developer based in
Lagos, Nigeria.

Released under the [MIT License](LICENSE).
