# Cryptographic inventory mapped to FINMA Guidance 05/2026

> **Disclaimer.** QoreScan output is an inventory aid. It is not a certification, an audit or a legal opinion, and it does not establish conformity with any regulation or standard. The mapping below shows where the inventory can serve as input; whether an organisation meets a requirement depends on facts outside the scan and is for the organisation and its advisers to assess.

| | |
|---|---|
| CBOM | `urn:uuid:78bf930d-cc1b-5aca-9f5a-a23a0d5df3b1` |
| Generated | 2026-11-29T12:28:02Z by qorescan 0.1.0 |
| Chain | `qorechain-diana` |
| Scanned | chain, solidity |

## Framework mapping

| FINMA 05/2026 | Expectation (paraphrased) | What this inventory provides | Status |
|---|---|---|---|
| 3.1 Strategy and roadmap | Strategy adopted by the board, implementation plan with milestones; PQC roadmap by mid-2027 at the latest. | Nothing: organisational measure. | _To be completed._ |
| 3.2 Risk analysis and inventory | Inventory of the cryptographic methods of all ICT systems, including distributed ledger technology, covering transport, stored data, signatures, key management and authentication; identify quantum-vulnerable algorithms. | CBOM with 5 algorithms (2 quantum-vulnerable, 2 post-quantum, 0 hybrid), 0 protocols, 0 certificates, 11 key records. | Input for the scanned scope; other systems and stored data _to be completed._ |
| 3.3 Critical data | Identify data needing long-term protection; consider harvest-now-decrypt-later; hybrid schemes in the short to medium term. | No transport was scanned. | Data classification _to be completed._ |
| 3.4 Crypto-agility | Ability to replace algorithms without major architecture changes, as a requirement for systems procured or developed. | Scanned evidence: native-lane hybrid signature mode required; algorithm migration dual-signature period of 1000000 blocks (module parameter). | Evidence listed; assessment _to be completed._ |
| 3.5 External service providers | Plan the migration with providers; make crypto-agility a prerequisite in new outsourcing arrangements. | Scanned TLS endpoints and certificate issuers below; see the vendor questionnaire template (`qorescan template questionnaire`). | _To be completed._ |

## Summary

| Classification | Algorithms |
|---|---|
| post-quantum | 2: ML-DSA-87, ML-KEM-1024 |
| quantum-vulnerable | 2: ECDSA secp256k1, Ed25519 |
| symmetric | 1: Keccak-256 |

NIST IR 8547 deprecates quantum-vulnerable public-key algorithms (RSA, ECDSA, EdDSA, finite-field and elliptic-curve DH) after 2030 and disallows them under NIST standards after 2035; applications may be given earlier dates.

## Algorithms and status

| Algorithm | Primitive | Parameter set | NIST category | FIPS 203/204/205 | NIST IR 8547 | Evidence |
|---|---|---|---|---|---|---|
| ECDSA secp256k1 | signature | - | 0 | not covered (quantum-vulnerable) | Deprecated after 2030, disallowed after 2035 (NIST IR 8547) | `https://api-testnet.qore.host/cosmos/evm/vm/v1/params` (+5 more) |
| Ed25519 | signature | - | 0 | not covered (quantum-vulnerable) | Deprecated after 2030, disallowed after 2035 (NIST IR 8547) | `https://api-testnet.qore.host/cosmos/base/tendermint/v1beta1/validatorsets/latest?pagination.limit=1000` |
| ML-DSA-87 | signature | 87 | 5 | FIPS 204 | Not scheduled for deprecation by NIST IR 8547 | `CargoDeedCore.sol:50` (+9 more) |
| ML-KEM-1024 | kem | 1024 | 5 | FIPS 203 | Not scheduled for deprecation by NIST IR 8547 | `https://api-testnet.qore.host/qorechain/pqc/v1/kem/qor12med88m62z3fslxccaf3fj279kknsu3js7ep94` (+1 more) |
| Keccak-256 | hash | 256 | not defined | not applicable (symmetric or hash) | Not a NIST-standardised algorithm; not scheduled by NIST IR 8547 | `CargoDeedCore.sol:132` (+5 more) |

## Keys

QoreScan records public keys and key types only; it never reads private key values.

| Key | Type | Algorithm | Count | Evidence |
|---|---|---|---|---|
| Account classical public key qor12med88m62z3fslxccaf3fj279kknsu3js7ep94 | public-key | ECDSA secp256k1 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/account/qor12med88m62z3fslxccaf3fj279kknsu3js7ep94` |
| Account classical public key qor198pa2u9c0xywv653heufu3hj34yepjezn577k3 | public-key | ECDSA secp256k1 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/account/qor198pa2u9c0xywv653heufu3hj34yepjezn577k3` |
| Account classical public key qor1fpvcqdfkax5mv37jkg3gkx4wcqegej08x6m0dh | public-key | ECDSA secp256k1 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/account/qor1fpvcqdfkax5mv37jkg3gkx4wcqegej08x6m0dh` |
| Account classical public key qor1u0ueuenejm0rflp4wtkk0u48vg37tex3xmjkf5 | public-key | ECDSA secp256k1 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/account/qor1u0ueuenejm0rflp4wtkk0u48vg37tex3xmjkf5` |
| Account KEM public key qor12med88m62z3fslxccaf3fj279kknsu3js7ep94 | public-key | ML-KEM-1024 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/kem/qor12med88m62z3fslxccaf3fj279kknsu3js7ep94` |
| Account KEM public key qor1fpvcqdfkax5mv37jkg3gkx4wcqegej08x6m0dh | public-key | ML-KEM-1024 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/kem/qor1fpvcqdfkax5mv37jkg3gkx4wcqegej08x6m0dh` |
| Account PQC public key qor12med88m62z3fslxccaf3fj279kknsu3js7ep94 | public-key | ML-DSA-87 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/account/qor12med88m62z3fslxccaf3fj279kknsu3js7ep94` |
| Account PQC public key qor198pa2u9c0xywv653heufu3hj34yepjezn577k3 | public-key | ML-DSA-87 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/account/qor198pa2u9c0xywv653heufu3hj34yepjezn577k3` |
| Account PQC public key qor1fpvcqdfkax5mv37jkg3gkx4wcqegej08x6m0dh | public-key | ML-DSA-87 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/account/qor1fpvcqdfkax5mv37jkg3gkx4wcqegej08x6m0dh` |
| Account PQC public key qor1u0ueuenejm0rflp4wtkk0u48vg37tex3xmjkf5 | public-key | ML-DSA-87 | - | `https://api-testnet.qore.host/qorechain/pqc/v1/account/qor1u0ueuenejm0rflp4wtkk0u48vg37tex3xmjkf5` |
| Active validator consensus public keys (Ed25519) | public-key | Ed25519 | 4 | `https://api-testnet.qore.host/cosmos/base/tendermint/v1beta1/validatorsets/latest?pagination.limit=1000` |

## Scanned facts

| Fact | Value |
|---|---|
| `chain:account-pqc-status` | qor198pa2u9c0xywv653heufu3hj34yepjezn577k3: hybrid key, dilithium5; qor1u0ueuenejm0rflp4wtkk0u48vg37tex3xmjkf5: hybrid key, dilithium5; qor1fpvcqdfkax5mv37jkg3gkx4wcqegej08x6m0dh: hybrid key, dilithium5; qor12med88m62z3fslxccaf3fj279kknsu3js7ep94: hybrid key, dilithium5 |
| `chain:consensus-engine-version` | 0.38.26 |
| `chain:evm:active-precompile` | crossVmBridge (0x0000000000000000000000000000000000000901); rlConsensusParams (0x0000000000000000000000000000000000000C01); pqcVerify (0x0000000000000000000000000000000000000a01); pqcKeyStatus (0x0000000000000000000000000000000000000a02) |
| `chain:id` | qorechain-diana |
| `chain:network` | testnet |
| `chain:pqc:allow-classical-fallback` | false |
| `chain:pqc:default-migration-blocks` | 1000000 |
| `chain:pqc:hybrid-signature-mode` | required |
| `chain:pqc:min-security-level` | 5 |
| `chain:pqc:pqc-primary` | true |
| `chain:protocol-feature` | pqc-sign-bytes-v2; evm-pqc-authorisation-window; pqc-ecdsa-pubkey-validation; pqc-keyed-account-maintenance-hybrid; pqc-registration-integrity; pqc-rotation-replay-guard; pqc-algorithm-governance-guards; pqc-hybrid-single-extension; pqc-keyless-extension-closed; evm-pqc-window-targets; pqc-possession-flag; pqc-kem-registry; pqc-rotate-key-size-check; pqc-verify-once-per-signer; pqc-multisig; pqc-verify-gas-calibrated; pqc-consent-authz-limiter; pqc-consent-outer-signer; pqc-rotation-ends-evm-consent; pqc-degenerate-key-refused; svm-pqc-key-lane-gated; pqc-registration-ends-evm-consent; pqc-consent-own-message; svm-pqc-key-for-wallets; svm-pqc-authorisation-window; qcb-pqc-submitter; pqc-key-change-clears-evm-delegation; pqc-svm-window-key-proof; pqc-registration-ends-svm-window; pqc-hybrid-embedded-key-degenerate; qcb-pqc-submitter-own-message; pqc-key-registration-own-message; pqc-verify-empty-message |
| `chain:protocol-features` | 353 enabled at height 10969059 (33 PQC-related listed) |
| `chain:rest` | https://api-testnet.qore.host |

## Sources

- FINMA Guidance 05/2026 "Quantum computing", 9 July 2026: <https://www.finma.ch/en/~/media/finma/dokumente/dokumentencenter/myfinma/4dokumentation/finma-aufsichtsmitteilungen/20260709-finma-aufsichtsmitteilung-05-2026.pdf>
- NIST IR 8547, "Transition to Post-Quantum Cryptography Standards", final, October 2026: <https://doi.org/10.6028/NIST.IR.8547>
- FIPS 203, Module-Lattice-Based Key-Encapsulation Mechanism Standard: <https://csrc.nist.gov/pubs/fips/203/final>
- FIPS 204, Module-Lattice-Based Digital Signature Standard: <https://csrc.nist.gov/pubs/fips/204/final>
- FIPS 205, Stateless Hash-Based Digital Signature Standard: <https://csrc.nist.gov/pubs/fips/205/final>

The framework rows paraphrase the source documents; read the sources for the authoritative wording.
