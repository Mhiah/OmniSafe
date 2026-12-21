# omnisafe-sdk

A read-only Rust library for [OmniSafe](../../README.md). It answers three
questions without trusting the tool that made the move:

1. What does this account hold, and what would stop a full move?
2. Does this transaction move everything into the owner's own safe, and
   nothing else?
3. Did a published move happen as its record says, to the last stroop?

Nothing here signs, sends or makes keys, and no function takes a secret. It
talks only to Stellar testnet. Not audited. It is not on crates.io: use it by
path or from this repository.

## Use it

Recheck a published [migration record](../../docs/RESULTS.md#migration-records)
against the chain:

```rust,no_run
use omnisafe_sdk::{verify::{published_records, verify_record}, Client, Deployment};

fn main() -> omnisafe_sdk::Result<()> {
    let client = Client::testnet();
    let deployment = Deployment::testnet()?;
    for (file, record) in published_records(&client)? {
        let report = verify_record(&client, &record, &deployment)?;
        println!("{file}: {}", if report.pass { "holds" } else { "DOES NOT HOLD" });
        for check in report.failed() {
            println!("  {}: {}", check.claim, check.detail);
        }
    }
    Ok(())
}
```

See what an account holds and what blocks a full move:

```rust,no_run
use omnisafe_sdk::{holdings::Preflight, Client, Deployment};

fn main() -> omnisafe_sdk::Result<()> {
    let account = "GBLV2RZKBPXHRARM5L2BR2DFKQC3N7GMDWPHFAV6EF4GNNQOCSFTKLW5".parse()?;
    // Tokens that live only on Soroban can't be listed by anyone, so name them.
    let soroban_only = ["CCQB57Q2XROV5K6WXUEQCIOAFDBGVLGGINB5W5LIGUEQUXV6OAR63QLU".parse()?];
    let plan = Preflight::read(&Client::testnet(), Deployment::testnet()?.mover, account, &soroban_only)?;
    println!("{} tokens would move to {}", plan.holdings.tokens.len(), plan.safe);
    for blocker in &plan.blockers {
        println!("first: {blocker}");
    }
    Ok(())
}
```

Without a network, the exact bytes a safe's keys sign, and the address an
owner's safe will have:

```rust
use omnisafe_sdk::{messages::setup_message, AccountAddress, ContractAddress, Deployment, Hash32};

let mover = Deployment::testnet().unwrap().mover;
let owner: AccountAddress = "GAZMH7TMQPIQXQDDPQNJRSZIF4WVQBCZE6TRPQVZZT52Y3BPHA25OBQE".parse().unwrap();
let safe = ContractAddress::safe_of(mover, owner).unwrap();
assert_eq!(safe.to_string(), "CBIM75RRPRLRTK2A3QTWA2NY3GZNYXR33PMRQDBE63OMFJQZ6EETVQGC");

let one_day = 86_400;
let message = setup_message(Hash32([1; 32]), Hash32([2; 32]), one_day).unwrap();
assert_ne!(message, setup_message(Hash32([1; 32]), Hash32([2; 32]), one_day + 1).unwrap());
```

## Modules

| Module | What it does |
| --- | --- |
| `holdings` | Lists an account's XLM, classic and named Soroban tokens, and everything that blocks a full move |
| `movement` | Decodes a move transaction and lists anything its one signature allows beyond the move |
| `record`, `verify` | Reads migration records strictly, and rechecks every amount, fee and signature on-chain |
| `safe`, `deployment` | Reads a safe's stored state, and checks testnet runs the published contracts |
| `crypto` | Verifies ML-DSA-87 (with the RustCrypto library the network itself uses) and Ed25519 signatures. No signing |
| `messages` | The signed message formats of [docs/MESSAGES.md](../../docs/MESSAGES.md) |
| `client` | Horizon and RPC reads. `Transport` is a trait, so answers can be saved and replayed |
| `address`, `amount`, `report` | Typed addresses and hashes, exact amounts, and the JSON report |

## What it takes on trust

- **Horizon and RPC answer honestly.** Transaction hashes and signatures are
  recomputed here, so a server can't invent a move. It could still lie about
  what succeeded, or about what an account holds now.
- **A Soroban-only token's own contract.** Its balance is whatever its
  contract says it is.

## Tests

```bash
cargo test -p omnisafe-sdk
```

They run offline on real testnet answers saved in `tests/fixtures/testnet.json`
(public data; save them again with
`cargo run -p omnisafe-sdk --example save_fixtures`), and run the deployed
mover and safe on a real account's saved ledger state.
