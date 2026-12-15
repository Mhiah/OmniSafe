# What each key signs

Every OmniSafe action is authorized by an ML-DSA-87 signature (FIPS 204, pure
ML-DSA, not the pre-hashed variant). This page defines the exact bytes, so any
wallet or tool can sign for an OmniSafe vault.

## Parameters

| Item | Value |
| --- | --- |
| Scheme | ML-DSA-87 |
| Public key | 2,592 bytes, FIPS 204 encoding |
| Signature | 4,627 bytes, FIPS 204 encoding |
| Context string | `omnisafe/v1` (11 ASCII bytes) |
| Key fingerprint | SHA-256 of the 2,592-byte public key |

Signatures made with any other context, including the empty context used by
Stellar's ML-DSA Account example, do not verify against OmniSafe.

## Message layout

The message is the XDR encoding of one `ScVal` of type `SCV_VEC` holding, in order:

| # | Field | ScVal type |
| --- | --- | --- |
| 1 | Tag `omnisafe_v1` | `SCV_SYMBOL` |
| 2 | Network id (SHA-256 of the network passphrase) | `SCV_BYTES` (32) |
| 3 | The vault contract | `SCV_ADDRESS` |
| 4 | Action name | `SCV_SYMBOL` |
| 5 | Customer id | `SCV_U64` |
| 6 | Nonce (the customer's current nonce) | `SCV_U64` |
| 7 | Expires (ledger time, seconds) | `SCV_U64` |
| 8+ | Action payload | see below |

Fields 2 and 3 tie a signature to one network and one vault. Field 6 makes
each signature usable once. Field 7 stops a signature being held back and used
later.

## Actions

| Action | Signed by | Fields 5–7 | Payload |
| --- | --- | --- | --- |
| `register` | main key and backup key | 0, 0, 0 | main fingerprint (`SCV_BYTES` 32), backup fingerprint (`SCV_BYTES` 32) |
| `withdraw` | main key | id, nonce, expires | destination (`SCV_ADDRESS`, may be muxed: `M...` or `W...`), amount (`SCV_I128`) |
| `rotate` | current main key and new key | id, nonce, expires | new key fingerprint (`SCV_BYTES` 32) |
| `start_recovery` | backup key and new key | id, nonce, expires | new key fingerprint (`SCV_BYTES` 32) |
| `cancel_recovery` | main key | id, nonce, expires | none |

## Reading the bytes from the contract

The vault also returns each message from read-only functions
(`register_message`, `withdraw_message`, `rotate_message`, `recovery_message`,
`cancel_message`). A client that simulates one of these gets the exact bytes
to sign. Building them locally and comparing with the contract's answer is a
good check that a client matches this spec.
