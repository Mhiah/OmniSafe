# Results on testnet

Every row here is a real testnet transaction. The short version is in the
[README](../README.md); [VERIFY.md](VERIFY.md) shows how to recheck it all.

- [The demo run](#the-demo-run)
- [The web app with a real wallet](#the-web-app-with-a-real-wallet)
- [Migration records](#migration-records)
- [Tokens that need the issuer's approval](#tokens-that-need-the-issuers-approval)
- [Proven on testnet before building](#proven-on-testnet-before-building)

## The demo run

One run of `npm run demo` on 2026-12-17, on the contracts from release
[v0.1.0](https://github.com/Mhiah/OmniSafe/releases/tag/v0.1.0), which GitHub
built from this repo and attested ([Verified build](VERIFY.md#verified-build)). Every
row is a real testnet transaction.

The old account held XLM, two classic tokens (TUSD, TEUR) and **DSOR, a token
that lives only on Soroban**. Horizon's balance list for the account shows
TUSD and TEUR only; DSOR is found by reading its contract.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | The account holding 9,999.99998 XLM, 250 TUSD, 90 TEUR and 1,234.5678901 DSOR signed **once**. Before signing, OmniSafe checked that the signature authorizes only `migrate` and four full transfers into the safe. The mover created the safe and moved all of the TUSD, TEUR and DSOR and 9,997.12 XLM into it. Fee 0.76 XLM. | [82caf0…](https://stellar.expert/explorer/testnet/tx/82caf0ec8cb4bbc19c0794ba0d85ca457c5c704f3f9933c3005a53805be6dcd1) |
| Spend with the main key | The safe sent 10 XLM, authorized by an ML-DSA-87 signature. Fee 0.0027 XLM. | [a7c089…](https://stellar.expert/explorer/testnet/tx/a7c089dca230ef4d838e7f65e1f0574e5a08b9e4a5f319e1ff0ed0618b9f87bd) |
| Spend with any other key | Refused on-chain by the safe's own `WrongKey` error (#1). Nothing moved. | [4755dc…](https://stellar.expert/explorer/testnet/tx/4755dc8b8fef88b789849a34185fe2c749a009ca56708dcd95dabc8df2c40f9b) |
| Close the old account | Its 2 empty trustlines were removed and the account was deleted. Its last 2.12 XLM went to a `G...` address. | [6ea775…](https://stellar.expert/explorer/testnet/tx/6ea775a4c197b7b8b7732cc3f8de32de048bd5bdbf2760b6cb280486bf7e6a86) |

**Nothing left behind:**

- The old account no longer exists, so it holds no XLM and no classic tokens.
- DSOR, read from its contract after the close, is 0.0000000 at the old address.
  Closing an account doesn't remove Soroban balances, so this is checked, not assumed.
- Every XLM is accounted for: 9,997.1204438 moved + 0.7563251 move fee +
  2.1231811 sent at close + 0.0000300 close fee = 9,999.9999800, exactly what
  the account held.

The DSOR token used in this run is
[`CBRPU2SC…C47Y67`](https://stellar.expert/explorer/testnet/contract/CBRPU2SC564CINCNFBNG7VYFCUFRYOKDGA5I52IXYYQ6D3NSYNC47Y67)
(deployed in [f439b4…](https://stellar.expert/explorer/testnet/tx/f439b4e93f5513e6c88d751cf02522d8d92c11e4b0132eb40e77412d251da3bb),
minted to the old account in [0ffd11…](https://stellar.expert/explorer/testnet/tx/0ffd1197938393553fed492300a5d463e28290cf5e92eccb99521ee98bffffc2)).

**Key changes on the same safe**, in the same run. The demo uses a 60-second
waiting period so it can finish in one run; a real owner would choose days.

| Step | What happened | Transaction |
| --- | --- | --- |
| Rotate the main key | Took effect at once. Approved by the old main key, signed by the new one. | [a736f0…](https://stellar.expert/explorer/testnet/tx/a736f0d062ae28525024792b672d362047f0909685e556390f7bc29d79b25b6c) |
| Main key starts a backup change | Nothing changed yet: the backup key stays until the wait is over. | [9b7d40…](https://stellar.expert/explorer/testnet/tx/9b7d40409b800f29a075f14ae80153d3ddf19b917620604b461d912733e58d09) |
| Backup key cancels it | The change it didn't start is gone; the backup key is unchanged. | [b96d89…](https://stellar.expert/explorer/testnet/tx/b96d89a0c0bad04882ba35e50438c82201c2269a0da5edd380bb09bbc760e420) |
| Backup key starts a recovery | Waits before it can take effect. | [c3a174…](https://stellar.expert/explorer/testnet/tx/c3a174abb30a5096c9824e6d6691e26403615c9770c4dae75377f1eb34f703de) |
| Main key cancels it | The main key is unchanged. | [9fc4a1…](https://stellar.expert/explorer/testnet/tx/9fc4a1280212a70b4195e50f6de97ade6d69939e3def041be95371d727f8b03e) |
| A wanted backup change | Started by the main key, then finished by anyone after the wait. | [b0acc1…](https://stellar.expert/explorer/testnet/tx/b0acc1a810f4175d59118d340045f901803fcdb94270da3fa7dfdb9bf74d463d), [84507d…](https://stellar.expert/explorer/testnet/tx/84507db63148f06fc23d9415999bbebafcccf8c03b9c0e7d425e448d664e2c89) |
| Recovery of a lost main key | Started by the new backup key and a new main key, finished after the wait. | [1cc204…](https://stellar.expert/explorer/testnet/tx/1cc2041e045c8028cdd9ce89a715889e282790682a955c5aa1d4e13db05f9555), [44727d…](https://stellar.expert/explorer/testnet/tx/44727dbe90a1a2729403c8737d5821e7562dc4d492a90d828ae92b6a065d9237) |
| Spend with the recovered key | Accepted: 1 XLM sent. | [2dffc1…](https://stellar.expert/explorer/testnet/tx/2dffc17bb11ab62035de9f51b7a051e46c33a299095bdbe362e1d12a205b2bf3) |
| Spend with the replaced main key | Refused on-chain with `WrongKey` (#1). | [564311…](https://stellar.expert/explorer/testnet/tx/564311b7e3992ee6971ca597e2f7ba49b82424c7c67211bf7a35f356c18a0370) |

The demo runs its checks itself (24 in this run), exits with an error if any
fails, and saves every result and hash. This run's file is
[`docs/evidence/demo-2026-12-17T15-16.json`](evidence/demo-2026-12-17T15-16.json).
Earlier runs, on the contracts deployed before v0.1.0, are kept beside it in
`docs/evidence/`.

## The web app with a real wallet

On 2026-12-18 the builder used the [live site](https://omnisafe.myacxt.site)
by hand, start to finish, with their own Freighter wallet on testnet: a fresh
account of 10,000 XLM, both keys' 24 words written on paper.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | Freighter signed once, and 9,998.2444065 XLM moved into a new safe, [`CD3IYV6A…`](https://stellar.expert/explorer/testnet/contract/CD3IYV6A4GD2T4OS77WRSMYQ53GBJ7Q3CZGLG2CTJDI3X7GSEQZN7FV2). Fee 0.6483904 XLM. | [ee4e7d…](https://stellar.expert/explorer/testnet/tx/ee4e7d1ba7d6ce7cfb960a3b8817805b527106eaa9a969c56a9e185cad75bbc2) |
| Close | The old account was deleted, and its last 1.1071931 XLM went to another account in the same wallet. | [d315c5…](https://stellar.expert/explorer/testnet/tx/d315c5194c944bbd7fb0ff3b1fc0a60f6f782a2d7dd11142505fe98148576b9f) |
| Check | The page read testnet again and found nothing left behind: moved, sent and fees add up to exactly 10,000 XLM. | [record](https://github.com/Mhiah/omnisafe-records/blob/main/records/2026-12/2026-12-18T19-11-22Z-CD3IYV6A.json) |
| Send | 1 XLM left the safe, approved by the main key typed back in from paper. Freighter signed only to pay the 0.0026876 XLM fee. | [d621dc…](https://stellar.expert/explorer/testnet/tx/d621dc0d905e39f57e655418203148b927ce1c5ff457324f89f5153ff0e52273) |

It held XLM only; the demo run covers other tokens. The run also showed
three problems our tests had not, kept in
[`docs/evidence/wallet-run-2026-12-18.json`](evidence/wallet-run-2026-12-18.json)
and dealt with since:

- **Freighter showed the new account as empty** and warned "INSUFFICIENT FUNDS
  FOR FEE", while testnet held 10,000 XLM for it. That is Freighter's to fix,
  and its cause isn't confirmed. The page now explains that one warning while
  the wallet is asked to sign, and says to refuse on any other.
- **The computer's clock was a minute slow**, which halved the 2 minutes to
  sign. Looking into it showed something worse: a fast clock could have called
  a transaction expired while it could still land. Testnet's ledger times now
  decide both. With the clock set 64 seconds slow and 10 minutes fast, real
  transactions went through on testnet
  ([146d83…](https://stellar.expert/explorer/testnet/tx/146d83e47906e59ae943fbbceab1cfbca1db19063c3a58eca85badf45c8309cb),
  [12dcab…](https://stellar.expert/explorer/testnet/tx/12dcabbb28b9032c5de898eb117d1087b98364c611f8eab6fb70c42a725e45dd)).
- **The page's sentences were not in their own font.** Something outside the
  page, probably a browser extension, seems to have set one. The page now
  keeps its font when that happens, which the browser test checks, and it now
  shows correctly on that computer.

### Closing after a reload

On 2026-12-22 the builder did it again with a new Freighter account on testnet,
and reloaded the page after signing the move. A reload clears everything the
page knew, so it had to read the move back from testnet.

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | Freighter signed once, and 9,785.4489552 XLM moved into a new safe, [`CAGA2VYF…`](https://stellar.expert/explorer/testnet/contract/CAGA2VYFRTC7F5BZUKPWGADFOKJY2R7RVTZWGO2YCVGGVMSICZSH72QY). Fee 185.6879133 XLM ([why so high](BENCHMARKS.md#why-the-fees-are-so-high)). | [4f835b…](https://stellar.expert/explorer/testnet/tx/4f835b4914a0dd4afe6fd67bfbee5482c949e1793e4d31aef23151a5bbe70628) |
| Reload | Connected again, the page said the account had already moved and offered only to close it. | |
| Close | The old account was deleted, and its last 28.8631215 XLM went to another testnet account. | [327941…](https://stellar.expert/explorer/testnet/tx/3279412580fd1765ebcd2166debb1b9e06d88f0025b8b91ab0a96d2550e20842) |
| Check | The page found nothing left behind: moved, sent and fees add up to exactly 10,000 XLM. The Rust checker agreed on all 20 of its checks. | [evidence](evidence/wallet-run-2026-12-22.json) |

It held XLM only.

## Migration records

Every demo migration also writes a **migration record**, and
`npm run demo:publish` pushes it to the data-only repo
[**Mhiah/omnisafe-records**](https://github.com/Mhiah/omnisafe-records),
whose README lists every record. One record per move, in JSON
(`omnisafe-migration-record/1`, built by `scripts/lib/record.mjs`):

- **What the old account held**, each asset by code, kind (classic or Soroban
  only) and contract, in exact integer units.
- **Where each asset is after the move:** the amount in the safe, read on-chain
  right after the move, and the amount left at the old address, read on-chain
  after the account was closed.
- **The XLM, to the stroop:** moved, fees, and the last XLM sent at close.
- **The move and close transactions**, with stellar.expert links.
- **`nothingLeftBehind.pass`**, true only if the old account is closed, every
  asset is in the safe in full with none left, and every XLM is accounted for;
  and every check of the run.
- **Where it came from:** the mover, the Wasm hashes, the release (v0.1.0),
  and the OmniSafe commit, with `dirty: true` if `contracts/` or `scripts/` had
  uncommitted changes when it ran.

Anyone can check a record against the chain with
`omnisafe verify-record` ([Rust SDK and command line](VERIFY.md#rust-sdk-and-command-line)).

A record holds public data only: addresses, amounts and transaction hashes,
never a key. For example
[`CBIM75RR…` on 2026-12-17](https://github.com/Mhiah/omnisafe-records/blob/main/records/2026-12/2026-12-17T17-11-48Z-CBIM75RR.json):
nothing left behind, 24 of 24 checks, run from commit `71db86e` with
`dirty: false`. The first record,
[`CDG23MUM…`](https://github.com/Mhiah/omnisafe-records/blob/main/records/2026-12/2026-12-17T16-09-03Z-CDG23MUM.json),
also passed, but ran while the record code itself was not yet committed, so it
says `dirty: true`.

The web app offers the same record to download after a move. It names the
web app as its source instead of a commit. The one from the
[real-wallet run](#the-web-app-with-a-real-wallet) is
[`CD3IYV6A…`](https://github.com/Mhiah/omnisafe-records/blob/main/records/2026-12/2026-12-18T19-11-22Z-CD3IYV6A.json).

## Tokens that need the issuer's approval

Some classic tokens, often regulated ones such as stablecoins, can only be
held by addresses their issuer has approved (the issuer's "authorization
required" setting). The new safe is a new address, so the issuer has to
approve it too. We tested what happens on testnet
(`scripts/prove-issuer-approval.mjs`, run on 2026-12-17 against the v0.1.0
mover, results in
[`docs/evidence/issuer-approval.json`](evidence/issuer-approval.json)),
with a token RUSD that needs approval:

| Case | What happened | Transaction |
| --- | --- | --- |
| The client checks before signing, with the safe not yet approved | It stops and says: "RUSD needs its issuer (G…) to approve your safe address C… before the move. Nothing is sent until then." | none needed |
| The move sent anyway | Refused in simulation by the token itself (error #11, `BalanceDeauthorizedError` in Stellar's token contract), so nothing was sent. The owner still had all of the RUSD and XLM. | none, nothing sent |
| The issuer approves the safe's address, **before the safe exists** | Works, because the address is known in advance. The client then finds nothing in the way. | [3ca7bd…](https://stellar.expert/explorer/testnet/tx/3ca7bd27d493afdebf466300ffcfa38a167971811e3e71c0b10255aefbce9285) |
| The same move after approval | All 100 RUSD moved into the safe, 0 left. | [0cfd69…](https://stellar.expert/explorer/testnet/tx/0cfd69dbd306c3a02bd9ad3d24e5b1d09c9abcff6926b679ed1b2903a16f1760) |
| The safe spends it | 1 RUSD sent to another approved holder. | [43fd4c…](https://stellar.expert/explorer/testnet/tx/43fd4cee7b1b58f4ff34747cf2e2684bee017b18f063620a9f245c2501aeb275) |

So before signing, OmniSafe asks every classic token whether it accepts the
safe as a holder, and it stops if the answer is no. It also stops if the
issuer has frozen the old account's holding, because that can't be sent. If
the issuer can take a token back (clawback), OmniSafe warns that the issuer
keeps that power over the safe's balance too, but this doesn't stop the move.
The main demo runs the same check for TUSD and TEUR, which need no approval.

## A swap from the safe

After the move, can the safe be used with another app? On 2026-12-29
`node scripts/prove-swap.mjs` tried it on testnet with
[Soroswap](https://github.com/soroswap/core), an exchange we didn't write. The
safe's contract is the released one, unchanged. All 7 checks passed
([saved run](evidence/safe-swap.json)):

| Step | What happened | Transaction |
| --- | --- | --- |
| Move | An old account's XLM moved into a new safe. | [37f84c…](https://stellar.expert/explorer/testnet/tx/37f84ce0353b04753062154bbbfa8b724dc46fcca46a3026857a100b65896905) |
| Close | The old account was closed, so its key can't have helped with the rest. | [946c30…](https://stellar.expert/explorer/testnet/tx/946c306bf8b42d3a38ed7ab286cedae6f4fc1682948870dbcf9dc8e9db0c1f3e) |
| Swap | The main key signed once. Exactly 10 XLM left the safe and 3.7085487 USDC arrived. | [919f9b…](https://stellar.expert/explorer/testnet/tx/919f9b27413863dfbf9277c5e5fabd25c9d8bcef38d7514abfbc09b801483ce7) |
| Send | The safe sent 1 USDC of it to another account. | [3421fd…](https://stellar.expert/explorer/testnet/tx/3421fdd51c6f36515a07c7e2041ce9812128d29288a8711e3028570aa1e337a1) |

An exchange takes what you sell with a transfer of its own, so the one
signature covers two calls: the swap and that payment. The client signs only if
the exchange asks for exactly those two, with the amount, the pool, the least
to accept and the deadline it was given. Without that instruction it refused to
sign the same swap. An exchange that turned bad could take the amount being
sold and nothing more.

**What this doesn't show:** the web app has no swap. No other exchange or app
was tried. This was not done on mainnet.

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
