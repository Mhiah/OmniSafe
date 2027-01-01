# For judges

How OmniSafe answers each
[official criterion](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
and where to check it. Weak spots are listed beside the strong ones.
[Evidence](docs/EVIDENCE.md) links each main claim to its test, transaction or
file.

## In 60 seconds

Your Stellar address is your public key. A large enough quantum computer could
one day work out the private key from it and take what the account holds.

OmniSafe moves the XLM and tokens in that account into a contract account that
only a quantum-safe key (ML-DSA-87) can spend from. You sign once. A second
signature closes the old account. Then OmniSafe reads the chain and checks that
nothing was left behind.

The app runs on testnet. The same contracts moved real XLM once on mainnet, for
this hackathon. **Nobody independent has audited it, so it is not for real
money yet.**

## In three minutes

[The proof page](https://omnisafe.myacxt.site/proof/) shows three real moves side
by side. The strongest parts:

1. **[One signature, four assets](README.md#the-result-on-testnet).** XLM, two
   classic tokens and a Soroban-only token moved in one transaction. A spend
   with the wrong key was refused on-chain. Every XLM is accounted for.
2. **[What that signature allowed](README.md#what-the-one-signature-allows).**
   The move and nothing else. OmniSafe refuses to ask for a signature that
   allows more.
3. **[The mainnet run](README.md#also-run-once-on-mainnet).** The same release
   files, with real XLM.

## Check it yourself

| Do this | Needs | Time |
| --- | --- | --- |
| Open [omnisafe.myacxt.site](https://omnisafe.myacxt.site), press **Open the app**, then **Try it with a test account** | a browser | a few minutes |
| `cargo run -p omnisafe-cli -- verify-record --all` | Rust | seconds, plus a first build |
| `npm run verify` | [the full setup](README.md#how-to-run) | 2 to 3 minutes, plus a first build |
| `npm run demo` | the full setup | about 8 minutes |

None of them needs a key, a wallet or an account of yours.

## Working product (30 points)

*Does it build, run and do what your README says?*

| Answer | Proof |
| --- | --- |
| It builds from a fresh clone and every README command worked | [The run, with times](docs/BENCHMARKS.md#from-a-fresh-clone) |
| It moves everything | [24 of 25 measured moves](docs/BENCHMARKS.md), holding up to 12 tokens. Nothing was left behind in any of the 24. |
| It works with a real wallet | [Two runs with Freighter](docs/RESULTS.md#the-web-app-with-a-real-wallet), one closed after the page was reloaded |
| The safe can be used after the move | [It swapped XLM for USDC](docs/RESULTS.md#a-swap-from-the-safe) on Soroswap, then sent some of the USDC on. A script did this on testnet. The web app sends but doesn't swap. |
| It does what the README says | `npm run verify` rechecks [23 claims](docs/VERIFY.md#recheck-the-claims-in-one-command) against the code, testnet and mainnet |

**Weak spots:** one of the 25 moves stopped before signing because testnet's
server was busy. Testnet's storage price
[jumped on 22 December](docs/BENCHMARKS.md#why-the-fees-are-so-high) and a
three-token move cost 161 test XLM. The price has dropped since: the same kind of
move cost 0.34 test XLM on 1 January. If it jumps much higher than it did then,
a move from your own wallet can be refused with the reason. The test account
[has a way around that](docs/BENCHMARKS.md#keeping-it-working-if-fees-rise).

## Innovation (25 points)

*Is this new for Stellar, or a real twist on a known idea?*

It is a twist on a known idea. ML-DSA contract accounts already exist on
Stellar and other projects move funds into one. We found no other tool that
does all four of these:

1. Moves the full balance of every classic token and each Soroban-only token
   you list.
2. Uses one signature, checked to allow nothing else.
3. Closes the old account.
4. Checks on-chain that nothing was left and writes a record anyone can recheck.

It uses ML-DSA signature checks (CAP-87), which reached Stellar in 2026 with
Protocol 30.

| Answer | Proof |
| --- | --- |
| How it differs from the closest projects | [Comparison, with links to each](README.md#whats-new-compared-with-existing-work) |
| Why it doesn't use OpenZeppelin's audited account | [Reasons and the price of that choice](docs/DESIGN.md#why-our-own-safe-not-openzeppelins-smart-account) |

**Weak spots:** [Lattice Will](https://github.com/Afar88/lattice-will) also
moves a list of assets in one transaction. We read what other projects publish
and didn't run them.

## Market fit (25 points)

*Who is it for? Would they actually use it?*

| Who | Why they would use it |
| --- | --- |
| People with savings in an existing Stellar account | A quantum-safe key and a backup key today, without learning how contract accounts work |
| Small projects and businesses with a one-key account | A record that proves all the funds moved |
| Wallet and tool builders | A [client library](scripts/lib/omnisafe.mjs), a read-only [Rust library](docs/RUST-SDK.md) and [documented message formats](docs/MESSAGES.md) |

**Weak spots:** we have no confirmed users outside the project
([external validation](docs/EXTERNAL-VALIDATION.md)). Stellar plans to let
existing accounts add a quantum-safe key in early 2027, so
[waiting is the right answer for many people](README.md#who-its-for). Moving
also gives you a new address and an account with several signers can't move yet.

## Code quality (20 points)

*Would another developer trust it and build on it?*

| Answer | Proof |
| --- | --- |
| It is tested | [314 automated tests](docs/TESTING.md) and 5 browser tests on testnet. They run 93.5% of contract lines and 95.4% of the Rust library and command line. |
| The main promise is tested on accounts nobody hand-picked | [96 generated accounts on each run](docs/TESTING.md#the-invariant-nothing-is-left-behind) |
| The deployed code is this code | [Built and attested by GitHub](docs/VERIFY.md#verified-build). A build from this repo gives the same bytes. |
| Two programs must agree | A [separate Rust checker](docs/RUST-SDK.md) recomputes what the JavaScript client did |
| We looked for our own mistakes | [Security review](docs/SECURITY-REVIEW.md): 8 findings, 3 fixed and 5 left open with the reason |
| You can change it safely | [Contributor guide](AGENTS.md), pinned versions and checks on every push |

**Weak spots:** the security review is our own. The contract accepts any
recovery delay, even 0. A Soroban token that keeps a cut of each transfer
arrives short.

## Submission requirements

| Requirement | Where |
| --- | --- |
| Public repository with full source | This one, [MIT licensed](LICENSE) |
| README: what it does, who it is for, how to run it | [What](README.md#omnisafe), [who](README.md#who-its-for), [how](README.md#how-to-run) |
| Runs on Stellar, with contract IDs or transactions | [Testnet](README.md#deployed-on-testnet) and [mainnet](README.md#also-run-once-on-mainnet) |
| Clear run instructions | [How to run](README.md#how-to-run) and a [live site](https://omnisafe.myacxt.site) |
| Unfinished parts said openly | [Limits](README.md#limits) |
| Only work from the submission period | Submissions opened on 14 December 2026. The [first commit](https://github.com/Mhiah/OmniSafe/commit/273c55d) is from 15 December. |
