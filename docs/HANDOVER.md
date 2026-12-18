# OmniSafe: handover

> **Sections 1 to 12 are a snapshot from 2026-12-15.** The contract IDs,
> hashes, numbers and plans in them were true that day and many have changed
> since. For what is current, read this box, the [README](../README.md) and
> [`deployments/testnet.json`](../deployments/testnet.json).
>
> ### Current state, 2026-12-17
>
> **Deployed (the one to use):** release
> [v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0), built and
> attested by GitHub from commit `cec39f2`, deployed with
> `node scripts/deploy-release.mjs v0.1.0`.
> - Mover **`CD67M5Y4CQ2BUFTQOGXMCQZQM3J5FAUN54K6W5XRMYWHRX2QT3NXJH5A`**
> - Safe Wasm `7a420eb16eb7b58d939503c18720013f3d39f71ac77a017bcfb7f1262b3da095`,
>   mover Wasm `eec90f2141f54be7d00ccea4fe7cd5501620318f502efaa9ab371d310397a031`
> - Lifetime extended to 180 days on 2026-12-17 (to about 2027-06-15).
> - The older mover `CCE26D34…` (built locally) and `CCPQWLMV…` (section 7)
>   are superseded. Don't use them.
>
> **Done on 2026-12-16:**
> - M1: warn only (Mia's decision). M2: backup changes wait out the delay.
> - Every key change (rotate, backup change, recovery, cancels) runs in `npm run demo` on testnet (M6).
> - Client fixes: exact balance parsing; issuer-approval check (M3); restore handling and a longer lifetime (M4); a definite answer for slow transactions (M5); reads a network hiccup can't break.
> - H1: Soroban-only tokens are found by reading their contracts, moved, and checked at the old address after the close.
> - The client is browser-safe, proven by a testnet move from a web page. License MIT. README rewritten.
>
> **Added on 2026-12-17 (Mia's nine-point request, each step committed on its own):**
> 1. OpenZeppelin check: kept our safe; the reasons and sources are in the README.
> 2. Invariant test (96 generated accounts, proptest) and fuzz test (600 forged signatures, cross-checked against `fips204`).
> 3. Scout in CI on every push: 39 first findings, 13 fixed, every remaining one reviewed in `docs/scout/reviewed.json`; CI fails on any new one.
> 4. Formal verification: skipped, because no Soroban tool models `ml_dsa_87_verify`; explained in the README.
> 5. Replay of a real testnet account's ledger state (`tools/rpc-snapshot`, `contracts/mover/src/replay.rs`).
> 6. Verified build: SEP-55 `source_repo` meta, the Release workflow with GitHub attestation, `deploy-release.mjs`, and the v0.1.0 redeploy (which also shipped the Scout fixes).
> 7. Migration records: every demo move writes one; `npm run demo:publish` pushes it to [Mhiah/omnisafe-records](https://github.com/Mhiah/omnisafe-records) (3 records; the third is Mia's real-wallet run).
> 8. `tools/rpc-snapshot`, built because `stellar snapshot create` 30.0.1 leaves out accounts, trustlines and code; reproduced in `docs/upstream/`, not reported upstream.
> 9. The nine points as a standing rule for every build.
>
> Then: the README opens with the result and a "For judges, start here" table;
> badges for Build, Tests, Scout and coverage (92.7% of contract lines,
> Coverage workflow); `npm run verify` rechecks the README's claims with no
> keys (16 of 16 on 2026-12-18).
>
> **Results on 2026-12-17:** `cargo test` 42/42, `npm test` 133/133 (45 client,
> 88 web app; 2026-12-18), `npm run e2e:web` 2/2 on testnet (2026-12-18), `npm run demo` 24/24, issuer approval 5/5, browser proof 18/18,
> replay 3/3, wallet spike 7/7 with Freighter and 7/7 with the test signer,
> Scout 29 findings all reviewed (3 are "soroban-sdk 30.1.0 is out", accepted for that version only), `npm run verify` 16/16 (2026-12-18), CI green.
>
> **Web app:** the plan is `plans/web-app/plan.mdx`, with all four decisions
> made by Mia on 2026-12-17: fees for safe spends from another wallet account
> (a Friendbot payer in Try it); Stellar Wallets Kit 2.8.0 with a few wallet
> modules, Freighter (now called Varial) first; 24 words per key and nothing
> else; React 19.3, Radix and Tailwind 4.3. Step 1 (wallet spike) is done:
> Freighter signed the real move, `ccdb2878…`. Step 2 (step flow and key
> handling, `web/src/flow.js` and `web/src/keys.js`, 33 tests) is done.
>
> Step 3 (design direction) is done: Mia chose A, Ledger (light, deep green,
> Geist and Geist Mono), recorded in the plan as `decision-look`.
>
> Step 4 (screens one at a time) has started: screen 1, Connect, is built
> and pushed on Mia's "push" (wallet connect through the kit, a Friendbot
> test account, plain errors; `web/src/wallet.js`, `web/src/test-signer.js`,
> `web/src/screens/Connect.jsx`). `npm run dev:web` serves it. Screen 2,
> What your account holds, is pushed too (`web/src/holdings.js`,
> `web/src/screens/Assets.jsx`): exact amounts, the reserve that stays until
> the close, account and issuer blockers, clawback warnings, Friendbot for an
> account not yet on testnet, and adding a Soroban token by contract ID.
> Screen 3, Make and save your keys, is pushed too
> (`web/src/screens/Keys.jsx`, on the tested key store in `web/src/keys.js`):
> each key's 24 words hidden until asked for and gone from the page at the
> check, three words typed back, Review locked until both keys are saved.
> Screen 4, Review the move, is pushed too (`web/src/review.js`,
> `web/src/screens/Review.jsx`, Radix alert dialog 1.2.5): the account read
> again, the fee worked out on testnet with both keys (`keyStore.use`, which
> keeps them for signing), the recovery delay with warnings, and a confirm
> dialog. Screens 2 to 4 now share one header (`Header` in `web/src/ui.jsx`),
> which fixed an overflow at 320 px on screens 2 and 3.
> Screen 5, Sign the move, is pushed too (`web/src/sign.js`,
> `web/src/screens/Sign.jsx`, and `prepareCall` and `lookUpTransaction` in
> the client): the simulated authorization checked with `checkMigrateAuth`
> before the wallet is asked, one signature, the hash noted before sending,
> and with no answer the same transaction asked about every 10 s, never a
> second one; keys wiped once the move lands. On testnet a test account
> moved in `130e9a56…`, and a run with testnet's reply thrown away in the
> page (`8256c6bc…`) showed "No answer yet", then found the move by itself.
> Signing with Freighter on this screen was done in plan step 8.
> Screen 6, Close the old account, is pushed too (`web/src/close.js`,
> `web/src/screens/Close.jsx`, and `prepareClassic`, `accountExists` and
> `funderOf` in the client): the account read again, its last XLM to an
> address checked first (G or M, on testnet, not the old account; Friendbot
> offered for a test account), a confirm dialog, and anything that arrived
> since the move stopping it. Screens 5 and 6 share one hold on a
> transaction (`web/src/useOneTransaction.js`, `web/src/screens/tx.jsx`).
> On testnet a test account moved (`ff5f85d4…`) and closed into Friendbot
> with testnet's reply thrown away in the page (`bb5ab699…`): "No answer
> yet", then found closed, one transaction sent. A close that removes a
> trustline is tested offline only in the web app (the same `closeOps` ran
> on testnet in `npm run demo`).
> Screen 7, Nothing left behind, is pushed too (`web/src/verify.js`,
> `web/src/screens/Verify.jsx`): after the close the old address (closed,
> each Soroban token read from its contract), the safe's balances and both
> fees as charged are read from testnet and put into the same migration
> record `npm run demo` writes (`buildRecord`); the screen shows each asset
> before, in the safe and left behind, every XLM accounted for, both
> transactions, and the record to download (public data only). On testnet
> a test account moved (`b3c02292…`), closed into Friendbot (`f706d702…`)
> and the screen found nothing left behind, 10,000 XLM exactly accounted
> for. The failure states are tested offline only.
> Screen 8 is built in three parts. Part 1, Your safe and Send, is pushed
> (`web/src/safe.js`, `web/src/screens/Safe.jsx`, and `prepareSafeCall` and
> `safeTransferOp` in the client): the safe's balances; a fee account (a new
> Friendbot account in a test run, else the wallet's current account, never
> the closed old one); and a send approved by the main key, loaded from its
> 24 words for that one send, matched to the safe's key by fingerprint, then
> wiped, with the fee account signing only to pay (`prepareSafeCall` refuses
> any approval asked of anyone but the safe). On testnet the backup key's
> words were refused before signing, and the main key sent 10 XLM
> (`c0e084fe…`). Testnet's simulation now returns address approvals as
> `sorobanCredentialsAddressV2`; the check reads both kinds. Not yet run
> live: a wallet as the fee account, and sending a token other than XLM.
> Part 2, Replace the main key, is pushed (`web/src/screens/ReplaceMain.jsx`,
> shared parts in `web/src/screens/safe-parts.jsx`, `rotateKeyProblem` in
> `safe.js`, `useOne` in `keys.js`, `rotateOp` in the client): the new main
> key is made and saved with screen 3's key card in a key store of its own,
> kept until the change lands (so a failed try can be repeated), then wiped;
> the current main key is loaded from its words for the one change. Only
> the current main key's words go ahead, and the new key must be neither of
> the safe's keys. After it lands the page reads the safe's main key back
> and says "replaced" only if it matches. On testnet the backup key's words
> and the new key's own words were refused before signing, the key was
> replaced (`d008c206…`), the old words were then refused for a send and
> the new ones sent 1 XLM (`3f6f01ba…`).
>
> Part 3, Change the backup key and Recover, is pushed
> (`web/src/screens/KeyChange.jsx`, one component for both;
> `pendingView`, `leftText`, `keyActionProblem` and `keyActionLanded` in
> `safe.js`; in the client the `*Op` builders for start, stop and finish,
> `noApprovalAsked`, and `networkTime`). Your safe's Keys card follows the
> wireframe and shows a waiting change with its time left; a waiting
> recovery also puts a warning at the top. Waits are counted on testnet's
> clock (latest ledger close time): this machine's clock ran 64 s behind,
> which first made a 60 s wait read "3 minutes". On testnet (60 s delay)
> both changes were started, stopped, started again and finished
> (`5907eb35…`, `fb884cb4…`), the wrong key was refused before signing for a
> start and a stop, and the recovered key then sent 1 XLM (`8c6741ed…`).
> Starting either change cost 0.09 to 0.1 XLM in fees, about 17 times a
> rotate: not looked into yet, for step 6. Your safe with a recovery waiting
> is 3 px over 844 at 390 px (31 px at 320); everything else fits.
>
> **Plan step 5, the end-to-end test, is done.**
> - `web/e2e/journey.spec.mjs` (Playwright 1.66.0, headless Chromium at
>   Pixel 7 size; `npm run e2e:web`) drives the built page through the
>   journey with the test account. It covers the keys, the move, the
>   close, nothing left behind, a send refused with the backup key's
>   words, and a 1 XLM send. It then checks on Horizon that each
>   transaction succeeded, that the old account is gone, and that the fee
>   account sent only the one send.
> - It passed twice in a row on 2026-12-18 in 52 and 54 s (moves
>   `f39241cc…`, `58490e7c…`).
> - Traces, screenshots, videos and the page snapshot Playwright saves
>   on failure are off (`PLAYWRIGHT_NO_COPY_PROMPT`). Key words are typed
>   through `typeSecret` and never logged.
> - `.github/workflows/e2e.yml` runs it on demand, and `release.yml` now
>   needs it before building.
> - In WSL, Chromium needed `libnss3` and `libasound2t64`, installed with
>   `wsl -u root apt-get`.
>
> **Plan step 6, the security pass, is done except the live headers (step 7).**
> - `vercel.json` holds the CSP plus `frame-ancestors 'none'`,
>   `upgrade-insecure-requests`, HSTS, nosniff, X-Frame-Options, no
>   referrer, COOP, CORP and a Permissions-Policy.
>   `web/test/headers.test.mjs` (3 tests) keeps it equal to the
>   `web/index.html` CSP and strict.
> - `web/bundle-packages.json` lists all 55 bundled packages with reasons.
>   `web/check-bundle.mjs` runs at the end of `build:web`, and the Build
>   workflow now runs it. It fails on an unlisted package or on wallet-only
>   code loading with the page.
> - The wallets kit is now a dynamic `import()` in `App.jsx`, with esbuild
>   `--splitting` and chunks in `web/dist/chunks/`, because on import it
>   reads and writes its own localStorage entries. The test-account path now
>   uses no storage, which the e2e checks.
> - With a wallet, the kit writes `@StellarWalletsKit/usedWalletsIds`,
>   `selectedModuleId` and empty `hardwareWalletPaths`/`wcSessionPaths`;
>   after a real connect also `activeAddress` (public). Mia decided on
>   2026-12-18 to keep them and say so: they hold no key, and the README's
>   "The page's security" describes them. The new e2e test, which connects
>   with no wallet installed, allows only `@StellarWalletsKit/…` keys.
> - The lazy-loaded kit works with a real Freighter (step 8, 2026-12-18).
> - The 29 audit findings are all in the kit's unused wallets (HOT/NEAR,
>   Solana, Reown, zod, elliptic, secp256k1, jayson, stream-json, uuid,
>   semver), and none is in the bundle.
> - The fee for starting a backup change or recovery is rent: about 76
>   bytes added to the instance, times the 150-day `BUMP_TO`. RPC breakdown:
>   rent 932,710 of 988,660 stroops. Not a bug, and a contract change would
>   be needed to avoid it.
> - The source scan in `keys.test.mjs` now finds every `web/src` file
>   itself.
> - `npm test` is 125/125. The e2e passed (53 s) with storage `[]`, only the
>   allowed hosts and no CSP violations.
>
> **Plan step 7, hosting, is done: live at https://omnisafe.myacxt.site since 2026-12-18.**
> - `npm run build:site` builds the page, then `web/build-site.mjs` copies
>   into `site/` (gitignored) only what is served: index.html, the icons,
>   og.png, robots.txt and `web/dist` without `meta.json`. `vercel.json`
>   sets `npm ci`, `npm run build:site`, output `site`, and long caching
>   only for `/dist/(chunks|assets)/` (content-hashed names).
> - The page head gained canonical, Open Graph and Twitter tags, a favicon
>   and an Apple touch icon. `web/brand/make-images.mjs` draws
>   `web/og.png` (1200 × 630), `favicon.svg` and `apple-touch-icon.png` in
>   the Ledger look, with Playwright's Chromium and the Geist fonts.
> - The logo is the Sliding O (Mia's pick on 2026-12-18, after she turned
>   down the shield and asked for something in Framer's style: flat planes,
>   one lighter). It lives in `web/src/logo.js`, used by `Logo` in `ui.jsx`
>   (Connect header) and by make-images. The shield icon stays on the key
>   screens, where it marks the backup key.
> - Type, Mia's style 1 (2026-12-18, viperx.site as the reference): h1 and
>   h2 are Geist Mono capitals (`app.css` base layer), buttons and the
>   Connect step titles Geist Mono, card titles and pills small spaced
>   Geist Mono capitals; sentences stay Geist. ViperX itself uses DM Sans
>   and DM Mono; Mia kept Geist (already served). The Connect headline is
>   now "Move everything into a post‑quantum safe" (U+2011 hyphen), with an
>   opening sentence that says why (Ed25519 vs ML-DSA-87). Previews for Mia
>   are desktop first, sent as PNGs.
> - Desktop layout, Mia's A (split, 2026-12-18; B, a step rail, was turned
>   down): from 1024 px each screen is two columns, the title, sentence and
>   buttons on the left and the details on the right. Screens mark their
>   parts `s-head`, `s-intro`, `s-body`, `s-act`, `s-foot`; `app.css` places
>   them, and below 1024 px `s-body` is `display: contents`, so phones keep
>   the one column (the phone view of Connect was checked pixel for pixel).
>   `web/test/layout.test.mjs` fails if a screen loses a mark.
> - `web/test/site.test.mjs` (2 tests) checks the tags, the image size and
>   the Vercel settings. `npm test` is 129/129 (42 + 87) with layout.test.
> - The e2e now serves `site/`, and with `E2E_BASE_URL` it runs against the
>   live site instead (the allowed hosts follow). 2/2 passed on `site/`.
> - `npm run check:live` checks the live headers against `vercel.json`, the
>   preview tags and image, the icons, caching, HTTP to HTTPS, and that
>   sources and the metafile are not served.
> - The Build workflow now runs `build:site`.
> - The Vercel project is Mia's `omni-safe-rpc-snapshot`, root directory
>   `./`; it rebuilds on every push to main. `omni-safe.vercel.app` is
>   somebody else's site. A domain Vercel calls valid can still answer
>   DEPLOYMENT_NOT_FOUND until it is attached to this project's Production.
> - On the live site: `check:live` passes every check, and the e2e 2/2 (move
>   `6c9d2471…`, close `70bdfd64…`, send `679c8cc0…`).
>
> **Plan step 8, the real-wallet run, is done (2026-12-18).** Mia used the
> live site by hand with her own Freighter: move `ee4e7d1b…`, close
> `d315c519…`, nothing left behind, then 1 XLM sent from the safe with the
> main key's paper words, `d621dc0d…`. Safe `CD3IYV6A…`. Evidence:
> `docs/evidence/wallet-run-2026-12-18.json`, which `npm run verify` reads;
> the record is in the records repo (Mia agreed to publish it: the wallet
> holds no real money).
> - **Found, and fixed on 2026-12-18:** (1) Freighter showed the new account as empty and warned it
>   couldn't pay the fee. Its v1 balance service and Horizon both had 10,000
>   XLM; its newer v2 balance service is the suspect, unconfirmed. "Got it"
>   passes the warning; `FeeWarningNote` in `screens/tx.jsx` now says so.
>   (2) The 2-minute limit came from the device's clock (Mia's was about 62 s
>   slow), and so did the verdict "expired", which a fast clock could give too
>   early, letting a second transaction be signed. Now `timeLimit()` counts
>   from RPC's latest ledger and `lookUp()` says expired only when a ledger
>   has closed past the limit. Don't bring `Date.now()` back into either.
>   (3) Body text showed in Arial in her Chrome only. Not the font files and
>   not the wallets kit; an outside style on `body` reproduces it (our rule is
>   in a CSS layer, so any unlayered one wins). `body > *` in `app.css` now
>   sets the font. Mia confirmed it in her Chrome the same day.
> - A fresh clone of the records repo has no GitHub login in this WSL: push it
>   with the same `credential.helper` as this repo's `.git/config`.
>
> **Still open:** a clean-clone run, an independent
> review, the submission, the optional video and Lumen Loop page, a license
> for the records repo (it has none; Mia's call), and the smaller gaps (paging
> past 200, muxed close, surge fees, `#[should_panic]` reasons, the four
> untested refusals listed under Coverage in the README).

Written on 2026-12-15 (Lagos time, UTC+1) when the project moved from a Claude
chat session to Claude Code. It holds everything needed to carry on without
redoing earlier work. Read this first, then AGENTS.md (commands and rules for
changes). `.claude/` and `CLAUDE.md`, mentioned below, have been local files
since 2026-12-18 and are no longer in the repo.

This file contains no private keys, passwords, tokens or other secrets. None
exist in the repo: every testnet account used so far was a throwaway made by a
script and discarded.

---

## 1. The project in one paragraph

OmniSafe moves everything in an existing Stellar account (`G...`) into a new
contract account that can only be spent from with an **ML-DSA-87** post-quantum
signature. The old wallet signs **once**. A `G...` address is the account's
Ed25519 public key, so the key guarding the money is public from day one. A
large enough quantum computer could derive the private key from it. Stellar
adds quantum-safe signers to `G...` accounts in Q1 2027. Until then, the only
way to put existing money behind a quantum-safe key is to move it into a
contract account that checks ML-DSA, which Protocol 30 (CAP-87) made possible.
The demo's centrepiece is proving that **nothing is left behind**.

- Owner: Mia (GitHub **Mhiah**), solo developer based in Lagos, Nigeria.
- Goal: finish OmniSafe to competition quality, with strong security, excellent
  UX and on-chain evidence judges can check.

---

## 2. The hackathon

**Stellar Hacks: Full Orbit**, run by the Stellar Development Foundation (SDF)
on DoraHacks. It's the last Stellar Hacks of 2026. Open theme: build anything on
Stellar using what shipped in 2026.

- Page: https://dorahacks.io/hackathon/stellar-hacks-full-orbit/detail
- Tabs: `/ideas`, `/resources`, `/rules`. The Builds tab is private (entries
  are hidden from other entrants).
- **Submissions:** opened 2026-12-14 16:00 UTC; deadline **2026-12-29 20:00 UTC**
  (21:00 Lagos). The DoraHacks countdown is the official clock. No late entries.
- Mia is registered.
- **Prizes:** $10,000 total, paid in XLM. 1st $3,000, 2nd $2,000, 3rd $1,250,
  4th $1,000, 5th $750, 6th–10th $400 each. One prize per project. Winners pass
  an ID check (Didit) within 14 days and give a Stellar address and a W-8BEN form.
- Help: Stellar Hacks Telegram https://t.me/+xbR70co9lYU1YmQx, Stellar Dev
  Discord https://discord.gg/stellardev. The team never DMs first.

### What to submit

- A public repo with full source and a clear README: what it does, who it's
  for, how to run it. Say honestly what's unfinished or mocked.
- Something that runs on Stellar testnet or mainnet, with contract IDs or
  transaction hashes judges can verify.
- Clear run instructions: setup steps, env variables (no secrets), and the one
  command that starts the demo, in a "How to run" section or AGENTS.md. A live
  link also works.
- A demo video is optional. If made, it must be wide (16:9), not phone-shaped.
- **Only work done during the submission period is scored** (the repo as it
  stood at the deadline). All commits in this repo are from 2026-12-15 onward.

### Judging (out of 100)

| Criterion | Points | Question |
| --- | --- | --- |
| Working product | 30 | Does it build, run and do what the README says? |
| Innovation | 25 | Is it new for Stellar, or a real twist on a known idea? |
| Market fit | 25 | Who is it for, and would they use it? |
| Code quality | 20 | Would another developer trust it and build on it? |

- Judges clone, build and run the project, and check on-chain references.
- Anything they can't confirm counts as not done.
- Ties go to the higher Working product score.
- Gaming the judging disqualifies the project: hidden or misleading content,
  fake on-chain evidence, several accounts.

### Network versions (from the Resources tab)

- Mainnet and testnet both run Protocol 30 "Bell".
- Stellar CLI 30.0.1, Soroban Rust SDK 30.0.0, JS SDK 17.x (17.5.0 used), Node 22.12 or later.

---

## 3. How the idea was chosen (don't repeat this work)

1. **First idea: an "OmniSafe" multi-customer vault.** One contract held many
   customers' funds, each with their own ML-DSA-87 key and a W address
   (CAP-84). Built and pushed in commit `273c55d`, then **dropped** on
   2026-12-15. By then the public GitHub had many Full Orbit entries pairing
   ML-DSA with W addresses, and Mia judged that innovation would score low:
   - BellVault (`Y1chenovo/bellvault-stellar`): admin ML-DSA treasury
   - Lattis (`cecon123/lattis`)
   - AegisPQ (`mevlanayalcin/aegispq-stellar`)
   - OrbitGuard (`dljsanz/orbitguard`)
   - Veil-30 (`zlx2/veil-30`): per-desk ML-DSA keys with W deposits, the closest match
2. **Other ideas checked and rejected:** inheritance (29 Stellar repos);
   "quantum-safe vault" and agent firewalls (crowded); millisecond-deadline
   escrow (impossible: CAP-88 keeps contract time in whole seconds); signed
   commitments (Veil-30 does them); invoice settlement (AegisPQ); browser key
   generators (Stellar's own tours do this). Mia also rejected non-quantum
   ideas: football solidarity payments, art provenance, degree certificates,
   land titles.
3. **Chosen: the migration tool.** The nearest projects:
   - QuasarPQ (`quasarpq-labs`) has an exposure checker and a WOTS+ wallet, but
     no migration.
   - The Stellar PQC Migration Toolkit (`devprom6/stellar-pqc-toolkit`, last
     updated July) stubbed its migration and never built it.
   - Nobody has built "move an existing account into an ML-DSA account".
   - The plain ML-DSA account already exists (Stellar's official example, the
     Post-quantum tour, Manatee Wallet, Crossmint v3, Lattice-Signer, Starseal,
     pq-kit, Bellwether). So the hard, visible part has to be **completeness**:
     moving everything safely.

The repo name **OmniSafe** stayed for the new idea ("all safe").

---

## 4. Repository

- GitHub: https://github.com/Mhiah/OmniSafe (public). Branch: **`main`** only.
- Commits so far, all authored by Mhiah:
  - `273c55d` first idea (the multi-customer vault, now replaced)
  - `2363277` change of direction: the safe and mover contracts
  - `5e62a28` testnet demo, client library, fee fix, deployment
  - `b497a32` dev tooling (Agent-Native skills, CLAUDE.md), JS tests, shared vectors
- License: MIT, chosen by Mia on 2026-12-16 (`LICENSE`). (On 2026-12-15 there was none yet.)

### Layout

| Path | What it is |
| --- | --- |
| `contracts/safe` | ML-DSA-87 contract account (`__check_auth`, rotation, backup change, time-locked recovery) |
| `contracts/mover` | Creates the owner's safe and moves their funds in one call |
| `scripts/lib/omnisafe.mjs` | JS client: keys, signed messages, asset list, move, spend, close |
| `scripts/demo.mjs` | One-command testnet demo (`npm run demo`) |
| `scripts/prove-facts.mjs` | Step 1 testnet checks the design rests on |
| `scripts/test/` | Offline JS tests (`npm test`) and `vectors.json` (shared with Rust) |
| `deployments/testnet.json` | Deployed contract IDs and their transactions |
| `docs/evidence/` | Saved results of testnet runs (`step1-facts.json`, `demo-latest.json`) |
| `docs/MESSAGES.md` | Exact bytes each key signs |
| `.claude/skills/` | Vendored Agent-Native visual skills (see section 9; local only now) |
| `README.md`, `AGENTS.md` | Public README, contributor guide |

---

## 5. Architecture and stack

- **Contracts:** Rust, `soroban-sdk` 30.0.0, built with `stellar contract build`
  (Stellar CLI 30.0.1). Target `wasm32v1-none`. Rust test helper: `ml-dsa`
  0.1.2 (dev only, for real keys and signatures).
- **Client:** Node.js ES modules, `@stellar/stellar-sdk` 17.5.0,
  `@noble/post-quantum` 0.8.0 (`ml_dsa87`). Talks to testnet RPC
  (`soroban-testnet.stellar.org`), Horizon (`horizon-testnet.stellar.org`) and
  Friendbot. There is no backend.
- **Web app:** not built yet. The plan is in section 11.

### Safe contract (`contracts/safe/src/lib.rs`)

- **Constructor** `(main_key, main_sig, backup_key, backup_sig, recovery_delay)`.
  Both ML-DSA-87 keys must sign `setup_message`, so a mistyped key can't lock
  the funds away. Main and backup must differ. Stores SHA-256 **fingerprints**
  of the keys, not the 2,592-byte keys themselves (cheaper rent). The full key
  travels with each signature and must match.
- **`__check_auth`** accepts only `SafeSignature { public_key, signature }`
  from the **main** key over Soroban's 32-byte signature payload, with context
  `omnisafe/v1`. A wrong key returns `Error::WrongKey` (#1); a bad signature
  traps.
- **Key changes:**
  - `rotate(new_key, new_sig)` and `change_backup(new_key, new_sig)` need the
    safe's own auth (the main key) and a signature from the new key. Both are
    instant. `rotate` also clears any pending recovery.
  - `start_recovery(new_key, new_sig, backup_key, backup_sig)`: the backup key
    and the new key both sign. It sets a `ready_at` time.
  - `cancel_recovery()` needs the main key.
  - `finish_recovery()` can be called by anyone once `ready_at` has passed.
- **Key-proof messages** are XDR of an ScVal vec:
  `[tag "omnisafe_v1", network id, safe address, action, nonce, new key fingerprint]`.
  The nonce rises with every key change. The setup message has no contract
  address (it's signed before the safe exists).
- **Views:** `state()`, `fingerprint(key)`, `rotate_message`, `backup_message`,
  `recovery_message`, `extend()`.
- **TTL:** each call extends only the safe's own instance (to 150 days, when
  it's under 30 days left), never the shared code. `extend()` extends both
  (anyone can pay).

### Mover contract (`contracts/mover/src/lib.rs`)

- **Constructor** `(safe_wasm_hash, xlm_token)`.
- **`safe_address(owner)`** predicts the owner's safe: salt = SHA-256 of the
  owner address XDR. One safe per owner.
- **`migrate(owner, main_key, main_sig, backup_key, backup_sig, recovery_delay, tokens, xlm_amount)`:**
  1. `owner.require_auth()`.
  2. Deploys the safe.
  3. Moves the full balance of each token in `tokens`, then checks its balance
     in the old account is 0, or fails with `LeftBehind`.
  4. Moves `xlm_amount` of XLM. XLM can't be listed in `tokens`
     (`XlmNotAllowedInFull`), because the old account must keep its minimum balance.
  5. Emits `Migrated` with the list of what moved.

  It's all or nothing.

### Client flow (`scripts/lib/omnisafe.mjs`, used by `demo.mjs`)

1. **`inventory(G)`** reads Horizon: XLM, classic tokens with their SAC
   contract IDs, the minimum balance, and **blockers** (open offers, liquidity
   pools, unclaimed balances, data entries, extra signers, sponsorships, liabilities).
2. **`newKey()`** makes ML-DSA-87 keys from a 32-byte seed.
3. **`planXlm`** simulates the move once and holds back the **declared** fee
   (Stellar charges the full declared fee first and refunds the unused part).
   It moves `xlm − minBalance − declaredFee − 0.01 XLM`.
4. **`migrateOp`** is the one transaction the old account signs.
5. **`spendFromSafe`** records the auth, signs the safe's auth entry with
   ML-DSA-87 through the SDK's `authorizeEntry` callback (`signatureScVal`
   form), re-simulates and submits. A separate fee payer pays; anyone can.
6. **`closeOps`** removes the empty trustlines, then `accountMerge` sends the
   last XLM to a `G...` address.
7. **The demo checks** that the old account is gone, every token is in the
   safe, and that the XLM adds up exactly (moved + fees + last XLM at close =
   what the account held).

---

## 6. Facts proven on testnet (the design rests on these)

From `scripts/prove-facts.mjs` (`docs/evidence/step1-facts.json`):

| Fact | Result | Transaction |
| --- | --- | --- |
| Can an account be closed straight into a contract address? | **No.** The format rejects it. | not sent |
| Can a token move from `G...` to a contract, and does the contract need a trustline? | It moves in full, and no trustline is needed. | `895b3eb424117ca233f8572fd323d9f9a91d606936928df02607bf7b4263da05` |
| Can all the XLM move? | **No.** The minimum balance stays (simulation error #10). | not sent |
| Can all XLM above the minimum move? | Yes. | `b3d60107abc41faf76c005515f1019d5e0a9a62cea0733cb796c83da5e49e04a` |
| Can the account then be closed into a `G...` after removing its trustline? | Yes, and the account is deleted. | `b4f099ecc19341fbaa18e5dac4aa5712edddb428c9775ba54cde7c799dd3c70d` |

Consequence: the last ~1–2 XLM (the reserve) can't go into the safe. The demo
shows it openly and sends it to a `G...` address the user picks when the old
account closes. That's the second, optional signature.

Also checked in the Stellar docs and specs:

- CAP-88 keeps the time contracts see in whole seconds.
- The SDKs, the CLI and most wallets don't create ML-DSA keys yet.
- Only the account's own authorization is post-quantum. The transaction
  envelope is still Ed25519.
- Classic G accounts get quantum-safe signers in Q1 2027.

---

## 7. Deployment and test results

### Testnet deployment (`deployments/testnet.json`)

| Item | Value |
| --- | --- |
| Mover | `CCPQWLMVDGGDO44E2N4SCQUJNB3ASZGP22SX4US2O2XJM4SZXZIPPAJ6` |
| Safe Wasm hash | `61a24c17796b49908a06b19566523b66951e9fd0da9674404ed8b00a03314b97` |
| Mover Wasm hash | `a136ba2630b23b6040e375b85e36cd6d29399630553ffdacf6018d46c72d1df2` |
| XLM token (testnet SAC) | `CDLZFC3SYJYDZT7K67VZ75HPJVIEUVNIXF47ZG2FB2RMQQVU2HHGCYSC` |
| Deployed | 2026-12-15 16:46 UTC |

The demo reuses this deployment. It redeploys if the local safe build's hash
differs, or if testnet was reset.

### `npm run demo`, last run 2026-12-15 16:48 UTC: all 10 checks passed

| Step | Result | Transaction |
| --- | --- | --- |
| Move (one signature) | 250 TUSD, 90 TEUR and 9,997.5236279 XLM moved into the safe `CAB2AQUVYYY354N2MFNO5BSGXJCGQIU26YCUJQ4WRT5YTUJIHIHS4D5M`. Fee 0.4056845 XLM, 30,992 bytes. | `03554766bc5e94effd52dc96e2e503af2cc2b7de80e1ba3f83f38bdd0aea043c` |
| Spend with the main key | 10 XLM sent. Fee 0.0026812 XLM, 8,208 bytes. | `7083d964918799f35200509e26522e3b70d681758fb75d11cef175cdee11bab7` |
| Spend with the backup key | FAILED on-chain, safe error #1 `WrongKey`. Nothing moved. | `b80ffd3cf42db109ede7a09278691848a0207166d7a035edb8514560dc1648d6` |
| Close the old account | 2 trustlines removed, account deleted, last 2.0706376 XLM sent to a `G...` | `59e9a1d7ee8bdd44f02e253f035f6af11ca1a41f3c954dee229d54c02f23b517` |
| XLM accounting | 9,997.5236279 + 0.4056845 + 2.0706376 + 0.0000300 = 9,999.9999800, exactly the starting balance | — |

Explorer: `https://stellar.expert/explorer/testnet/tx/<hash>`

### Offline tests

- `cargo test`: **23 passed** (safe 16, mover 7).
  - Safe: the main key authorizes; the backup and other keys are refused; a
    flipped bit is refused; a signature only covers its own payload; creation
    needs both keys and different keys; key changes need the safe's auth;
    rotate and change backup work; recovery waits out the delay, can be
    cancelled and can't be replayed; the cost fits; the shared message vectors match.
  - Mover: one call moves everything to the predicted address; the safe
    accepts only the main key; XLM can't be listed "in full"; a bad proof or a
    missing owner signature moves nothing; one safe per owner; the cost fits.
- `npm test`: **10 passed.** ML-DSA-87 sizes; context and message binding; a
  flipped bit fails; seeds are deterministic and random; fingerprints; network
  id; setup and rotate messages match `vectors.json` (which the Rust test also
  checks); nonce, action and safe change the bytes; amount formatting.

### Measured costs

| What | CPU instructions | Share of the 400M per-tx limit |
| --- | --- | --- |
| One ML-DSA-87 auth | 4,337,222 | 1.1% |
| Full move with 3 tokens | 10,499,353 | 2.6% |

Testnet's per-transaction size limit is 132.1 KB; the move is 31 KB.

### A bug found and fixed

The first testnet move cost **44.6 XLM**: every safe was extending the shared
safe code's TTL, and Stellar charges code rent by its in-memory size. Each safe
now extends only its own instance, and the code is extended once at deploy.
The move now costs **0.41 XLM**.

---

## 8. Outstanding work, bugs and security concerns

From the review on 2026-12-15. There are no critical findings.

### High

- **H1: Soroban-only tokens are invisible to the inventory.** `inventory()`
  reads Horizon balances (classic assets) only. A pure Soroban token held by
  the `G...` account would not be moved, and "nothing left behind" would still
  pass.
  - **Fix:** let the user add token contract IDs, and check each balance
    on-chain before and after. Narrow the README wording until then.

### Medium

- **M1: no minimum recovery delay.** Both contracts accept `recovery_delay = 0`,
  which would let the backup key take over instantly with no cancel window.
  Proposed fix: the mover enforces a minimum (a contract change, so it needs a
  redeploy). **Waiting on Mia's decision.**
- **M2: main-key theft defeats recovery.** `rotate` and `change_backup` are
  instant with the main key, so a thief can swap both keys and cancel any
  recovery. That's normal for a single-key wallet, but the README must say so.
  Option: a time-lock on `change_backup` (a contract change). **Waiting on
  Mia's decision.**
- **M3: regulated assets likely block the move (untested).** For assets that
  need the issuer's authorization, the safe may not be allowed to receive
  them, and the whole move fails (atomically, so nothing is lost).
  - **Fix:** the inventory should read the issuer flags and warn first.
- **M4: the shared safe code TTL is only ~31 days.** `extendCode` uses 535,679
  ledgers. When it expires, safes can't run until the code is restored. The
  funds are safe meanwhile.
  - **Fix:** extend further, and let the app restore archived entries.
- **M5: unknown transaction status.** `sendAndWait` treats a poll timeout as a
  failure, but the transaction may still land.
  - **Fix:** the app must look up the hash before offering a retry.
- **M6: rotate, change backup and recovery have never run on testnet from
  JavaScript.** Only the message bytes are proven, through the shared vectors.
  - **Fix:** add them to the demo.

### Low

- Inventory converts balances with JS `Number`, so balances over about
  900 million units lose precision. Use exact decimal-to-BigInt parsing.
- Offers and claimable balances are read up to 200, with no pagination.
- `scripts/lib/omnisafe.mjs` uses `node:crypto` and `Buffer`. The browser
  needs Web Crypto, `crypto.getRandomValues` and noble hashes.
- Closing into an exchange address without its memo would lose the last ~2 XLM.
  Accept `M...` muxed addresses and warn.
- Two `#[should_panic]` tests don't check why they panic.
- Inclusion fee is fixed at `BASE_FEE`; there's no surge-pricing handling.

### Checked and fine

- Key-proof messages are bound to the network, the safe, the action and the nonce.
- Spends use Soroban's nonce and expiry.
- The wrong key is refused on-chain (proven).
- Nobody else can create a safe at the owner's address.
- The move is atomic.
- Seeds are never printed.
- The setup proof is public on-chain and could be replayed into another
  person's safe, but that only gives the key holder control of the replayer's
  money. Harmless.

### Not started

- ~~**The web app.**~~ Done 2026-12-18, except the real-wallet run.
- ~~**The live link.**~~ Done 2026-12-18: `omnisafe.myacxt.site`, on Vercel.
- **A clean-clone run** the way a judge would do it.
- **An independent review.** All evidence so far comes from the builder's own
  runs, so a separate reviewer should score the project against the judging
  criteria and the top rivals.
- ~~**The license.**~~ Done 2026-12-16: MIT (`LICENSE`).
- **The optional wide-format demo video.**
- **The DoraHacks submission.**
- **Claiming a Lumen Loop page** (lumenloop.com) after building.

---

## 9. Dev tooling

- **Stellar CLI 30.0.1.** In the old cloud session it was installed from the
  official release
  (`https://github.com/stellar/stellar-cli/releases/download/v30.0.1/stellar-cli-30.0.1-x86_64-unknown-linux-gnu.tar.gz`),
  with Mia's approval. `soroban-sdk` 30 refuses to build Wasm without the
  Stellar CLI. Don't fake `STELLAR_CLI_VERSION` to get around this.
- **Network access** a fresh environment needs: `static.rust-lang.org`
  (the `wasm32v1-none` target), `soroban-testnet.stellar.org`,
  `friendbot.stellar.org`, `horizon-testnet.stellar.org`, plus crates.io,
  npm and GitHub.
- **Agent-Native skills** in `.claude/skills/`: `visualize-repo`,
  `visual-plan`, `visual-recap`. Copied from Mia's fork
  https://github.com/Mhiah/agent-native at commit `fe338f0f`, MIT license
  included. They are identical except `@agent-native/core` is pinned to
  **0.242.0**, which has no install scripts. Details and exclusions are in
  `.claude/skills/SOURCES.md`.
  - `.claude/settings.json` sets `AGENT_NATIVE_PLANS_MODE=local-files`, so
    plans stay in the repo. There are no hooks.
  - Not installed: the fork's hooks, its marketplace plugins (hosted MCP with
    auto-update), and `visual-edit`, which may be added only once the app
    exists, and only on demo-data screens.
  - Don't migrate OmniSafe into the Agent-Native framework or copy its monorepo rules.

---

## 10. Mia's instructions and preferences

Follow all of these. Most are standing preferences from earlier work.

### Working style

- **She decides what to build.** Don't tell her the "right size" or decide for
  her. Give options with risks stated plainly and let her choose.
- **Plans are ordered steps only.** No day counts, deadlines or timelines.
- **Build ideas must be new.** Nothing similar to or based on her past builds.
  When asked for hackathon ideas:
  1. Gather visible submissions, the sponsor's examples and past winners, and
     show them as taken.
  2. Drop the idea any AI would give.
  3. Start from a real problem most entrants wouldn't know.
  4. Search GitHub, DoraHacks and showcases for close matches, with links.
  5. State each idea's risk plainly.
  6. Re-check for clashes during the build.

  For this hackathon she wants the quantum feature (ML-DSA, CAP-87) to be the
  product itself, not an add-on.
- **Win on execution:**
  1. Read the closest rivals' code and beat each on at least one criterion.
  2. Solve the first hard judge question in code.
  3. Prove it at scale, with the test plan written first.
  4. Use the sponsor's tech in ways others don't.
  5. Make every claim checkable (each number links to a transaction).
  6. Add fuzz/invariant tests, a security scan, and a README that opens with
     the main result.
  7. Have a separate reviewer score it before submitting, then fix the weakest score.
- **The demo is very important.** "Nothing left behind" must be impossible to
  miss:
  - the full asset list before;
  - one signed action from the old wallet;
  - every asset arriving, with leftover XLM handled openly;
  - a rejected spend with the wrong key;
  - an automatic, logged completeness check, shown in the UI and the one-command demo.
- **Check facts; say where they come from.** Separate what was read in a
  source from your own judgment. Don't claim something exists or doesn't
  exist beyond what was searched.
- **Never claim a feature works** without a passing test or a real testnet run.
- When she pastes analysis from another AI, check it against the sources
  before agreeing.

### Repos, commits, docs

- **Commit as Mhiah** (`192190660+Mhiah@users.noreply.github.com`), never as
  Claude. No `Co-Authored-By`, no "Generated with Claude" footers, no session
  links. Check `git log --format='%an <%ae> / %cn'` before every push.
- **Push each change as it's done**, without asking. If the change is visual,
  show a preview first and push only when she says "push". Don't batch pushes
  to the end.
- **Write a full, proper README** in her usual style: explain the idea itself
  in words (don't stand a link in for the explanation) and include everything
  a README should have.
- **Describe her as a builder or developer** (solo developer based in Lagos,
  Nigeria), never as a writer.

### UI and design

- **Fonts, colours and UI** for the web app follow Jackson's UI Skills
  Collection (the PDF Mia shared on 2026-12-17), not Fine-log. Its written
  guidance only: its scripts aren't run. The rules are listed in
  `plans/web-app/plan.mdx`.
- **Before any website or UI change,** show a preview image first and wait for
  her go-ahead. Send each screen as its own image, showing the old and new
  versions side by side.
- **When she asks for a website change,** do it, then list what was done. Show
  pictures only if needed.

### Other

- **Videos:** use the wide 16:9 format, never phone-shaped. Voiceovers use the
  Eivory voice on AI33. Don't ask which voice.
- **Phone results:** when she's on her phone, give results in chat with links,
  not as spreadsheets or files she can't open.
- **New setup:** when walking her through wallet or account setup she hasn't
  done before, give one step at a time and say exactly where to click.
- **Copyable answers:** form answers she'll copy each go in their own copy box
  (code block).
- **Reference material:** she sends repos, posts and videos to study. Study
  each one and apply what helps.
- **Ajo/esusu:** don't suggest savings-circle ideas unless she raises them.
- **Secrets:** never print, log or commit seeds, secret keys, backup codes or
  `S...` keys. Testnet only.

---

## 11. Plan for the web app (agreed direction, not yet built)

- **Stack:** a static single-page app. Reuse `scripts/lib/omnisafe.mjs` after
  making it browser-safe. There is no backend.
- **Wallet:** Stellar Wallets Kit (Varial, formerly Freighter, and others).
  The wallet signs the move transaction once, and the close transaction.

Screens:

1. **Connect wallet.**
2. **Assets.** Everything held; the reserve the account must keep; blockers;
   regulated-asset warnings; "add a Soroban token" by contract ID.
3. **Keys.** Make the main and backup ML-DSA-87 keys in the browser
   (`crypto.getRandomValues`). The user saves both backups (seed as 24 words
   or an encrypted file) and confirms them before moving on.
4. **Review.** The predicted safe address, every amount, the declared fee
   versus the expected fee, the reserve that stays, the recovery delay (with a
   minimum), and the plain limits.
5. **Sign the move.** Clear progress, including the unknown-status case.
6. **Close the old account.** Choose the destination `G...` or `M...`, with a
   memo warning.
7. **Verify.** A before/after table, transaction links and the automatic
   "nothing left behind" result.
8. **Use the safe.** Balances, send (load the main key from its backup), rotate,
   change backup, start, cancel and finish recovery.

Rules:

- Keys live in memory only. Never `localStorage`, logs, analytics or a server.
- Testnet only, clearly labelled.
- Tests: client unit tests, plus browser end-to-end tests on testnet using a
  clearly labelled testnet-only signer (wallet extensions can't run in CI).
- Show previews of each screen, old and new, and push only on "push".
- Host on Vercel at `omnisafe.myacxt.site`.

---

## 12. Exact next steps

1. **Get Mia's decision** on M1 (a minimum recovery delay in the mover) and M2
   (a time-lock on `change_backup`). Both change contracts and need a
   redeploy. Ask; don't assume.
2. **Set up the environment.** Install Rust with `wasm32v1-none`, Stellar CLI
   30.0.1 and Node 22.12 or later, then run `npm install`.
3. **Run the baseline** and confirm it matches section 7:
   ```bash
   stellar contract build
   cargo test       # 23 pass
   npm test         # 10 pass
   npm run demo     # testnet; 10/10 checks
   ```
4. **Make the client fixes:** exact decimal parsing; pagination; user-added
   Soroban token IDs checked on-chain; issuer-flag checks; the unknown-status
   handling; a longer code TTL; muxed close destinations. Add a test for each.
5. **Add rotate, change backup and the full recovery** (start, then wait out
   the 60-second demo delay, then finish; plus cancel) to `npm run demo`, with
   their transaction hashes.
6. **Make the client browser-safe** (Web Crypto, no `node:crypto` or `Buffer`
   dependence), and keep `npm test` green.
7. **Build the web app** (section 11), screen by screen, with previews before each push.
8. **Deploy the live link,** do a clean-clone run, and update the README with
   the final evidence. (License: done, MIT.)
9. **Get an independent review** against the judging criteria and the top
   rivals, then fix the weakest score.
10. **Submit on DoraHacks** before 2026-12-29 20:00 UTC. Optional: the wide
    demo video and the Lumen Loop page.
