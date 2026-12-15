# OmniSafe

**One Stellar contract that holds many customers' funds, where each customer's
balance can only be moved with that customer's own post-quantum key.**

Built for [Stellar Hacks: Full Orbit](https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail)
on Protocol 30 ("Bell"). Testnet only. Not audited.

> **Status:** the contract and its 22 tests are done. Testnet deployment, the
> deposit watcher, the browser signing library, the web app and the
> one-command demo are in progress. This README only claims what runs today;
> each part is added here as it lands.

## The problem

Exchanges, payment ramps and payroll apps on Stellar hold money for many
customers at once. Two things in Protocol 30 change how they can do it.

1. **Many customers, one contract.** Before Bell, a smart account could not
   tell incoming payments apart, so holding customer funds in a smart contract
   meant one contract per customer. Bell's muxed contract addresses (CAP-84)
   let one contract carry a 64-bit id in a `W...` address, so every customer
   can have their own deposit address on the same contract.
2. **Keys that a quantum computer can't break.** Stellar accounts sign with
   Ed25519, and every account's public key is already on the ledger. A large
   enough quantum computer could turn those public keys into private keys.
   Bell lets contracts verify ML-DSA signatures (CAP-87), the post-quantum
   standard NIST finalized in 2024.

The ML-DSA projects listed in Stellar's docs today protect **one account per
user**. OmniSafe combines both features so a business can run **one vault for
all its customers**, while each customer still holds the only key that can
spend their own balance.

## How it works

- **Each customer registers two ML-DSA-87 keys:** a main key for everyday use
  and a backup key kept offline. Both sign the registration, which proves the
  customer holds them. The contract gives the customer the next id.
- **Each customer gets a `W...` deposit address**: this contract plus their id.
- **Deposits arrive two ways:**
  - *Through the token contract to the `W...` address.* The Stellar Asset
    Contract records the customer id in its transfer event but does not call
    OmniSafe, so the operator's deposit watcher reads the event and calls
    `credit`. The contract refuses any credit that would make the credited
    total exceed what it actually holds, and each payment can be credited only
    once.
  - *Directly through OmniSafe's `deposit` function.* The payer names the
    customer's `W...` address, and the contract moves the funds and credits the
    customer in the same transaction, with no trust in the operator.
- **Only the customer's main key can withdraw.** The withdrawal names the
  destination (which may itself be a muxed `M...` or `W...` address), amount,
  a one-time nonce and an expiry. Anyone can submit it and pay the fee, so the
  customer doesn't need a Stellar wallet.
- **Keys can be replaced.** The main key can rotate to a new key. A customer
  who loses the main key can use the backup key to start a recovery, which
  only takes effect after a waiting period. During the wait the main key can
  cancel it, which protects against a stolen backup key.

### What the operator can and can't do

The operator (the business running the vault) can **credit** payments that
arrived at `W...` addresses and hand its role to a new address. That's all.
There is no function that lets the operator withdraw, rotate or recover a
customer's balance, and a test proves the operator's own keys are refused for
each.

## Design choices

| Choice | Why |
| --- | --- |
| ML-DSA-87 | The largest security margin of the three ML-DSA parameter sets (NIST category 5). It costs more per signature, so the costs are measured below. |
| Context string `omnisafe/v1` | Stellar's docs ask each project to document its context; signatures from other projects can't be replayed here. |
| Keys stored as SHA-256 fingerprints | Two full ML-DSA-87 keys are 5,184 bytes per customer. Storing 32-byte fingerprints keeps storage rent low; the full key is sent with each signed action and must match. |
| Ids assigned by the contract | Nobody can claim a customer id before its owner. |
| Nonce and expiry on every signed action | A signature works once, on one network, for one vault, before a set time. |
| Recovery delay set when the vault is created | The demo uses 60 seconds so judges can watch it; a real business would set days. |

## Measured cost

From `cargo test costs_fit_network_limits -- --nocapture` (Soroban test
environment; testnet numbers will be added after deployment):

| Call | ML-DSA-87 checks | CPU instructions | Share of the 400M per-transaction limit |
| --- | --- | --- | --- |
| `register` | 2 | 8,804,262 | 2.2% |
| `withdraw` | 1 | 4,675,600 | 1.2% |
| `rotate` | 2 | 8,739,282 | 2.2% |

## What the tests prove

`cargo test` runs 22 tests with real ML-DSA-87 keys and signatures:

- A customer withdraws with their own key.
- Another customer's key is refused, both as a wrong key and as a signature over someone else's key.
- A signature with one flipped bit is refused.
- A signed withdrawal can't be replayed, changed, or used after it expires.
- No one can withdraw more than their own balance.
- The operator can't credit more than arrived, can't credit the same payment twice, and can't credit without its authorization.
- The operator's own keys can't withdraw, rotate or recover a customer's funds.
- Both deposit paths credit the right customer.
- Rotation moves spending to the new key and stops the old one.
- Recovery waits out the delay, can be cancelled by the main key, and then moves spending to the new key.
- The backup key alone can't spend.
- Across 120 random deposits, credits and withdrawals (honest and forged), customer balances always add up to the credited total, which never exceeds what the vault holds.
- Every expensive call fits Stellar's per-transaction CPU limit.

## How to run

### Requirements

- Rust 1.92 or later
- To build the Wasm: the `wasm32v1-none` target and Stellar CLI 30.0.1 or later

### Tests

```bash
git clone https://github.com/Mhiah/OmniSafe
cd OmniSafe
cargo test
```

### Build

```bash
rustup target add wasm32v1-none
stellar contract build
```

The testnet demo command will be added here.

## Project layout

| Path | What it is |
| --- | --- |
| `contracts/omnisafe/src/lib.rs` | The contract |
| `contracts/omnisafe/src/test.rs` | Tests |
| `docs/MESSAGES.md` | Exact bytes each key signs, for anyone building a signer |
| `AGENTS.md` | Short guide for agents and judges |

## Known limits

- **Only the vault's own authorization is post-quantum.** The Stellar
  transaction that carries a withdrawal is still signed by its submitter with
  Ed25519, as every Stellar transaction is today.
- **`W...` deposits rely on the operator to credit them.** The contract makes
  sure the operator can only hand out funds that actually arrived, but it
  can't tell whether the operator credited the right customer. The direct
  `deposit` path needs no such trust.
- **Keys live in software.** Most wallets and hardware devices don't create
  ML-DSA keys yet, so the demo keeps keys in the browser.
- **If both keys are lost, the balance is stuck.** Nobody, including the
  operator, can move it.
- **Not audited.** It runs on testnet only. Don't use it with real funds.

## Built with

- [Soroban Rust SDK 30.0.0](https://crates.io/crates/soroban-sdk)
- [CAP-84: Muxed Contract Addresses](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0084.md)
- [CAP-87: ML-DSA Signature Verification](https://github.com/stellar/stellar-protocol/blob/master/core/cap-0087.md)
- [`ml-dsa`](https://crates.io/crates/ml-dsa) (tests only, to make real keys and signatures)
