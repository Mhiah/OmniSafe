# OmniSafe

[![Build](https://github.com/Mhiah/OmniSafe/actions/workflows/build.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/build.yml)
[![Tests](https://github.com/Mhiah/OmniSafe/actions/workflows/tests.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/tests.yml)
[![Scout](https://github.com/Mhiah/OmniSafe/actions/workflows/scout.yml/badge.svg)](https://github.com/Mhiah/OmniSafe/actions/workflows/scout.yml)

**Move everything in an existing Stellar account into a quantum-safe account, in one signature.**

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
on Protocol 30 ("Bell"). Testnet only. Not audited. MIT licensed.

> **Status:** both contracts are deployed on testnet. The full move, and every
> key change on the new account, runs end to end with one command
> (`npm run demo`), and every step is checked automatically. The same client
> library also runs in a web page, where it has made a real move on testnet
> ([Run it in a browser](#run-it-in-a-browser)). The web app is not built yet. This README only claims what runs today; see
> [What's not done yet](#whats-not-done-yet).

## Contents

- [The result, on testnet](#the-result-on-testnet)
- [The problem](#the-problem)
- [Who it's for](#who-its-for)
- [What OmniSafe does](#what-omnisafe-does)
- [How it works](#how-it-works)
- [Security model](#security-model)
- [Tokens that live only on Soroban](#tokens-that-live-only-on-soroban)
- [Tokens that need the issuer's approval](#tokens-that-need-the-issuers-approval)
- [The contracts](#the-contracts)
- [What's new compared with existing work](#whats-new-compared-with-existing-work)
- [Proven on testnet before building](#proven-on-testnet-before-building)
- [Measured cost](#measured-cost)
- [What the tests prove](#what-the-tests-prove)
- [Security scan (Scout)](#security-scan-scout)
- [How to run](#how-to-run)
- [Verify it yourself](#verify-it-yourself)
- [Deployed on testnet](#deployed-on-testnet)
- [What's not done yet](#whats-not-done-yet)
- [Known limits](#known-limits)
- [Project layout](#project-layout)
- [Built with](#built-with)
- [Author and license](#author-and-license)

## The result, on testnet

One run of `npm run demo` on 2026-12-16. Every row is a real testnet transaction.

The old account held XLM, two classic tokens (TUSD, TEUR) and **DSOR, a token
that lives only on Soroban**. Horizon's balance list for the account shows
TUSD and TEUR only; DSOR is found by reading its contract.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | The account holding 9,999.99998 XLM, 250 TUSD, 90 TEUR and 1,234.5678901 DSOR signed **once**. Before signing, OmniSafe checked that the signature authorizes only `migrate` and four full transfers into the safe. The mover created the safe and moved all of the TUSD, TEUR and DSOR and 9,997.35 XLM into it. Fee 0.55 XLM. | [80c1a3…](https://stellar.expert/explorer/testnet/tx/80c1a3b3e80573fd723b896b7119e8597612762843b2745feb8dc838d5b810be) |
| Spend with the main key | The safe sent 10 XLM, authorized by an ML-DSA-87 signature. Fee 0.0027 XLM. | [35c5f1…](https://stellar.expert/explorer/testnet/tx/35c5f1fd33c10094edbe615dbce8daf06e8dc3125bd684dcfc897ab194a9196c) |
| Spend with any other key | Refused on-chain by the safe's own `WrongKey` error (#1). Nothing moved. | [8ff8f3…](https://stellar.expert/explorer/testnet/tx/8ff8f31afd504f2ec3d102c0d5942c024b5aa805ec7b466f2d7d533c754dbd75) |
| Close the old account | Its 2 empty trustlines were removed and the account was deleted. Its last 2.09 XLM went to a `G...` address. | [d8c02f…](https://stellar.expert/explorer/testnet/tx/d8c02f326e149eecc401c3411c6e5bedfc8f771a3c5fa97d760e630968298fc3) |

**Nothing left behind:**

- The old account no longer exists, so it holds no XLM and no classic tokens.
- DSOR, read from its contract after the close, is 0.0000000 at the old address.
  Closing an account doesn't remove Soroban balances, so this is checked, not assumed.
- Every XLM is accounted for: 9,997.3523852 moved + 0.5546369 move fee +
  2.0929279 sent at close + 0.0000300 close fee = 9,999.9999800, exactly what
  the account held.

The DSOR token used in this run is
[`CDGCIZH6…TEICWY`](https://stellar.expert/explorer/testnet/contract/CDGCIZH6FS44JHQ5GDQSAICAXKEIGFT6HCPLBZDVJDG77DDBKHTEICWY)
(deployed in [1c6663…](https://stellar.expert/explorer/testnet/tx/1c66631e5de3bcc10639b708845ce4542416c3bc68cc7604abe1d5c95e30bbae),
minted to the old account in [fefe45…](https://stellar.expert/explorer/testnet/tx/fefe45571edb105b5685edb4e4a554e13a5f62ad1d389e5d74c972657b866f10)).

**Key changes on the same safe**, in the same run. The demo uses a 60-second
waiting period so it can finish in one run; a real owner would choose days.

| Step | What happened | Transaction |
| --- | --- | --- |
| Rotate the main key | Took effect at once. Approved by the old main key, signed by the new one. | [036b2a…](https://stellar.expert/explorer/testnet/tx/036b2a50eb95d6f1881e2a57f6b7fd70fa68b1e5b7f52480b5d28ecfc9ebf4ef) |
| Main key starts a backup change | Nothing changed yet: the backup key stays until the wait is over. | [65411c…](https://stellar.expert/explorer/testnet/tx/65411c0c5398b39ccfd2fca7dbc0cc708f3cc8aa30b3222cccdb8c5a026e3d87) |
| Backup key cancels it | The change it didn't start is gone; the backup key is unchanged. | [4c2935…](https://stellar.expert/explorer/testnet/tx/4c29358c882a1cb5ea77dd4ea67893fbbd50f9b20afe32667cce5130855b0d3b) |
| Backup key starts a recovery | Waits before it can take effect. | [cb7479…](https://stellar.expert/explorer/testnet/tx/cb7479ce575be81a563ae6f1925e0da547dc63a8b94226ea8e027e9d3a5a0cc1) |
| Main key cancels it | The main key is unchanged. | [26c911…](https://stellar.expert/explorer/testnet/tx/26c9112cd1a31476dcd067c392417d9fccb720e6b237d752b6c5e2834171409d) |
| A wanted backup change | Started by the main key, then finished by anyone after the wait. | [a826b4…](https://stellar.expert/explorer/testnet/tx/a826b4f11a96bce9147ed93b9d24d5df19d4b291a98f708d1e1230fe6c8aab15), [f7e296…](https://stellar.expert/explorer/testnet/tx/f7e296c75677e17cc847c20fb077e14bfe5d2563f05d47e0ecabf30fe66bdf52) |
| Recovery of a lost main key | Started by the new backup key and a new main key, finished after the wait. | [71c981…](https://stellar.expert/explorer/testnet/tx/71c98112ff26951175308f620a4a9ef900de776b619248a8818627617f7a46a3), [a6552e…](https://stellar.expert/explorer/testnet/tx/a6552e23ac552a1ba5a3274fc070b7c72a9d6257f3aadfe75a3c301aff67a119) |
| Spend with the recovered key | Accepted: 1 XLM sent. | [31b918…](https://stellar.expert/explorer/testnet/tx/31b918ac9f0831030bff4225fc1e90111ec08b448280a3586de4e17ed369c6b2) |
| Spend with the replaced main key | Refused on-chain with `WrongKey` (#1). | [09ef92…](https://stellar.expert/explorer/testnet/tx/09ef921f07e07f61b8a4049c77dd0c75e0e1bcb1bc7487ac369fc2bbc1e648b8) |

The demo runs its checks itself (22 in this run), exits with an error if any
fails, and saves every result and hash. This run's file is
[`docs/evidence/demo-2026-12-16T03-06.json`](docs/evidence/demo-2026-12-16T03-06.json).

## The problem

A normal Stellar account address (`G...`) *is* its Ed25519 public key, so the
key guarding the money is public from the day the account is made. That's safe
today. A large enough quantum computer could turn a public key into the private
key and sign for the account.

Stellar's [Quantum Preparedness Plan](https://stellar.org/blog/foundation-news/introducing-the-quantum-preparedness-plan)
lets every `G...` account add a quantum-safe signer in 2027, through a later
protocol change. Until then, the only way to put money that already exists
behind a quantum-safe key is to move it into a contract account that checks
ML-DSA signatures, which Protocol 30 (CAP-87) made possible. Doing that by hand
means making an ML-DSA key (no normal wallet makes one), deploying a contract
account, moving every asset one by one while keeping XLM back for fees, and
closing the old account. Miss a step and money stays behind on the exposed key.

## Who it's for

- **People keeping savings in an existing Stellar account.** XLM, stablecoins
  or other tokens held for years in an account whose public key has been
  visible since it was made. They want that money behind a quantum-safe key
  without learning how contract accounts work.
- **Teams holding a treasury or cold wallet on Stellar.** Projects, DAOs and
  businesses with an account that holds value and is rarely touched. They need
  the move to be complete and checkable, and need a recovery plan that a
  stolen key can't quietly defeat.
- **Wallet and tool builders.** The client library (`scripts/lib/omnisafe.mjs`)
  and the published message formats (`docs/MESSAGES.md`) let another wallet
  offer "move this account to a quantum-safe one" without designing it again.

**Why they would use it now rather than wait.** Protocol 30 makes ML-DSA
contract accounts possible today; the plan for quantum-safe signers on `G...`
accounts is a later protocol change. Moving funds by hand takes many separate
steps, each signed with the old key, and it is easy to leave something behind.
OmniSafe makes it one signature and proves on-chain that nothing was left.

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
send it again. It waits until the time limit has passed, then looks it up
once more. The answer is always definite: it succeeded, it failed on-chain, or
it expired without being included, which means nothing happened and it is
safe to send again. A transaction the network refuses outright says so in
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
  cancels it during the wait.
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
(`scripts/prove-issuer-approval.mjs`, results in
[`docs/evidence/issuer-approval.json`](docs/evidence/issuer-approval.json)),
with a token RUSD that needs approval:

| Case | What happened | Transaction |
| --- | --- | --- |
| The client checks before signing, with the safe not yet approved | It stops and says: "RUSD needs its issuer (G…) to approve your safe address C… before the move. Nothing is sent until then." | none needed |
| The move sent anyway | Refused in simulation by the token itself (error #11, `BalanceDeauthorizedError` in Stellar's token contract), so nothing was sent. The owner still had all of the RUSD and XLM. | none, nothing sent |
| The issuer approves the safe's address, **before the safe exists** | Works, because the address is known in advance. The client then finds nothing in the way. | [c62462…](https://stellar.expert/explorer/testnet/tx/c62462072af01ad443516c9de674a37ef62866eae0f5b2b5533184618bc3cbec) |
| The same move after approval | All 100 RUSD moved into the safe, 0 left. | [7bf60a…](https://stellar.expert/explorer/testnet/tx/7bf60ad1b458f12089ad48b49bb97566b49903d3adc29c3184a00ad965be8616) |
| The safe spends it | 1 RUSD sent to another approved holder. | [820f77…](https://stellar.expert/explorer/testnet/tx/820f7765b81eb36e826f90d6b9bba6ea0f18589f1fdad7c3bc0174012281f7be) |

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
  differ.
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
An ML-DSA account on its own is not the new part. What OmniSafe adds is the
**move**: taking an account that already exists and putting *everything* in it
behind ML-DSA-87, with one signature from the old key, and proving on-chain
that nothing was left behind, including tokens Horizon can't see.

The closest projects we found, and what their own repositories say they do
(checked on 2026-12-16):

| Project | What it does | Moves an existing account? |
| --- | --- | --- |
| [Stellar PQC Migration Toolkit](https://github.com/devprom6/stellar-pqc-toolkit) | Exposure scanner for `G...` accounts; plans for simulation and migration | No. Its own `PROJECT_STATUS.md` lists the migration orchestrator, the migration registry contract and the migration wizard as stubbed, and the code raises "not implemented". |
| [QuasarPQ](https://github.com/quasarpq-labs) | Quantum-exposure scanner and a hash-based (Merkle WOTS+) contract account | We found no step that moves an existing account's assets into it. It uses WOTS+, not ML-DSA. |
| [BellVault](https://github.com/Y1chenovo/bellvault-stellar), [Lattis](https://github.com/cecon123/lattis), [AegisPQ](https://github.com/mevlanayalcin/aegispq-stellar), [Veil-30](https://github.com/zlx2/veil-30), [OrbitGuard](https://github.com/dljsanz/orbitguard) | ML-DSA treasuries, vaults and agent accounts, several with CAP-84 deposit addresses | Their descriptions are about new vaults and accounts, not moving an existing one. |

How we searched: GitHub and a web search for Stellar ML-DSA, post-quantum and
migration projects on 2026-12-15, repeated on 2026-12-16. GitHub's search
returned very few results for these terms, so this list may be incomplete. It
shows what we found, not proof that nothing else exists. Crossmint has a
[guide on post-quantum wallet migration](https://www.crossmint.com/learn/post-quantum-wallet-migration)
(an article, dated 8 Dec 2026), not a tool.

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
| Full move: create the safe, check both ML-DSA-87 key proofs, move 2 classic tokens, 1 Soroban token and XLM | 0.55 XLM | 31,548 bytes |
| Spend from the safe with one ML-DSA-87 signature | 0.0027 XLM | 8,208 bytes |

The per-transaction size limit is 132.1 KB. Most of the move's size is the two
2,592-byte keys and two 4,627-byte proofs, which appear once in the call and
once in its authorization.

CPU, from the contract tests (`cargo test cost -- --nocapture`):

| Call | CPU instructions | Share of the 400M per-transaction limit |
| --- | --- | --- |
| One ML-DSA-87 authorization by the safe | 4,332,531 | 1.1% |
| Full move: create the safe, check both key proofs, move 3 tokens | 10,544,540 | 2.6% |

**A cost we found and fixed:** the first testnet move cost 44.6 XLM. Almost
all of it was storage rent: each new safe was extending the lifetime of the
shared safe code, and Stellar charges rent on code by its size in memory. Each
safe now extends only its own small record, and the shared code is extended
once at deployment. The move dropped to 0.41 XLM (with 2 tokens; 0.55 XLM
with 3 tokens in the latest run).

## What the tests prove

`cargo test` runs 42 tests (safe 22, mover 14, demo token 6), with real
ML-DSA-87 keys and signatures.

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
and the safe code, exactly as they were at ledger 6298485, and the test first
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

`npm test` runs 27 offline tests of the JavaScript client:
- ML-DSA-87 key and signature sizes, the `omnisafe/v1` context, a flipped bit failing, and the signed messages (setup, rotate, backup change and its cancel) matching the same vectors the Rust tests check.
- Balances parse exactly, including the largest possible classic balance, which floating point would round.
- Issuer approval: a token whose issuer hasn't approved the safe, and a frozen holding, each stop the move with a message naming what to do; clawback only warns; an ordinary token raises nothing.
- What the move's signature authorizes: the exact expected tree passes; a token that asks for more authorization inside its transfer, an unlisted contract, a transfer to anywhere but the safe, a wrong amount, a missing token, a different root call or another owner is each refused.
- Against a simulated network: a call that needs a restore sends the restore first, paid by the signer, then simulates again; a call that doesn't sends nothing extra; expired or missing entries show no lifetime left.
- Against a simulated network and clock: a transaction confirmed only after the wait is reported as it landed; one never included is called expired only after its time limit, and is never resent on its own; one refused at sending says nothing happened, without waiting; an already-accepted duplicate is waited for; a failure on-chain is reported at once.
- A wallet-style signer (one that never hands over its secret key, as a browser wallet doesn't) is asked to sign once, and what it returns is what gets sent.
- Read-only checks (balances, the "nothing left behind" check) fetch no account first, so an RPC answer that wrongly says an account doesn't exist can't break them. If the connection drops before any answer arrives, a read is asked again, up to 4 times; an answer from the network, even an error, is never retried. Nothing that moves money is retried this way.

`npm run demo` runs 24 checks on testnet: the 22 in [the result](#the-result-on-testnet),
plus a check that the shared deployment has at least 60 days of lifetime left
and a check that every token can reach the safe.
`node scripts/prove-issuer-approval.mjs` runs 5 more for
[tokens that need the issuer's approval](#tokens-that-need-the-issuers-approval).
`npm run browser-proof` runs 18 in a web page, testnet move included
([Run it in a browser](#run-it-in-a-browser)).

GitHub runs the builds and all the offline tests on every push (the Build and
Tests badges at the top). The Build workflow also checks the contracts it
builds are byte for byte the Wasm deployed on testnet.

## Security scan (Scout)

[Scout](https://github.com/CoinFabrik/scout-audit) by CoinFabrik scans Soroban
contracts for known kinds of bugs. It runs on every push
(`.github/workflows/scout.yml`, through
[`coinfabrik/scout-actions`](https://github.com/CoinFabrik/scout-actions)),
and the full report is in each run's summary.

The first scan, on 2026-12-17 with Scout 0.3.19, reported 39 findings. Every
one was read against the code, and each decision and its reason is in
[`docs/scout/reviewed.json`](docs/scout/reviewed.json):

| Decision | Findings | What it means |
| --- | --- | --- |
| Fixed | 3 | All in the demo token. Adding to a balance now fails with `Overflow` past the largest amount instead of stopping with a generic error. A real bug: `transfer_from` of 0 with no allowance failed, and now does nothing. Each has a test. |
| Fix at the next deployment | 10 | In the safe and the mover: the nonce counter and 9 reads of values the constructor always writes. None can fail in practice (the nonce would need 2^64 key changes, and the release build stops on overflow rather than wrap). They change when the contracts are redeployed, so the code and what is deployed never differ. |
| False positive | 18 | 13 "should emit an event": each function already does, through Soroban's `#[contractevent]`, which Scout doesn't see. 2 "storage without access control" that are a local list, not storage. 3 subtractions in the demo token that come right after a check making them safe. |
| Accepted or intended | 8 | The mover's token list (the owner chooses it and signs every transfer; the invariant test covers any list); demo token details that match Stellar's own token. |

CI fails on any finding not in that list (`scripts/scout-check.mjs`), so a new
one can't go by unread. Scout is a scanner, not an audit: OmniSafe is still
not audited.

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
`deployments/testnet.json` (safe `87e1331c…`, mover `a136ba26…`). See
[Verify it yourself](#verify-it-yourself).

**Environment variables: none.** No secrets, API keys or `.env` file are
needed. The demo makes throwaway testnet accounts and funds them from
Friendbot.

### Build and test

```bash
git clone https://github.com/Mhiah/OmniSafe
cd OmniSafe
stellar contract build   # first: the mover's tests deploy the built safe
cargo test               # 42 tests, about 2 minutes
npm install
npm test                 # 27 offline tests
```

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
and exits with an error if any check fails.
It takes a few minutes, mostly the two 60-second waits.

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

On 2026-12-16 all 18 checks passed in Chromium 156: move
[1db261…](https://stellar.expert/explorer/testnet/tx/1db261344fd8a7c98d18534e1a0c930db3ccb8c07eff2e29fed7eb1cd57e3cff),
spend [108172…](https://stellar.expert/explorer/testnet/tx/1081724fee1b167688e476e08f6bb5d5c4ce81d9a34a6fb8bd1c984fd40f4ff1),
wrong key refused [6ab864…](https://stellar.expert/explorer/testnet/tx/6ab8644851c0cc113a7f590a7acb1d785dc9338254bfce4a5f13091c79e4915b)
(results in `docs/evidence/browser-proof.json`). The page shows public key
fingerprints only.

### Keeping the deployment alive

Everything stored on Soroban has a lifetime that someone must pay to extend.
When it runs out the entry is archived: nothing is lost, but it can't be used
until it is restored. The mover's code and record and the safe code are
shared by every user, so OmniSafe keeps them alive:

- **Extended to 180 days**, the most testnet allows, on 2026-12-16
  ([177a0e…](https://stellar.expert/explorer/testnet/tx/177a0eb541d19364c2a28a63f1be547a46e6c338c6943f2e348aebce8c5b637c)),
  so they last until about 2027-06-14. Each safe extends its own record when it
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

## Verify it yourself

Everything above can be checked without trusting this README.

1. **The deployed code is this code.** Build, then compare the hashes with the
   deployment file:

   ```bash
   stellar contract build          # prints the Wasm hash of each contract
   cat deployments/testnet.json    # safeWasmHash, moverWasmHash
   ```

2. **The code running on testnet has those hashes.** Download it and hash it:

   ```bash
   stellar contract fetch --network testnet \
     --id CCE26D34O7K7CUL3OUXMCFZRL2NSKEQGLUCZKYI42CNENOWON46EOEOH -o mover.wasm
   stellar contract fetch --network testnet \
     --id CCTKTCBJS232DMF4VUBPQMTTFDMPYVUPEFWCORMTCHSY74U6RSVLPIWU -o safe.wasm
   sha256sum mover.wasm safe.wasm  # a136ba26…, 87e1331c…
   ```

3. **Every transaction happened.** Each hash in this README and in the
   files in `docs/evidence/` opens on
   [stellar.expert](https://stellar.expert/explorer/testnet).

4. **Run it again yourself** with `npm run demo`, and
   `node scripts/prove-issuer-approval.mjs` for tokens that need the issuer's
   approval, and `npm run browser-proof` for the browser. Each makes new
   accounts and a new safe, so you get your own transactions to check.

## Deployed on testnet

| Item | Value |
| --- | --- |
| Mover contract | [`CCE26D34O7K7CUL3OUXMCFZRL2NSKEQGLUCZKYI42CNENOWON46EOEOH`](https://stellar.expert/explorer/testnet/contract/CCE26D34O7K7CUL3OUXMCFZRL2NSKEQGLUCZKYI42CNENOWON46EOEOH) (deployed in [95809e…](https://stellar.expert/explorer/testnet/tx/95809e3f125efe1147a7c532bfe0c59d02793660f25e56933ac267c595f60922)) |
| Safe Wasm hash | `87e1331cda18755e2fed59a4d62290b72ab705f3bb1013adc1d70d20a7438a2c` (uploaded in [9b18f4…](https://stellar.expert/explorer/testnet/tx/9b18f46251779999bc718a76ea5b6c48359ea09cfccf1fdbe26eb56a79a3192c)) |
| Mover Wasm hash | `a136ba2630b23b6040e375b85e36cd6d29399630553ffdacf6018d46c72d1df2` |
| Lifetime | Mover code, mover record and safe code extended to 180 days on 2026-12-16 ([177a0e…](https://stellar.expert/explorer/testnet/tx/177a0eb541d19364c2a28a63f1be547a46e6c338c6943f2e348aebce8c5b637c)) |
| Safe made in the run above | [`CCTKTCBJS232DMF4VUBPQMTTFDMPYVUPEFWCORMTCHSY74U6RSVLPIWU`](https://stellar.expert/explorer/testnet/contract/CCTKTCBJS232DMF4VUBPQMTTFDMPYVUPEFWCORMTCHSY74U6RSVLPIWU) |
| XLM token (testnet) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |

## What's not done yet

Said plainly, so nothing here is mistaken for finished:

- **The web app.** Not built. Planned: connect a wallet, list assets, make and
  back up both keys in the browser, review, sign the move, close the old
  account, verify, then use the safe. Everything it will do runs today in the
  demo and the client library, which also runs in a browser.
- **A live link.** None yet.
- **A real wallet extension.** The browser proof signs with a testnet-only
  signer through the same interface a wallet gives; signing with an actual
  wallet extension comes with the web app.
- **Restoring an expired deployment has only been tested offline.** If the
  shared code or the mover's record ever expires, the client sends the restore
  the network asks for before the call, and then continues
  ([Keeping the deployment alive](#keeping-the-deployment-alive)). Nothing on
  testnet can be made to expire within the hackathon, so this path is checked
  against a simulated network response only.
- **Smaller gaps:** offers and unclaimed balances are read up to 200 with no
  paging; closing into an exchange's muxed (`M...`) address with its memo isn't
  supported yet; the fee doesn't adjust when the network is busy; two contract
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
| `scripts/lib/omnisafe.mjs` | Client library: ML-DSA-87 keys, signed messages, listing, the authorization check, move, spend, key changes, close |
| `scripts/demo.mjs` | The one-command testnet demo |
| `scripts/keep-alive.mjs` | Extends the shared deployment's lifetime on testnet (`npm run keep-alive`) |
| `scripts/prove-facts.mjs` | The testnet checks the design rests on |
| `scripts/prove-issuer-approval.mjs` | The testnet proof for tokens that need the issuer's approval |
| `scripts/test/` | Offline JavaScript tests and the message vectors shared with the Rust tests |
| `scripts/browser/` | The browser proof page (`npm run browser-proof`) |
| `scripts/scout-check.mjs` | Fails CI on any Scout finding not yet reviewed |
| `scripts/snapshot-account.mjs` | Makes the real testnet account and saves its snapshot (`npm run snapshot-account`) |
| `contracts/mover/test_fixtures/real-account/` | That account's ledger snapshot, replayed by `cargo test` |
| `tools/rpc-snapshot/` | Built for this repo: saves a ledger snapshot from RPC, because `stellar snapshot create` 30.0.1 leaves out accounts, trustlines and code |
| `docs/upstream/` | Bugs found in Stellar tools, with reproductions (not reported upstream) |
| `.github/workflows/` | Build, Tests and Scout, run on every push |
| `docs/scout/reviewed.json` | Every Scout finding, with the decision and the reason |
| `deployments/testnet.json` | Deployed contract IDs, Wasm hashes and their transactions |
| `docs/evidence/` | Saved results of the testnet runs |
| `docs/MESSAGES.md` | Exact bytes each key signs |
| `docs/HANDOVER.md` | Project notes from 2026-12-15 (a snapshot; this README is current) |
| `rust-toolchain.toml` | Pins Rust 1.97.0 so the build reproduces the deployed Wasm |
| `AGENTS.md` | Short guide for agents and judges |
| `LICENSE` | MIT |

## Built with

- [Soroban Rust SDK 30.0.0](https://crates.io/crates/soroban-sdk), Rust 1.97.0, [Stellar CLI](https://developers.stellar.org/docs/tools/cli) 30.0.1
- [CAP-87: ML-DSA Signature Verification](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)
- [`ml-dsa`](https://crates.io/crates/ml-dsa) 0.1.3 (Rust tests only, to make real keys and signatures)
- [`fips204`](https://crates.io/crates/fips204) 0.5.1 (Rust tests only: an independent ML-DSA library the fuzz test checks against)
- [`proptest`](https://crates.io/crates/proptest) 1.12.0 (Rust tests only: generates the accounts for the invariant test)
- `tools/rpc-snapshot` (built here; uses [`soroban-ledger-snapshot`](https://crates.io/crates/soroban-ledger-snapshot) 30.0.0, [`stellar-xdr`](https://crates.io/crates/stellar-xdr) 30.0.0, [`ureq`](https://crates.io/crates/ureq))
- [Scout](https://github.com/CoinFabrik/scout-audit) 0.3.19 and [`scout-actions`](https://github.com/CoinFabrik/scout-actions) v3.2 (security scan in CI)
- [`@noble/post-quantum`](https://www.npmjs.com/package/@noble/post-quantum) 0.8.0 (ML-DSA-87 keys and signatures in JavaScript)
- [`@noble/hashes`](https://www.npmjs.com/package/@noble/hashes) 2.5.0 (SHA-256 in JavaScript, in Node.js and the browser)
- [`@stellar/stellar-sdk`](https://www.npmjs.com/package/@stellar/stellar-sdk) 17.5.0, Node.js 22
- [esbuild](https://esbuild.github.io) 0.28.2 (development only: bundles the browser proof)

## Author and license

Built by Mia ([Mhiah](https://github.com/Mhiah)), a solo developer based in
Lagos, Nigeria.

Released under the [MIT License](LICENSE).
