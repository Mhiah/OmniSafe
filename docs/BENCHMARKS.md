# Benchmarks

The whole move repeated on testnet with different holdings, on 2026-12-22.
Every run used a new throwaway account, new keys and a new safe. These are the
builder's own runs, on one computer in Lagos.

- [Results](#results)
- [The run that failed](#the-run-that-failed)
- [Why the fees are so high](#why-the-fees-are-so-high)
- [From a fresh clone](#from-a-fresh-clone)
- [Run it yourself](#run-it-yourself)

## Results

**24 of 25 moves worked.** In all 24, nothing was left behind: the old account
was closed, every token arrived in full and every XLM was accounted for.

| Held besides XLM | Worked | Move (s) | Close (s) | Start to finish (s) | Move fee (test XLM) | Move size (bytes) |
| --- | --- | --- | --- | --- | --- | --- |
| nothing | 5 of 5 | 6.8 (6.2 to 7.9) | 8.9 (7.9 to 10.0) | 19.5 (18.7 to 23.9) | 127.5 (127.5 to 132.0) | 29,976 |
| 1 classic token | 5 of 5 | 7.4 (5.3 to 7.8) | 7.6 (5.0 to 8.5) | 18.8 (14.0 to 20.1) | 139.5 (139.5 to 144.4) | 30,504 |
| 2 classic, 1 Soroban | 5 of 5 | 6.8 (5.7 to 10.0) | 7.9 (3.9 to 8.8) | 20.0 (14.2 to 24.9) | 174.6 (174.6 to 180.7) | 31,548 |
| 5 classic tokens | 4 of 5 | 7.2 (5.6 to 8.0) | 8.4 (3.8 to 9.6) | 19.7 (15.3 to 21.1) | 190.7 (187.4 to 194.0) | 32,456 |
| 10 classic, 2 Soroban | 5 of 5 | 7.0 (6.5 to 9.6) | 8.7 (7.3 to 10.2) | 24.9 (19.9 to 26.8) | 293.6 (293.6 to 303.9) | 35,972 |

Each cell is the median of the runs that worked, with the lowest and highest in
brackets. "Start to finish" runs from reading the old account to the last
check. It leaves out making the test account and any time a person would take
to save keys. Three runs went at the same time.

After each move the safe sent 1 XLM with its main key. All 24 sends worked, for
about 0.005 XLM each.

**Checked separately:** the [Rust checker](VERIFY.md#rust-sdk-and-command-line),
which shares no code with the client that made the moves, recomputed all 24
[migration records](evidence/benchmark-records) from the chain. All 495 checks
held.

Every transaction, time and fee:
[`docs/evidence/benchmark-2026-12-22T12-03.json`](evidence/benchmark-2026-12-22T12-03.json).

## The run that failed

One run with 5 classic tokens stopped before anything was signed. Testnet's
server answered `preflight queue full; retry later`. The old account kept
everything.

The client already asked again when a connection dropped, but not after this
answer. Now it does, up to 4 times. That fix is tested offline. The failed run was not repeated to
improve the count.

In all, the 25 runs made 2,078 requests and no connection dropped.

## Why the fees are so high

The same kind of move cost 0.76 XLM on 2026-12-17. The contracts are the same.
What changed is testnet's price for storage.

A safe pays rent up front for 150 days, which is most of a move's fee. Stellar
raises that price gently until the network stores its target amount, then
steeply ([CAP-66](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0066.md)).
Testnet passed its target that morning:

| Network, 2026-12-22 | Stored | Target | Price per KB (stroops) |
| --- | --- | --- | --- |
| Testnet, as the runs started | 7.064 GB | 7 GB | 1,240,000 |
| Testnet, as they ended | 7.068 GB | 7 GB | 1,330,000 |
| Testnet, exactly at its target | 7 GB | 7 GB | 10,000 |
| Mainnet, the same hour | 1.64 GB | 3 GB | 1,000, the lowest there is |

On mainnet the move cost [0.16 XLM](../README.md#also-run-once-on-mainnet) the
day before.

**What it means for trying OmniSafe:** a test account gets 10,000 test XLM, so
moves still work. If testnet kept filling up, the fee could pass what a test
account holds. The app shows the most a move can cost before you sign and
refuses to go above it.

## From a fresh clone

On 2026-12-22 the README's [How to run](../README.md#how-to-run) was followed
word for word from a new clone, with empty cargo and npm caches, on Ubuntu with
the required tools already installed:

| Command | Result | Time |
| --- | --- | --- |
| `git clone` | commit `e11e288` | 9 s |
| `stellar contract build` | the deployed hashes | 80 s |
| `npm install` | worked | 149 s |
| `npm run demo` | [24 of 24 checks](evidence/demo-2026-12-22T11-52.json) | 7 min 36 s |
| `cargo test` | 115 passed | 4 min 42 s |
| `npm test` | 179 passed | 10 s |
| `npm run verify` | 23 of 23 claims | 2 min 57 s |
| `npm run dev:web` | the web app opened | |

The demo and `cargo test` ran at the same time.

## Run it yourself

After the setup in [How to run](../README.md#how-to-run):

```bash
node scripts/benchmark.mjs                       # 25 moves, about 9 minutes
node scripts/benchmark.mjs --repeat 1 --only 1,5 # the smallest and largest, once each
cargo run -q -p omnisafe-cli -- verify-record docs/evidence/benchmark-records/*.json
```
