# External validation

**None yet.** As of 2026-12-22, nobody outside the project has told us they
reviewed or tested OmniSafe. All evidence so far is from the builder's own runs.

| Date | Reviewer | What they checked | Commit | What they found |
| --- | --- | --- | --- | --- |
| | None yet | | | |

Reviews will be listed here as they come, critical ones included. Each will link
to the reviewer's own words.

The rest of this page is for anyone willing to look.

## What to review

| Part | Version | Size |
| --- | --- | --- |
| [Safe contract](../contracts/safe/src/lib.rs) | [release v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0) | 553 lines |
| [Mover contract](../contracts/mover/src/lib.rs) | release v0.1.0 | 160 lines |
| [JavaScript client](../scripts/lib/omnisafe.mjs) | commit [`b6d2424`](https://github.com/Mhiah/OmniSafe/tree/b6d2424eb86bfd354076324a1f2205e6af4e8ba3) | 1,337 lines |
| [Web app](https://omnisafe.myacxt.site) | the live site, on testnet | 7 steps |

## How it fits together

```text
old account (G...)
   │  one signature
   ▼
mover.migrate ── creates ──▶ safe (C...), which only its ML-DSA-87 main key can spend from
   └─ moves every listed token and the XLM into it, or fails as a whole

old account ── second signature ──▶ closed, last XLM to a G... address

client: checks what the first signature allows before asking for it,
        then reads the chain to check that nothing was left
Rust checker: does the same checks from separate code
```

[Design](DESIGN.md) has the detail, [Messages](MESSAGES.md) the exact bytes each
key signs and [Security review](SECURITY-REVIEW.md) what we found ourselves.

## Three ways to help

| Time | What to do |
| --- | --- |
| 10 minutes | Open the [live site](https://omnisafe.myacxt.site), press **Open the app**, then **Try it with a test account**. No wallet needed. |
| 1 hour | Follow [How to run](../README.md#how-to-run) from a fresh clone, then run `npm run verify`. |
| Longer | Read the two contracts and try to break an answer below. |

## Questions we'd like answered

**The contracts**

1. Can anything but the main key's signature get the safe to approve a call?
2. Can `migrate` succeed while a listed token is still in the old account?
3. Can a signed key change be used twice, on another safe or on another network?
4. The backup key can cancel its own replacement. That protects the owner from a
   stolen main key but helps someone who stole the backup key
   ([why](DESIGN.md#security-model)). Is that the right choice?

**The client**

5. Can a token make the first signature allow more than the move, in a way the
   check misses?
6. Can an account hold something OmniSafe neither moves nor tells you about?
   Soroban-only tokens nobody lists are the one case we know of.

**The app**

7. Before signing, was it clear that your address changes and that losing both
   keys loses the money?
8. Would you use it or wait until Stellar accounts can add a quantum-safe key?
   Why?

## How to report

Open an [issue](https://github.com/Mhiah/OmniSafe/issues) with the commit or the
transaction, what you did and what you saw. "I looked at this part and found
nothing" is useful too. Security problems can go there as well: the app runs on
testnet only, so no real money is at risk.

Never post 24 words or a secret key, even from testnet.
