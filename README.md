# OmniSafe

[![Build](https://github.com/Mhiah/OmniSafe/actions/workflows/build.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/build.yml)
[![Tests](https://github.com/Mhiah/OmniSafe/actions/workflows/tests.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/tests.yml)
[![Scout](https://github.com/Mhiah/OmniSafe/actions/workflows/scout.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/scout.yml)
[![Coverage](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FMhiah%2FOmniSafe%2Fmain%2Fdocs%2Fcoverage.json&query=%24.lines&suffix=%25&label=contract%20coverage)](https://github.com/Mhiah/OmniSafe/actions/workflows/coverage.yml)
[![SDK coverage](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FMhiah%2FOmniSafe%2Fmain%2Fdocs%2Fcoverage-sdk.json&query=%24.lines&suffix=%25&label=Rust%20SDK%20coverage)](https://github.com/Mhiah/OmniSafe/actions/workflows/coverage.yml)

**Move everything in an existing Stellar account into a post-quantum account,
in one signature. Then prove nothing was left behind.**

**Try it: [omnisafe.myacxt.site](https://omnisafe.myacxt.site)** (testnet, no
wallet needed: press **Open the app**, and it offers a test account holding XLM
and three test tokens).

[![OmniSafe's last screen after a move on testnet: XLM, TEUR, TUSD and DSOR each marked as moved, with the amount before and the amount in the safe, and the old account closed](docs/images/nothing-left-behind.png)](https://omnisafe.myacxt.site)

A normal Stellar address (`G...`) is its own public key, which a large enough
quantum computer could turn into the private key. OmniSafe moves what the
account holds into a **safe**: a contract account that only an ML-DSA-87
signature can spend from (CAP-87, new in Protocol 30). Then it closes the old
account and reads testnet again to check that nothing stayed there.

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail).
Testnet only. **Not audited.** MIT licensed.

## What the one signature allows

Moving everything with one signature is only safe if that signature can't do
anything else. So before the wallet is asked to sign, OmniSafe simulates the
move and reads every call the signature would cover. For the move in
[the result](#the-result-on-testnet) below, that was exactly this:

```text
mover.migrate(old account, both new keys and their proofs, recovery delay, tokens, XLM amount)
├─ TUSD.transfer(old account → safe,       250)
├─ TEUR.transfer(old account → safe,        90)
├─ DSOR.transfer(old account → safe, 1,234.5678901)
└─ XLM.transfer (old account → safe, 9,997.1204438)
```

**Anything else, and it refuses to ask for the signature:** another
destination, a wrong amount, a missing token, a token nobody listed, an
approval, or a call hidden inside a transfer. The web app also refuses if the fee could
go above the most the owner was shown.

The mover contract then fails the whole transaction if any listed token still
has a balance in the old account, so a move is complete or doesn't happen.

You can check this without trusting our client. `omnisafe check-tx` is a
separate Rust program that reads an unsigned move and says whether it would do
anything else. Its tests change the real testnet move in each of these ways,
and it refuses every one ([Testing](docs/TESTING.md#the-rust-sdk-and-command-line)).

## For judges, start here

None of these needs a Stellar account, a wallet or a key.

| What you'll see | Time | Where |
| --- | --- | --- |
| The whole journey, in your browser | a few minutes | [omnisafe.myacxt.site](https://omnisafe.myacxt.site), then **Open the app** and **Try it with a test account** |
| One signature, four assets, and a wrong key refused on-chain | 2 min | [The result](#the-result-on-testnet), with every transaction linked |
| The same contracts, run once on mainnet with real XLM | 1 min | [Also run once on mainnet](#also-run-once-on-mainnet) |
| The same journey made by hand with a real Freighter wallet | 1 min | [Results](docs/RESULTS.md#the-web-app-with-a-real-wallet) |
| The code on testnet is this repo's code, built and signed by GitHub | 2 min | [Verified build](docs/VERIFY.md#verified-build) and [release v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0) |
| What this README says about the code and testnet, rechecked on your machine | 2 to 3 min, plus a first build | `npm run verify` ([what it checks](docs/VERIFY.md#recheck-the-claims-in-one-command)) |
| Every amount, fee and signature in the published records, rechecked by separate Rust code | seconds, plus a first build | `cargo run -p omnisafe-cli -- verify-record --all` (needs only Rust) |

## The result, on testnet

One run of `npm run demo` on 2026-12-17. The old account held XLM, two classic
tokens (TUSD, TEUR) and DSOR, a token that lives only on Soroban, so account
listings don't show it.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | The old account signed **once**. All 250 TUSD, 90 TEUR and 1,234.5678901 DSOR and 9,997.12 XLM moved into a new safe. Fee 0.76 XLM. | [82caf0…](https://stellar.expert/explorer/testnet/tx/82caf0ec8cb4bbc19c0794ba0d85ca457c5c704f3f9933c3005a53805be6dcd1) |
| Spend with the main key | The safe sent 10 XLM, approved by an ML-DSA-87 signature. | [a7c089…](https://stellar.expert/explorer/testnet/tx/a7c089dca230ef4d838e7f65e1f0574e5a08b9e4a5f319e1ff0ed0618b9f87bd) |
| Spend with any other key | Refused on-chain (`WrongKey`). Nothing moved. | [4755dc…](https://stellar.expert/explorer/testnet/tx/4755dc8b8fef88b789849a34185fe2c749a009ca56708dcd95dabc8df2c40f9b) |
| Close the old account | A second signature deleted the account. Its last 2.12 XLM went to a `G...` address. | [6ea775…](https://stellar.expert/explorer/testnet/tx/6ea775a4c197b7b8b7732cc3f8de32de048bd5bdbf2760b6cb280486bf7e6a86) |

**Nothing left behind:** the old account no longer exists, DSOR read from its
own contract at the old address is zero, and every XLM is accounted for:
9,997.1204438 moved + 0.7563251 move fee + 2.1231811 sent at close +
0.0000300 close fee = 9,999.9999800, exactly what the account held.

The same run also replaced the main key, changed the backup key and recovered
a lost main key. Each move produces a **migration record** that anyone can
check against the chain; the ones we published are in
[omnisafe-records](https://github.com/Mhiah/omnisafe-records).
All of it, with every transaction: [Results](docs/RESULTS.md).

## Also run once on mainnet

The app stays on testnet. On 2026-12-21 the same v0.1.0 release files were also
deployed to mainnet, and a script moved one throwaway account holding 5 XLM and
100 PROOF, a test token worth nothing. It is there to show that the contracts
work on the real network, and it is still **not audited**.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | The old account signed **once**. All 100 PROOF and 3.31 XLM moved into a new safe. Fee 0.16 XLM. | [17637d…](https://stellar.expert/explorer/public/tx/17637d3d687ecc4f2df7ca0df361507adae7a41a816f2b96b8b27df9a7524216) |
| Spend with the main key | The safe sent 1 XLM, approved by an ML-DSA-87 signature. Fee 0.003 XLM. | [f3c03a…](https://stellar.expert/explorer/public/tx/f3c03a055f8c91d3eaf9a8124f601cf896917938e03adbbf987a9d4d8e45d1ab) |
| Spend with the backup key | Refused on-chain (`WrongKey`). Nothing moved. | [8eeca8…](https://stellar.expert/explorer/public/tx/8eeca85735373584878904f4df77acdfffa44d932c5a06d4e879da03c9b48618) |
| Close the old account | A second signature deleted the account. Its last 1.54 XLM went to the account that paid for the run. | [85770c…](https://stellar.expert/explorer/public/tx/85770ca83747269adf581e905444d5ef7cf104305d21983061905849ea7205cc) |

Deploying cost 18.19 XLM and the run 0.24 XLM. Every hash, fee and check is in
[mainnet.json](deployments/mainnet.json) and
[mainnet-proof.json](deployments/mainnet-proof.json). The keys were throwaway
and are gone, so this can't be repeated from the published files;
`node scripts/mainnet-proof.mjs rehearse` runs the same steps on testnet.

## The problem

An account's public key is visible from the day it is made. That's safe today,
but it is what a quantum computer would need.

Stellar plans a fix for existing accounts: its
[latest update](https://stellar.org/blog/foundation-news/stellars-quantum-preparedness-update)
aims for Q1 2027, when a `G...` account could add a quantum-safe signer without
moving. Until that ships, the only way to put money you already have behind a
quantum-safe key is to move it into a contract account. By hand, that means
making an ML-DSA key, deploying a contract, moving every asset one by one while
keeping XLM back for fees, and closing the account. Miss a step and money stays
on the exposed key.

## Who it's for

- **People keeping savings in an existing Stellar account** who want them
  behind a quantum-safe key without learning how contract accounts work.
- **Anyone who has to show that a move was complete**, such as a small project
  or business whose account has one key.
- **Wallet and tool builders**, who can reuse the client library
  (`scripts/lib/omnisafe.mjs`) and the
  [published message formats](docs/MESSAGES.md).

**Why not just wait for Q1 2027?** For many people waiting is the right answer.
No quantum computer can break these keys today, and Stellar says an account
[doesn't need to migrate](https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan)
to become quantum-safe. But the
[timing can change](https://developers.stellar.org/docs/build/quantum-readiness),
and OmniSafe is for owners who want ML-DSA-87 on their money now, a contract
account with a backup key and a recovery they can cancel, or an old account
emptied and closed for good.

**The cost is real.** The safe has a new address (`C...`) that has to be
updated everywhere the old one is used, and
[some services don't support those yet](https://developers.stellar.org/docs/build/quantum-readiness).

## How it works

1. **List everything** the old account holds. Tokens that live only on Soroban
   can't be listed by anyone, so the owner adds those by contract ID.
2. **Make two ML-DSA-87 keys**, a main key and a backup key, as 24 words each.
   They stay in memory and on the owner's paper.
3. **Check** that every token can reach the safe, and
   [what the signature allows](#what-the-one-signature-allows).
4. **Move everything in one signed transaction.** The mover contract creates
   the owner's safe and moves the full balance of every token, plus all the XLM
   an open account can give up.
5. **Close the old account** with a second signature. Its last XLM goes to a
   `G...` address the owner picks, because Stellar can't close an account into
   a contract.
6. **Check that nothing was left behind**, by reading testnet again.

If the page is closed halfway, connecting the same account again picks up where
it stopped ([After a reload](docs/WEB-APP.md#after-a-reload)).

What each key can do afterwards, as the contract enforces it:

| Action | Who can do it | Takes effect | Who can stop it |
| --- | --- | --- | --- |
| Spend | the main key | at once | nobody |
| Replace the main key | the main key | at once | nobody |
| Change the backup key | the main key | after the recovery delay | the current backup key |
| Recover a lost main key | the backup key | after the recovery delay | the main key |

Every new key has to sign too, so a mistyped key can't lock the money away.
What happens if a key is stolen, and how the contracts work:
[Design](docs/DESIGN.md).

## What's new compared with existing work

ML-DSA contract accounts already exist on Stellar, including
[Stellar's own example](https://github.com/stellar/soroban-examples/tree/main/ml_dsa_account),
and other projects move funds into one. We found no other tool that does all of
this: moves the **full balance** of every classic token and each listed
Soroban-only token with **one signature** checked to allow nothing else, then
**closes** the old account, then **checks on-chain that nothing was left** and
writes a record anyone can recheck.

| Closest projects | Moves an existing account? |
| --- | --- |
| [Lattice Will](https://github.com/Afar88/lattice-will) (ML-DSA-65 vault with heirs) | Yes, in one transaction. Its app passes XLM and USDC. Its README describes no step that closes the old account. |
| [STEQ Wallet](https://github.com/muammeryldrm42/STEQ-WALLET) (ML-DSA-87 wallet, on mainnet) | Yes, from the old wallet's recovery words, one transaction per asset. The old account stays open with up to 4 XLM; changing the vault's key later can close it. |
| [Lifeboat](https://github.com/codemagician1949/lifeboat) (account with guardians) | Yes, XLM and USDC, one transfer each. The old account keeps its minimum reserve. |

This is what their own repositories say, read on 2026-12-19; we didn't run
them. [More projects and how we searched](docs/DESIGN.md#other-projects-we-found).

**Why not OpenZeppelin's audited smart account?** It has no ML-DSA verifier, an
ML-DSA-87 key doesn't fit its signer, and it can accept a `G...` address, which
is a quantum-vulnerable key. Our safe can never accept one. The price is that
theirs is audited and ours is not
([full reasons](docs/DESIGN.md#why-our-own-safe-not-openzeppelins-smart-account)).

## Proof

| What | Result | Detail |
| --- | --- | --- |
| Nothing is left behind | Holds for 96 generated accounts each run, with up to 12 classic and 4 Soroban-only tokens | [Invariant test](docs/TESTING.md#the-invariant-nothing-is-left-behind) |
| Forged signatures | 600 refused, and two independent ML-DSA libraries agree | [Fuzz test](docs/TESTING.md#forged-signatures) |
| A real account's ledger state | All 7 tokens move in full, with the deployed mover | [Replay test](docs/TESTING.md#replayed-on-a-real-testnet-account) |
| Rust tests | 109: contracts 42, SDK and command line 67. 92.7% of contract lines run. | [Testing](docs/TESTING.md) |
| JavaScript tests | 174 offline: client 56, web app 118 | [Testing](docs/TESTING.md#the-javascript-client-and-the-web-app) |
| The live site | 3 browser tests on testnet, one of them a move interrupted by a reload | [Web app](docs/WEB-APP.md#browser-tests-on-testnet) |
| Security scan (Scout) | Every finding read and decided. A new one fails CI. It is a scanner, not an audit. | [Scout](docs/TESTING.md#security-scan-scout) |
| Formal proof | Not done: no Soroban tool we found can model the ML-DSA check | [Why](docs/TESTING.md#formal-verification-not-done-and-why) |
| Verified build | GitHub built and attested the deployed Wasm; a build from this repo gives the same bytes | [Verified build](docs/VERIFY.md#verified-build) |
| Cost | Full move 0.76 XLM and 2.6% of the CPU limit; a spend 0.0027 XLM | [Measured cost](docs/DESIGN.md#measured-cost) |

## Run it yourself

You need Linux (or WSL), [Rust](https://rustup.rs),
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1 and Node.js
22.12 or later. There are no secrets or environment variables to set
([Requirements](docs/VERIFY.md#requirements)).

```bash
git clone https://github.com/Mhiah/OmniSafe
cd OmniSafe
stellar contract build   # first: the mover's tests deploy the built safe
cargo test               # 109 tests, about 4 minutes with the first build
npm install
npm test                 # 174 offline tests

npm run verify           # rechecks what this README says, with no keys and nothing sent
npm run demo             # the whole move on testnet with throwaway accounts, about 8 minutes
npm run dev:web          # the web app, at http://127.0.0.1:8790
```

| Page | What's in it |
| --- | --- |
| [Results](docs/RESULTS.md) | Every testnet run, the real-wallet run, migration records, tokens that need the issuer's approval |
| [Design](docs/DESIGN.md) | How the move and the contracts work, the security model, costs, project layout, what it's built with |
| [Testing](docs/TESTING.md) | What each test proves, what no test reaches, Scout, formal verification |
| [Verify](docs/VERIFY.md) | Running it, rechecking every claim, the verified build, the Rust command line |
| [Web app](docs/WEB-APP.md) | Its screens, browser tests, the page's security, the live site |
| [Messages](docs/MESSAGES.md), [Rust SDK](docs/RUST-SDK.md), [Contributing](AGENTS.md) | The exact bytes each key signs; the read-only Rust library; building and changing this repo |

## Limits

**Don't use it with real money.** It is not audited, and the app runs on testnet only. The same v0.1.0 release is also on mainnet, put there for [one small proof run](#also-run-once-on-mainnet) with throwaway accounts; don't send anything to it.

What Stellar or the design doesn't allow:

- **The last XLM can't go into the safe.** An open account must keep 1 XLM, plus
  0.5 XLM for each trustline or other entry, and a closing account can only send
  that to another `G...` account. In the demo, with two trustlines, it was 2.12
  XLM.
- **Only the safe's own approval is post-quantum.** The move is signed with the
  old Ed25519 key, for the last time, and the transaction that carries each
  later spend is still signed with Ed25519 by the `G...` account that pays its
  fee, as every Stellar transaction is today.
- **A Soroban-only token nobody lists is not moved**, and the check can't know
  it exists.
- **Some tokens wait for their issuer.** If an issuer must approve holders,
  OmniSafe says who must approve which address, and moves nothing until then.
- **Some accounts must be tidied up first:** open offers, pool shares,
  unclaimed balances, data entries, extra signers (so multisig accounts), and
  reserves sponsored for others. OmniSafe lists what is in the way.
- **The main key can spend at once**, like any single-key wallet. A thief who
  has it can't quietly swap the backup key, but can spend.
- **If both keys are lost, the money is stuck.** The two keys can also end up
  the same if the owner signs a recovery and a backup change to one new key.
- **The safe accepts any recovery delay, even 0**, which leaves no time to
  cancel. The demo uses 60 seconds; for real money, choose days.
- **Keys live in software.** Most wallets and hardware devices don't make
  ML-DSA keys yet.

What isn't done or proven yet:

- **Wallets:** Freighter is the only extension tried, on one computer. Closing
  an account after a reload was tested with a stand-in wallet, and the page's
  own test account can't be closed after one.
- **A classic token whose contract nobody has created yet** can't move until
  someone creates it. The page does that with a Friendbot-funded account, which
  only testnet has.
- **Restoring an expired deployment** is only tested offline. The shared code is
  paid for until about 2027-06-15
  ([keeping it alive](docs/VERIFY.md#keeping-the-deployment-alive)).
- **Smaller gaps:** offers and unclaimed balances are read up to 200; closing
  into an exchange's `M...` address is only tested offline, and the safe can't
  send to one; the fee doesn't adjust when the network is busy; a few refusals
  have no test of their own ([which ones](docs/TESTING.md#contract-coverage)).
- **An independent review.** All evidence so far is from the builder's own runs.

## Deployed on testnet

| Item | Value |
| --- | --- |
| Mover contract | [`CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A`](https://stellar.expert/explorer/testnet/contract/CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A) |
| Safe Wasm hash | `7a420eb16eb7b58d939503c18720013f3d39f71ac77a017bcfb7f1262b3da095` |
| Mover Wasm hash | `eec90f2141f54be7d00ccea4fe7cd5501620318f502efaa9ab371d310397a031` |

Both are from [release v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0).
Their transactions and the earlier deployment:
[Deployed on testnet](docs/VERIFY.md#deployed-on-testnet).

## Author and license

Built by Mia ([Mhiah](https://github.com/Mhiah)), a solo developer based in
Lagos, Nigeria. The libraries and tools it uses are
[listed here](docs/DESIGN.md#built-with).

Released under the [MIT License](LICENSE).
