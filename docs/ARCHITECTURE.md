# CargoDeed architecture

CargoDeed splits a bill of lading across QoreChain's two lanes. The EVM lane holds the money and checks the post-quantum signatures. The Native (CosmWasm) lane holds the title. The CrossVM bridge joins them inside one transaction.

```
                    parties sign with ML-DSA-87 (their keys are registered on chain)
   carrier ──issue──┐     exporter ──endorse──┐     buyer ──lock / surrender──┐
                    ▼                         ▼                               ▼
 ┌──────────────────────────────── EVM lane ────────────────────────────────────┐
 │ CargoDeedHouse                                                                │
 │   _verify: pqcKeyStatus (0x…0a02) -> key, pqcVerify (0x…0a01) -> valid?       │
 │   holds the buyer's locked payment, mirrors holder and status                 │
 │   settle: verify -> write transfer -> pay holder   (one transaction)          │
 └──────────────────────────────┬────────────────────────────────────────────────┘
                                │ executeCrossVMCall(1, registry, json)   0x…0901
                                ▼
 ┌─────────────────────────────── Native lane ───────────────────────────────────┐
 │ cargodeed-registry (CosmWasm, no admin)                                        │
 │   controller = CargoDeedHouse's qor1 account                                   │
 │   deeds, holder history, bill-number index (forever), live-container index     │
 └────────────────────────────────────────────────────────────────────────────────┘

 off chain: trade documents sealed with QoreSeal (ML-KEM-1024 + X25519) to the
 buyer's and exporter's qor1 addresses; the envelope's SHA-256 is the deed's docs_hash
```

## The lifecycle of one deed

| Step | Who signs | On chain | Lanes touched |
|---|---|---|---|
| Seal documents | Exporter's client | Nothing. The envelope is kept off chain and its SHA-256 becomes `docs_hash`. | none |
| Issue | Carrier, ML-DSA-87 over `issueMessage` | `issue`: verify, mirror the deed, write it to the registry | EVM + Native |
| Lock | Buyer (ordinary EVM tx in its window) | `lock`: the price is held by the House | EVM |
| Settle | Exporter, ML-DSA-87 over `endorseMessage` | `settle`: verify, write the transfer, pay the exporter | EVM + Native |
| Open documents | Buyer's client | Read `docs_hash` from the registry, compare, decrypt | none |
| Surrender | Buyer, ML-DSA-87 over `surrenderMessage` | `surrender`: verify, mark the deed surrendered on both lanes | EVM + Native |

Every action that changes the title is authorised by a post-quantum signature, not by who sent the transaction. A relayer can submit it. The relayer's own EVM transaction is admitted by its QoreChain EVM window, which itself was opened by a hybrid (secp256k1 + ML-DSA-87) Native transaction.

## Why two lanes

- **The title belongs on the Native lane.** It's the lane where every transaction is already hybrid-signed, it's where QoreChain plans trade finance and tokenised securities (roadmap, 2028), and a CosmWasm contract with no admin can't be changed by anyone.
- **The money and the signature checks belong on the EVM lane.** That's where `pqcVerify` is exposed to contracts and where stablecoins and wallets live.
- **The bridge makes it one transaction.** A Native refusal reverts the EVM side, and an EVM revert undoes the Native write. That's delivery versus payment for a title document, enforced by the chain, not by an escrow agent.

## Wiring without an admin

The House needs the registry's address and the registry needs the House's address. CargoDeed resolves this without any setter:

1. The registry is created with `instantiate2`, so its address is fixed by the code checksum, the creator and a salt (`cargodeed-registry-v1`). `native/scripts/addresses.ts` computes it, and its derivation is checked against wasmd's published test vector.
2. `CargoDeedHouse` is deployed with that address.
3. The registry is instantiated with the House's `qor1` account (the same 20 bytes as its EVM address) as its only controller.
4. Governance adds the registry to `bridge_allowed_targets`, pinned to its code id.

## Repository map

| Path | What |
|---|---|
| `evm/src/CargoDeedHouse.sol` | The EVM contract |
| `evm/test/CargoDeedHouse.t.sol` | 16 Foundry tests, with fake PQC precompiles and a fake bridge |
| `evm/scripts/cargodeed.ts` | `pnpm deed`: the end-to-end testnet run |
| `evm/scripts/window.ts` | Register the ML-DSA-87 key, open the EVM window |
| `native/contracts/cargodeed-registry` | The Native registry and its 7 tests |
| `native/scripts` | Reproducible build, governance proposals, instantiate2 |
| `demo/cards` | The demo parties' signed recipient cards (public) |
| `demo/documents` | Sealed trade documents (ciphertext only) |
