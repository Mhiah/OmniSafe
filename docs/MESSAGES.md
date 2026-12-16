# What each key signs

Every OmniSafe signature is ML-DSA-87 (FIPS 204, pure ML-DSA, not the
pre-hashed variant). This page defines the exact bytes, so any wallet or tool
can sign for an OmniSafe safe.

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

## Spending: `__check_auth`

For every authorization the safe gives, the main key signs Soroban's 32-byte
`signature_payload` (the hash of the authorization entry, which already binds
the network, a nonce, an expiry ledger and the exact calls). The signature
value in the authorization entry is an `SCV_MAP` with two fields:

| Key | Value |
| --- | --- |
| `public_key` | `SCV_BYTES`, the 2,592-byte main public key |
| `signature` | `SCV_BYTES`, the 4,627-byte signature |

## Key proofs

Key changes are proven by signing the XDR encoding of one `ScVal` of type
`SCV_VEC`.

### Setup (both keys, when the safe is created)

| # | Field | ScVal type |
| --- | --- | --- |
| 1 | Tag `omnisafe_v1` | `SCV_SYMBOL` |
| 2 | Network id (SHA-256 of the network passphrase) | `SCV_BYTES` (32) |
| 3 | `setup` | `SCV_SYMBOL` |
| 4 | Main key fingerprint | `SCV_BYTES` (32) |
| 5 | Backup key fingerprint | `SCV_BYTES` (32) |
| 6 | Recovery delay (seconds) | `SCV_U64` |

It names no contract address, so the keys can sign before the safe exists.

### Rotate, backup change, recovery

| # | Field | ScVal type |
| --- | --- | --- |
| 1 | Tag `omnisafe_v1` | `SCV_SYMBOL` |
| 2 | Network id | `SCV_BYTES` (32) |
| 3 | The safe | `SCV_ADDRESS` |
| 4 | Action (see below) | `SCV_SYMBOL` |
| 5 | The safe's current nonce | `SCV_U64` |
| 6 | Key fingerprint (see below) | `SCV_BYTES` (32) |

| Action | Field 6 | Signed by | Takes effect |
| --- | --- | --- | --- |
| `rotate` | the new main key | the new main key (the call itself is authorized by the current main key) | at once |
| `start_backup_change` | the new backup key | the new backup key (the call is authorized by the main key) | after the recovery delay, with `finish_backup_change` |
| `cancel_backup_change` | the pending backup key being cancelled | the current backup key | at once |
| `start_recovery` | the new main key | the backup key and the new main key | after the recovery delay, with `finish_recovery` |

Every key change, including a cancel or a finish, moves the nonce on, so a
signed message works once. The safe returns the exact bytes from
`rotate_message`, `backup_message`, `cancel_backup_message` and
`recovery_message`, so a client can check it builds them the same way.
`scripts/test/vectors.json` holds fixed vectors for `setup`, `rotate`,
`start_backup_change` and `cancel_backup_change`, checked by both the Rust and
the JavaScript tests.
