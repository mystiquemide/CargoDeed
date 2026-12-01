# PQC precompile use

Where CargoDeed's Solidity contracts call QoreChain's post-quantum precompiles, what each call protects, and which tests and testnet runs cover it. For the full list of threats, see [THREAT_MODEL.md](THREAT_MODEL.md).

## The two precompiles

Both are declared once in [`evm/src/CargoDeedCore.sol`](../evm/src/CargoDeedCore.sol), which `CargoDeedLedger` and `CargoDeedHouse` inherit, as compile-time constants:

```solidity
IQorePQC internal constant PQC_VERIFY = IQorePQC(0x0000000000000000000000000000000000000a01);
IQorePQC internal constant PQC_KEYS   = IQorePQC(0x0000000000000000000000000000000000000a02);
```

Both are called from one place, `_verify`:

```solidity
function _verify(address signer, bytes calldata sig, bytes memory message) private {
    (bool registered,, bytes memory pubkey, bool proven) = PQC_KEYS.pqcKeyStatus(signer);
    if (!registered || pubkey.length == 0) revert KeyNotRegistered(signer);
    if (!proven) revert KeyNotProven(signer);
    if (!PQC_VERIFY.pqcVerify(pubkey, sig, message)) revert BadPqcSignature();
    nonces[signer] += 1;
}
```

| Call | What it protects |
|---|---|
| `pqcKeyStatus(signer)` (0x…0a02) | The key is read from the chain's registry on every action and never stored in the contract, so a key rotated on chain takes effect at once and nobody can slip in a key of their own. It refuses accounts with no registered ML-DSA-87 key (`KeyNotRegistered`) and accounts that never proved possession of the key (`KeyNotProven`). |
| `pqcVerify(pubkey, sig, message)` (0x…0a01) | The signature must be the signer's ML-DSA-87 (FIPS 204, level 5) signature over the exact message the contract rebuilds. A classical secp256k1 key, even a valid one, cannot produce it, so a stolen or quantum-recovered ECDSA key moves no title (`BadPqcSignature`). |

`_verify` runs before any state change in each of the three title actions:

| Action | Signer | Signed message | What the message binds |
|---|---|---|---|
| `issue` | carrier | `issueMessage` (352 bytes) | chain id, contract, next deed id, every shipment field, docs hash, carrier, holder, carrier's nonce |
| `settle` | current holder | `endorseMessage` (320 bytes) | chain id, contract, deed id, holder, the locked buyer, the locked price, holder's nonce |
| `surrender` | current holder | `surrenderMessage` (256 bytes) | chain id, contract, deed id, holder, holder's nonce |

The domain tag, chain id and contract address stop a signature from being replayed on another contract or chain. The nonce, spent on success, stops a signature from being used twice. Binding the buyer and price to the endorsement stops a holder's signature from being reused for another offer. `lock` and `refund` move only the buyer's own funds, so they need no PQC signature.

## Tests

Foundry tests etch fakes at 0x0a01 and 0x0a02 ([`DeedTest.sol`](../evm/test/utils/DeedTest.sol), [`Fakes.sol`](../evm/test/utils/Fakes.sol)), so every rule above runs against both contracts through [`CoreSuite.sol`](../evm/test/utils/CoreSuite.sol):

| Rule | Tests |
|---|---|
| A classical-only signature is refused | `test_IssueRefusesAClassicalOnlySignature` |
| Only the right party's key works | `test_IssueRefusesTheWrongSigner`, `test_SettleNeedsTheHoldersKeyNotTheBuyers`, `test_SurrenderNeedsTheHolder` |
| The key must be registered and proven | `test_IssueNeedsARegisteredAndProvenKey` |
| The signature covers every field | `test_IssueSignatureCoversEveryField` |
| No replay | `test_IssueSignatureWorksOnce`, `test_EndorsementCannotBeReplayedOnANewOffer` |
| Random or foreign signatures fail | `testFuzz_RandomSignatureRefused`, `testFuzz_ForeignSignatureRefused` |

## On testnet

The real precompiles are exercised by the end-to-end runs in [`demo/proof`](../demo/proof). Every title action in those runs carries a 4,627-byte ML-DSA-87 signature checked by pqcVerify against a 2,592-byte key from pqcKeyStatus. Before each settlement, the run tries a classical-only endorsement, a forged endorsement, the buyer endorsing in the holder's place and the exporter issuing in the carrier's place, and the contract refuses each with `BadPqcSignature`.

The live explorer re-checks the same signatures in the browser with `@qorechain/pqc`, using each signature from the transaction and the signer's key from pqcKeyStatus ([`web/src/lib/pqcCheck.ts`](../web/src/lib/pqcCheck.ts)).
