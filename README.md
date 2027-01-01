# OmniSafe

[![Build](https://github.com/Mhiah/OmniSafe/actions/workflows/build.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/build.yml)
[![Tests](https://github.com/Mhiah/OmniSafe/actions/workflows/tests.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/tests.yml)
[![Scout](https://github.com/Mhiah/OmniSafe/actions/workflows/scout.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/scout.yml)
[![Coverage](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FMhiah%2FOmniSafe%2Fmain%2Fdocs%2Fcoverage.json&query=%24.lines&suffix=%25&label=contract%20coverage)](https://github.com/Mhiah/OmniSafe/actions/workflows/coverage.yml)
[![SDK coverage](https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2FMhiah%2FOmniSafe%2Fmain%2Fdocs%2Fcoverage-sdk.json&query=%24.lines&suffix=%25&label=Rust%20SDK%20coverage)](https://github.com/Mhiah/OmniSafe/actions/workflows/coverage.yml)

**OmniSafe moves the XLM and tokens in your Stellar account into a safe that
opens only with a quantum-safe key. You sign once. Then it checks that nothing
was left behind.**

**Try it: [omnisafe.myacxt.site](https://omnisafe.myacxt.site)** (testnet, no
wallet needed). Press **Open the app**, then **Try it with a test account**. It
comes with XLM and three test tokens.

**Also run on mainnet, for the judges:** on 21 December 2026, one signature
moved 3.31 real XLM and a test token into a safe.
[See the transactions](#also-run-once-on-mainnet).

[![OmniSafe's start screen: connect a wallet or try it with a test account. What happens: see what your account holds, make and save two keys, sign once, then close the old account.](docs/images/start-screen.png)](https://omnisafe.myacxt.site)

The **safe** is a contract account on Stellar. Only an ML-DSA-87 signature can
spend from it. ML-DSA is a US standard for signatures believed to be safe from
quantum computers. Stellar contracts can check them since Protocol 30 (CAP-87).

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail).
The app runs on testnet only. **Not audited.** MIT licensed.

## For judges, start here

None of these needs a Stellar account, a wallet or a key. [Judging](JUDGING.md)
takes the official criteria one by one, weak spots included.

| What you'll see | Time | Where |
| --- | --- | --- |
| The whole journey in your browser | a few minutes | [omnisafe.myacxt.site](https://omnisafe.myacxt.site), then **Open the app** and **Try it with a test account** |
| Three real moves side by side and what proves each claim | 3 min | [The proof page](https://omnisafe.myacxt.site/proof/) |
| One signature, four assets and a wrong key refused on-chain | 2 min | [The result on testnet](#the-result-on-testnet), with every transaction linked |
| The same contracts on mainnet with real XLM | 1 min | [Also run once on mainnet](#also-run-once-on-mainnet) |
| The same journey made by hand with a real Freighter wallet | 1 min | [Results](docs/RESULTS.md#the-web-app-with-a-real-wallet) |
| The code on testnet is this repo's code, built and signed by GitHub | 2 min | [Verified build](docs/VERIFY.md#verified-build) and [release v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0) |
| This README's claims about the code, testnet and the mainnet run, rechecked on your machine | 2 to 3 min, plus a first build | `npm run verify` ([what it checks](docs/VERIFY.md#recheck-the-claims-in-one-command)) |
| Every amount, fee and signature in the published records, rechecked by separate Rust code | seconds, plus a first build | `cargo run -p omnisafe-cli -- verify-record --all` (needs only Rust) |

## The result on testnet

One run of `npm run demo` on 2026-12-17. The old account held XLM, two classic
tokens (TUSD, TEUR) and DSOR, a Soroban-only token that account listings don't
show.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | The old account signed **once**. All 250 TUSD, 90 TEUR, 1,234.5678901 DSOR and 9,997.12 XLM moved into a new safe. Fee 0.76 XLM. | [82caf0…](https://stellar.expert/explorer/testnet/tx/82caf0ec8cb4bbc19c0794ba0d85ca457c5c704f3f9933c3005a53805be6dcd1) |
| Spend with the main key | The safe sent 10 XLM, approved by an ML-DSA-87 signature. | [a7c089…](https://stellar.expert/explorer/testnet/tx/a7c089dca230ef4d838e7f65e1f0574e5a08b9e4a5f319e1ff0ed0618b9f87bd) |
| Spend with any other key | Refused on-chain (`WrongKey`). Nothing moved. | [4755dc…](https://stellar.expert/explorer/testnet/tx/4755dc8b8fef88b789849a34185fe2c749a009ca56708dcd95dabc8df2c40f9b) |
| Close the old account | A second signature deleted the account. Its last 2.12 XLM went to a `G...` address. | [6ea775…](https://stellar.expert/explorer/testnet/tx/6ea775a4c197b7b8b7732cc3f8de32de048bd5bdbf2760b6cb280486bf7e6a86) |

**Nothing left behind:** the old account no longer exists. DSOR, read from its
own contract, is zero at the old address. Every XLM is accounted for:
9,997.1204438 moved + 0.7563251 move fee + 2.1231811 sent at close +
0.0000300 close fee = 9,999.9999800, exactly what the account held.

The app does the same check on its last screen. This one is from another
testnet move, on 2026-12-22. Its two links open the transactions: **Move** put
everything in the safe and **Close** deleted the old account.

![OmniSafe's last screen after a move on testnet: XLM, TEUR, TUSD and DSOR each marked as moved, with the amount before and the amount in the safe. The old account is closed.](docs/images/nothing-left-behind.png)

The same run also replaced the main key, changed the backup key and recovered
a lost main key. Each move produces a **migration record** that anyone can
check against the chain. Ours are in
[omnisafe-records](https://github.com/Mhiah/omnisafe-records). Every
transaction is in [Results](docs/RESULTS.md).

## Also run once on mainnet

On 2026-12-21 the same v0.1.0 release files were deployed to Stellar mainnet
for the judges. A script then moved one throwaway account holding 5 XLM and 100
PROOF, a worthless test token. All 12 checks passed.

| Step | What happened | Transaction |
| --- | --- | --- |
| Deploy | The safe's code, the mover's code and the mover contract. Fees 18.19 XLM. | [ca4e61…](https://stellar.expert/explorer/public/tx/ca4e6126c6f7431f3d1190034fc58a99712fda78f4c544f140537a48aab46aa5) [83f47a…](https://stellar.expert/explorer/public/tx/83f47a5681cbe062b4b7a51b549766ea4b72a3b1c670469a4a1e7debcd962b2c) [788a00…](https://stellar.expert/explorer/public/tx/788a005d84b8bf425b85fffadef2ddce4e7bb35bb6ad7de66961577f3b312f45) |
| Move | The old account signed **once**. All 100 PROOF and 3.31 XLM moved into a new safe. Fee 0.16 XLM. | [17637d…](https://stellar.expert/explorer/public/tx/17637d3d687ecc4f2df7ca0df361507adae7a41a816f2b96b8b27df9a7524216) |
| Spend with the main key | The safe sent 1 XLM, approved by an ML-DSA-87 signature. Fee 0.003 XLM. | [f3c03a…](https://stellar.expert/explorer/public/tx/f3c03a055f8c91d3eaf9a8124f601cf896917938e03adbbf987a9d4d8e45d1ab) |
| Spend with the backup key | Refused on-chain (`WrongKey`). Nothing moved. | [8eeca8…](https://stellar.expert/explorer/public/tx/8eeca85735373584878904f4df77acdfffa44d932c5a06d4e879da03c9b48618) |
| Close the old account | A second signature deleted the account. Its last 1.54 XLM went back to the account that paid for the run. | [85770c…](https://stellar.expert/explorer/public/tx/85770ca83747269adf581e905444d5ef7cf104305d21983061905849ea7205cc) |

**Nothing left behind:** the old account no longer exists and all 5.0000800 XLM
it held is accounted for. The run cost 0.24 XLM on top of the deployment.

Mainnet mover:
[`CA4ILQGUWS54JN5UQHL7N3Z3FI3NNTXEWOHAASFBG4XSAHJ23QXSTREL`](https://stellar.expert/explorer/public/contract/CA4ILQGUWS54JN5UQHL7N3Z3FI3NNTXEWOHAASFBG4XSAHJ23QXSTREL).
Every hash, fee and check: [mainnet.json](deployments/mainnet.json) and
[mainnet-proof.json](deployments/mainnet-proof.json). `npm run verify` checks
both files against mainnet.

This shows the contracts work on the real network. They are still **not
audited**, so don't send anything to them. The run's keys are gone;
`node scripts/mainnet-proof.mjs rehearse` runs the same steps on testnet.

## What the one signature allows

One signature that moves everything is safe only if it can't do anything else.
So before asking the wallet to sign, OmniSafe simulates the move and reads
every call the signature would cover. For
[the testnet move](#the-result-on-testnet) above, that was exactly this:

```text
mover.migrate(old account, both new keys and their proofs, recovery delay, tokens, XLM amount)
├─ TUSD.transfer(old account → safe,       250)
├─ TEUR.transfer(old account → safe,        90)
├─ DSOR.transfer(old account → safe, 1,234.5678901)
└─ XLM.transfer (old account → safe, 9,997.1204438)
```

**Anything else and it refuses to ask for the signature:** another
destination, a wrong amount, a missing token, a token nobody listed, an
approval or a call hidden inside a transfer. The web app also refuses if the
fee could go above the most the owner was shown.

The mover contract makes the last check. If even one listed token would stay in
the old account, the whole transaction fails and nothing moves.

You can check this without trusting our client. `omnisafe check-tx`, a separate
Rust program, reads an unsigned move and says whether it would do anything
else. Its tests change the real testnet move in each of these ways and it
refuses every one ([Testing](docs/TESTING.md#the-rust-sdk-and-command-line)).

## The problem

Your Stellar address is your public key, so anyone can see it. A large enough
quantum computer could use it to work out your private key, then take everything
in your account. No computer can do that today.

Stellar [aims to let existing accounts add a quantum-safe key](https://stellar.org/blog/foundation-news/stellars-quantum-preparedness-update)
in early 2027. Until then, the only way to protect money you already hold is to
move it into a contract account that accepts only a quantum-safe key.

By hand, that means making the key, deploying the contract, moving every token
one by one and closing the old account. Miss one token and it stays behind on
the old key.

OmniSafe moves everything with one signature and closes the old account with a
second. Then it checks that nothing was left behind.

## Who it's for

- **People with savings in an existing Stellar account** who want them behind a
  quantum-safe key without learning how contract accounts work.
- **Small projects and businesses with a one-key account** that must prove all
  the funds moved. OmniSafe gives them a record anyone can check.
- **Wallet and tool builders**, who can reuse the client library
  (`scripts/lib/omnisafe.mjs`) and the
  [published message formats](docs/MESSAGES.md).

**Why not wait for Q1 2027?** For many people waiting is the right answer. No
quantum computer can break these keys today. Stellar says an account
[doesn't need to migrate](https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan)
to become quantum-safe, though the
[timing can change](https://developers.stellar.org/docs/build/quantum-readiness).
Use OmniSafe if you want a quantum-safe key now, a backup key in case you lose
the main one or your old account closed for good.

**Your address changes.** The safe's address starts with C, not G. You have to
give the new one to everyone who pays you.
[Some services don't support C addresses yet](https://developers.stellar.org/docs/build/quantum-readiness).

## How it works

1. **List everything** the old account holds. Nobody can list Soroban-only
   tokens, so the owner adds those by contract ID.
2. **Make two ML-DSA-87 keys**, a main key and a backup key, as 24 words each.
   They stay in memory and on the owner's paper.
3. **Check before signing.** OmniSafe makes sure the safe can receive every
   token and that
   [your signature allows this move and nothing else](#what-the-one-signature-allows).
4. **Move everything in one signed transaction.** The mover contract creates
   the owner's safe, then moves the full balance of every token and all the XLM
   an open account can give up.
5. **Close the old account** with a second signature. Its last XLM goes to a
   `G...` address the owner picks, because Stellar can't close an account into
   a contract.
6. **Check that nothing was left behind** by reading testnet again.

If the page is closed halfway, connecting the same account again picks up where
it stopped ([After a reload](docs/WEB-APP.md#after-a-reload)).

What each key can do afterwards, enforced by the contract:

| Action | Who can do it | Takes effect | Who can stop it |
| --- | --- | --- | --- |
| Spend | the main key | at once | nobody |
| Replace the main key | the main key | at once | nobody |
| Change the backup key | the main key | after the recovery delay | the current backup key |
| Recover a lost main key | the backup key | after the recovery delay | the main key |

Every new key has to sign too, so a mistyped key can't lock the money away.
[Design](docs/DESIGN.md) explains the contracts and what happens if a key is
stolen.

## What's new compared with existing work

ML-DSA contract accounts already exist on Stellar, including
[Stellar's own example](https://github.com/stellar/soroban-examples/tree/main/ml_dsa_account).
Other projects move funds into one. We found no other tool that does all four
of these:

1. Moves the **full balance** of every classic token and each listed
   Soroban-only token.
2. Uses **one signature**, checked to allow nothing else.
3. **Closes** the old account.
4. **Checks on-chain that nothing was left** and writes a record anyone can
   recheck.

| Closest projects | Moves an existing account? |
| --- | --- |
| [Lattice Will](https://github.com/Afar88/lattice-will) (ML-DSA-65 vault with heirs) | Yes, in one transaction. Its app passes XLM and USDC. Its README describes no step that closes the old account. |
| [STEQ Wallet](https://github.com/muammeryldrm42/STEQ-WALLET) (ML-DSA-87 wallet, on mainnet) | Yes, from the old wallet's recovery words, one transaction per asset. The old account stays open with up to 4 XLM; changing the vault's key later can close it. |
| [Lifeboat](https://github.com/codemagician1949/lifeboat) (account with guardians) | Yes, XLM and USDC, one transfer each. The old account keeps its minimum reserve. |

This is what their own repositories say, read on 2026-12-19. We didn't run
them. [More projects and how we searched](docs/DESIGN.md#other-projects-we-found).

**Why not OpenZeppelin's audited smart account?** It has no ML-DSA verifier and
an ML-DSA-87 key doesn't fit its signer. It can also accept a `G...` address,
which is a quantum-vulnerable key. Our safe never can. The price is that theirs
is audited and ours is not
([full reasons](docs/DESIGN.md#why-our-own-safe-not-openzeppelins-smart-account)).

## Proof

| What | Result | Detail |
| --- | --- | --- |
| Nothing is left behind | Holds for 96 generated accounts each run, with up to 12 classic and 4 Soroban-only tokens | [Invariant test](docs/TESTING.md#the-invariant-nothing-is-left-behind) |
| Forged signatures | 600 refused. Two independent ML-DSA libraries agree. | [Fuzz test](docs/TESTING.md#forged-signatures) |
| A copy of a real testnet account | All 7 of its tokens moved in full | [Replay test](docs/TESTING.md#replayed-on-a-real-testnet-account) |
| Using the safe with another app | The safe swapped 10 XLM for 3.71 USDC on Soroswap with one signature. A script did it on testnet: the web app has no swap. | [The swap](docs/RESULTS.md#a-swap-from-the-safe) |
| Rust tests | 118: contracts 48, SDK and command line 70. 93.5% of contract lines run. | [Testing](docs/TESTING.md) |
| JavaScript tests | 196 offline: client 73, web app 123 | [Testing](docs/TESTING.md#the-javascript-client-and-the-web-app) |
| The live site | 5 browser tests on testnet, among them a move interrupted by a reload and one at a very high fee | [Web app](docs/WEB-APP.md#browser-tests-on-testnet) |
| Security scan (Scout) | Every finding read and decided. A new one fails CI. It is a scanner, not an audit. | [Scout](docs/TESTING.md#security-scan-scout) |
| Formal proof | Not done: no Soroban tool we found can model the ML-DSA check | [Why](docs/TESTING.md#formal-verification-not-done-and-why) |
| Verified build | GitHub built and attested the deployed Wasm. A build from this repo gives the same bytes. | [Verified build](docs/VERIFY.md#verified-build) |
| Repeated moves | 24 of 25 worked on testnet, holding up to 12 tokens, in about 20 to 25 seconds each. Nothing was left behind. The other stopped before signing because testnet's server was busy. | [Benchmarks](docs/BENCHMARKS.md) |
| Cost | Full move 0.76 XLM on 17 December and 2.6% of the CPU limit. On 22 December testnet's storage price jumped and the same move cost 161 test XLM. On 1 January it cost 0.34. | [Why](docs/BENCHMARKS.md#why-the-fees-are-so-high) |

## How to run

**In your browser:** open [omnisafe.myacxt.site](https://omnisafe.myacxt.site),
press **Open the app**, then **Try it with a test account**. Nothing to install.

**On your computer:** after the setup below, `npm run demo` runs the whole move
on testnet. It takes about 8 minutes.

You need Linux (or WSL), [Rust](https://rustup.rs),
[Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1 and Node.js
22.12 or later. There are no secrets or environment variables to set
([Requirements](docs/VERIFY.md#requirements)).

```bash
git clone https://github.com/Mhiah/OmniSafe
cd OmniSafe
stellar contract build
npm install
npm run demo             # the whole move on testnet with throwaway accounts
```

The tests, the checks and the web app:

```bash
cargo test               # 118 tests, about 4 minutes with the first build
npm test                 # 196 offline tests
npm run verify           # rechecks this README's claims; needs no keys, sends nothing
npm run dev:web          # the web app at http://127.0.0.1:8790
```

| Page | What's in it |
| --- | --- |
| [Judging](JUDGING.md) | Each official criterion, its proof and its weak spots |
| [Evidence](docs/EVIDENCE.md) | Each main claim with its test, transaction or file and the command that checks it |
| [Results](docs/RESULTS.md) | Every testnet run, the real-wallet run, migration records, tokens that need the issuer's approval |
| [Design](docs/DESIGN.md) | How the move and the contracts work, the security model, costs, project layout, what it's built with |
| [Testing](docs/TESTING.md) | What each test proves, what no test reaches, Scout, formal verification |
| [Benchmarks](docs/BENCHMARKS.md) | 25 measured moves on testnet: times, fees, the one that failed and why fees jumped |
| [Security review](docs/SECURITY-REVIEW.md) | A self-review, not an audit: what was found, fixed and left open |
| [External validation](docs/EXTERNAL-VALIDATION.md) | No outside review yet. What a reviewer needs to do one |
| [Verify](docs/VERIFY.md) | Running it, rechecking every claim, the verified build, the Rust command line |
| [Web app](docs/WEB-APP.md) | Its screens, browser tests, the page's security, the live site |
| [Messages](docs/MESSAGES.md), [Rust SDK](docs/RUST-SDK.md), [Contributing](AGENTS.md) | The exact bytes each key signs; the read-only Rust library; building and changing this repo |

## Limits

**Don't use it with real money.** It is not audited. The app runs on testnet
only and the mainnet contracts were for
[one small proof run](#also-run-once-on-mainnet).

What Stellar or the design doesn't allow:

- **The last XLM can't go into the safe.** An open account must keep 1 XLM plus
  0.5 XLM for each trustline or other entry. A closing account can send that
  only to another `G...` account. In the demo, with two trustlines, it was 2.12
  XLM.
- **The network fee is still paid the old way.** The safe spends only with a
  quantum-safe key. But another `G...` account pays each fee and signs with
  today's kind of key. Your old key also signs the move itself, for the last
  time.
- **A Soroban-only token nobody lists is not moved.** The check can't know it
  exists.
- **A Soroban-only token that keeps a cut of each transfer arrives short.**
  The mover contract checks that all of it left the old account, not how much
  reached the safe.
- **Some tokens wait for their issuer.** If an issuer must approve holders,
  OmniSafe says who must approve which address and moves nothing until then.
- **Some accounts must be tidied up first:** open offers, pool shares,
  unclaimed balances, data entries, extra signers (so multisig accounts) and
  reserves sponsored for others. OmniSafe lists what is in the way.
- **The main key can spend at once**, like any single-key wallet. A thief who
  has it can spend but can't quietly swap the backup key.
- **If both keys are lost, the money is stuck.** The two keys can also end up
  the same if the owner signs a recovery and a backup change to one new key.
- **The safe accepts any recovery delay, even 0**, which leaves no time to
  cancel. The demo uses 60 seconds. For real money, choose days.
- **Keys live in software.** Most wallets and hardware devices don't make
  ML-DSA keys yet.

What isn't done or proven yet:

- **Wallets:** Freighter is the only extension tried, on one computer. The
  page's own test account can't be closed after a reload.
- **A classic token whose contract nobody has created yet** can't move until
  someone creates it. The page does that with a Friendbot-funded account, which
  only testnet has.
- **Restoring an expired deployment** is tested only offline. The shared code
  is paid for until about 2027-06-15
  ([keeping it alive](docs/VERIFY.md#keeping-the-deployment-alive)).
- **Smaller gaps:** offers and unclaimed balances are read up to 200. Closing
  into an exchange's `M...` address is tested only offline and the safe can't
  send to one. The fee doesn't adjust when the network is busy. A few refusals
  have no test of their own ([which ones](docs/TESTING.md#contract-coverage)).
- **An independent review.** All evidence so far is from the builder's own runs
  ([review it yourself](docs/EXTERNAL-VALIDATION.md)).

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

Built by Mia ([Mhiah](https://github.com/Mhiah)), a solo developer in Lagos,
Nigeria. It uses [these libraries and tools](docs/DESIGN.md#built-with).

Released under the [MIT License](LICENSE).
