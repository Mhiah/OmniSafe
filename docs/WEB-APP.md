# The web app

Live at [omnisafe.myacxt.site](https://omnisafe.myacxt.site), on testnet. Two
static pages with no server of their own:

- **The landing page**, at `/` ([`web/index.html`](../web/index.html)), explains
  what OmniSafe does, what the safe is and what it is built from, shows a real
  move with pictures of the app taken during it, and lists the proof and the
  limits. It is plain HTML and CSS. It runs no
  scripts at all, and its own Content-Security-Policy allows none.
- **The app**, at `/app/` ([`web/app/index.html`](../web/app/index.html)), makes
  the move. React, Radix and Tailwind, built by esbuild. Keys exist only here.

The plan and design decisions are in
[`plans/web-app/plan.mdx`](../plans/web-app/plan.mdx).

- [The screens](#the-screens)
- [Run it locally](#run-it-locally)
- [After a reload](#after-a-reload)
- [Browser tests on testnet](#browser-tests-on-testnet)
- [The page's security](#the-pages-security)
- [The live site](#the-live-site)

## The screens

| Screen | What it does | On testnet |
| --- | --- | --- |
| 1. Connect | A Freighter wallet, a test account that needs no wallet, or opening a safe that already exists. | |
| 2. What your account holds | Every asset, with what would stop a move. An account that already moved is recognised and can be closed. | |
| 3. Make and save your keys | Two keys of 24 words each, hidden until asked for, gone from the page once written down, and checked by typing three back. | |
| 4. Review the move | The account read again, the safe's address, every amount, the most the fee can be and the recovery delay, then a confirm dialog. | |
| 5. Sign the move | What the signature allows is checked first, then one signature. With no answer yet, the page keeps asking about that same transaction and never asks for a second. | [130e9a…](https://stellar.expert/explorer/testnet/tx/130e9a56a0d1669417c03ec2c90dc30234dc1ceb2e5aaed054797d329c143ecf) moved 9,998.3140888 XLM |
| 6. Close the old account | Its empty trustlines are removed and its last XLM is sent to an address that is checked first, in one transaction. | [bb5ab6…](https://stellar.expert/explorer/testnet/tx/bb5ab6992eb68897952a770117f5a027f003997b215fdc035e796addb9857e2a) |
| 7. Nothing left behind | The old address and the safe read back from testnet, every asset before and after, every XLM accounted for, and the migration record to download. | [b3c022…](https://stellar.expert/explorer/testnet/tx/b3c02292d09fcc16e9cbe5968359c45ed698dd4ae843bf5171efd92e5582af2e) moved, [f706d7…](https://stellar.expert/explorer/testnet/tx/f706d702c4ba98def818a4b40f29cc2331e8d7ccbec8dcd8617c4e7ae3f7aaa4) closed: 9,998.3131750 in the safe, 0.5885917 and 0.0000100 in fees and 1.0982233 sent back make exactly 10,000 XLM |
| 8. Your safe | What it holds, and sending from it. The main key is loaded from its 24 words for that one send, checked against the safe, then wiped. | [c0e084…](https://stellar.expert/explorer/testnet/tx/c0e084fe5cd6a5a66e2a39798638d4283cd236ac92fee9aedf562e756af6c82f) sent 10 XLM; the backup key's words were refused before signing |
| 8. Replace the main key | A new main key, saved as on screen 3, then approved by the current one. | [d008c2…](https://stellar.expert/explorer/testnet/tx/d008c206bd8f3eebd52dea476f7f134b8aafa1643cb76112a476b145f2e0fcdd); then the old key's words were refused and the new key's sent 1 XLM in [3f6f01…](https://stellar.expert/explorer/testnet/tx/3f6f01bac52f667f6b8b583f8c19dc6c8079b7436582c783db657b05f93e45d2) |
| 8. Change the backup key | Started by the main key, waits out the recovery delay, and can be stopped by the current backup key. Finishing needs no key. | [5907eb…](https://stellar.expert/explorer/testnet/tx/5907eb35b35d6a6a978a3cee509e49fd6bcc6f3152cebb08118eed5b95ac3921) finished one, after another was stopped |
| 8. Recover | Started by the backup key, waits out the same delay, and can be stopped by the main key. | [fb884c…](https://stellar.expert/explorer/testnet/tx/fb884cb4fe000d039e3d470ba5093413dd0d7073a278eb915c7fb22b2e9731f9) finished one; then the lost key's words were refused and the recovered key's sent 1 XLM in [8c6741…](https://stellar.expert/explorer/testnet/tx/8c6741ed9b97bc7c4bb5e56fbaeec170aabc59556e8e8ea92151b3fa61d54f53) |

These runs were made with test accounts as each screen was built. The recovery
runs used the 60-second demo delay.

Waits are counted on testnet's clock, read from its latest ledger, since a
device's clock can be off (the one used in testing ran 64 seconds behind).

**Why starting a key change costs more.** Starting a backup change or a recovery cost 0.09 to 0.1 XLM in fees in these runs,
about 17 times a main key replacement. Almost all of it is rent (0.093 XLM
of the 0.099 for a backup change, from the fee breakdown testnet's RPC
gives). Starting a change adds the waiting key's fingerprint and its time to
the safe's record, about 76 bytes, and every call keeps that record alive
for 150 days, so 150 days of rent on the new bytes is paid at once.
Replacing the main key leaves the record the same size, and stopping or
finishing a change makes it smaller (no rent is refunded), so those cost
little. Avoiding it would need a contract change, which is out of scope for
v0.1.0.

## Run it locally

```bash
npm run dev:web          # builds web/dist and serves http://127.0.0.1:8790, on testnet
```

## After a reload

The page stores nothing, so everything it needs after a reload is read back
from testnet.

- **An existing safe** can be opened again, on any computer, from its own
  address or the old account's, and used as before, including finishing a
  recovery that was waiting. Opened by its own address more than about a week
  after the move, it lists only XLM until its other tokens are added by
  contract ID; the old account's address finds them all.
- **An account that moved but was never closed** can be connected again and
  closed, with the same check that nothing was left behind. What the move was
  signed for is read back from its own transaction. This was done
  with a real Freighter wallet on 2026-12-22
  ([result](RESULTS.md#closing-after-a-reload)), and a browser test repeats it
  with a stand-in wallet.
- **The page's own test account** can't be closed after a reload: its key was
  only ever in the page.

## Browser tests on testnet

An end-to-end test drives the built page in a real browser (Playwright
1.66.0, headless Chromium, a phone-sized window) through the whole journey
on testnet with the page's own test account
([`web/e2e/journey.spec.mjs`](../web/e2e/journey.spec.mjs)), which holds XLM,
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

A third test ([`web/e2e/interrupted.spec.mjs`](../web/e2e/interrupted.spec.mjs))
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

Two more ([`web/e2e/high-fees.spec.mjs`](../web/e2e/high-fees.spec.mjs)) tell the
page that testnet storage costs far more than it does, while everything it sends
is real. The test account gets more test XLM, and a move that could cost more
than a transaction can declare goes through and leaves nothing behind. With a
wallet, the same fee is explained before anything is signed
([why](BENCHMARKS.md#keeping-it-working-if-fees-rise)).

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
npm run e2e:web          # 3 to 5 minutes
```

## The page's security

The app runs in one static page, with the keys in its memory, so
everything that page loads runs next to them. What it may do:

- **Content-Security-Policy.** Scripts come only from the site itself:
  no inline scripts, no eval, nothing from another host. The page may
  contact only the testnet RPC, Horizon and Friendbot. Fonts are served by
  the site. Inline styles are allowed, because the wallets kit writes its
  styles at run time and the dialog sets some on the page. The same policy
  is in [`web/app/index.html`](../web/app/index.html) and in
  [`vercel.json`](../vercel.json). The live site's header also forbids framing
  and plain HTTP, and sends HSTS, `nosniff`, no referrer, and camera,
  microphone, location, payment and USB off. `npm test` checks the two
  policies agree and stay this strict.
- **What is in the bundle.** Every package the page loads is listed in
  [`web/bundle-packages.json`](../web/bundle-packages.json) with the reason it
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

## The live site

The web app is a static site hosted on Vercel, live at
[omnisafe.myacxt.site](https://omnisafe.myacxt.site) since 2026-12-18.
[`vercel.json`](../vercel.json) tells Vercel to run `npm ci` and
`npm run build:site`, which builds the page and puts together `site/`: the
two pages, their built files, pictures and icons, and the link-preview image, and nothing
else (no sources, no tests, no esbuild metafile). Fonts and the split-off
wallet code have a content hash in their file names, so they are cached
for good; the page and `main.js` are not.

The logo, two linked frames in black and green, is the browser tab and
home-screen icon, and, without its white square ([`web/logo.svg`](../web/logo.svg)),
it stands in front of the name, in capitals, in both headers. It is
drawn once, in [`web/brand/logo.js`](../web/brand/logo.js), and
`node web/brand/make-images.mjs` makes the icons from it
([`web/favicon.svg`](../web/favicon.svg), with heavier lines so it reads at
16 pixels, and [`web/apple-touch-icon.png`](../web/apple-touch-icon.png)),
as well as the link-preview image ([`web/og.png`](../web/og.png),
1200 × 630). They are committed, and tests fail if the tab icon stops
matching the logo or a logo appears on the website.

Two checks run against the live site:

```bash
npm run check:live                                   # headers, preview tags and image, icons, caching, HTTPS, nothing extra served
E2E_BASE_URL=https://omnisafe.myacxt.site npm run e2e:web   # the same browser tests, on the live site
```

The first checks passed on 2026-12-18, and both passed again on 2026-12-21. The
first journey on the live site made a
[move](https://stellar.expert/explorer/testnet/tx/6c9d2471416f01eaccad5bb4f8e048fc6dc7d5a2fb12b3850e102bafd6780609),
a [close](https://stellar.expert/explorer/testnet/tx/70bdfd64ec55b8e8c04211ebca7ff9f81830e68b45c1b8b0eddc722823c4f2aa)
and a [send from the safe](https://stellar.expert/explorer/testnet/tx/679c8cc04a2415d66d3507c606e1a09f841c7b8ccc5781dd1a0a14f0ffa7b141),
with the page's own test account.
