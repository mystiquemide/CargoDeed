# CargoDeed

**The bill of lading a quantum computer can't forge.**
Own the cargo. Pay and transfer in one transaction.

[![ci](https://github.com/mystiquemide/CargoDeed/actions/workflows/ci.yml/badge.svg)](https://github.com/mystiquemide/CargoDeed/actions/workflows/ci.yml)

CargoDeed is a post-quantum electronic bill of lading on [QoreChain](https://www.qorechain.io). Each shipment gets one deed, the title to the cargo. Only an ML-DSA-87 signature can issue, transfer or surrender it. The buyer's payment and the title move in the same transaction, across QoreChain's EVM and Native lanes, so nobody ends up with the money and no title, or the title and no money.

Built for [Build Before Q-Day](https://build.qorechain.io), Cross-VM track. Live on the `qorechain-diana` testnet.

| | |
|---|---|
| Video | _added at submission_ |
| CargoDeedHouse (EVM) | [`0x5BC21b38f8bb6b46BB90F701dfE899e40DBEF8e3`](https://explore.qore.network/address/0x5BC21b38f8bb6b46BB90F701dfE899e40DBEF8e3?network=testnet) |
| cargodeed-registry (Native) | `qor1l0uehljc7y0eg68s34nx4n350kqz69x8pj88c05lt2qrgqymqdusgwp8z0` |
| Architecture | [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) |
| Threat model | [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md) |

## The problem

A bill of lading is the title to goods at sea: whoever holds it can claim the cargo, and banks lend against it. It still mostly travels as paper, and the digital versions are signed with classical keys.

- **Forgery is growing.** The International Maritime Bureau reports "a worrying increase in cloned bills of lading" ([TT Club](https://www.ttclub.com/news-and-resources/news/article/how-fake-documents-can-exploit-gaps-in-trade-finance/)). Forged bills, invoices and warehouse receipts sit behind collapses like Hin Leong in 2020, which left $3.5bn in liabilities ([Trade Finance Global](https://www.tradefinanceglobal.com/posts/commodity-trade-finance-keeps-falling-same-fraud-does-not-have-to/)). The same goods get financed twice ([HFW](https://www.hfw.com/insights/warehouse-receipt-fraud-and-duplicate-financing/)).
- **Exporters wait to be paid.** 65 to 75% of documents presented under letters of credit are refused the first time ([ICC Academy](https://academy.iccwbo.org/11-questions-that-will-help-you-master-documentary-credits/)). Payment waits on paper crossing oceans.
- **Africa carries the worst of it.** Unmet trade finance demand in Africa was $74 to 92bn in 2024, and could reach $102.6bn by 2027 ([AfDB via GTReview](https://www.gtreview.com/news/africa/africas-trade-finance-gap-tops-us74bn-as-banks-retreat-afdb-warns/)). African SMEs get trade finance approved 63% of the time, against 80% overall ([CEPR](https://cepr.org/voxeu/columns/africas-trade-finance-market-facts-and-challenges)).
- **Digital title is coming, on keys that won't last.** Major carriers committed to 100% electronic bills of lading by 2030 ([DCSA](https://dcsa.org/standards/booking/adoption-guide-booking-and-bill-of-lading)). The platforms in use today sign with classical keys. A title document must stay unforgeable for years, and as QoreChain's founder puts it, "the real quantum risk on a ledger is forgery, not decryption" ([U.Today](https://u.today/interviews/from-post-quantum-cryptography-to-ai-qorechain-founder-liviu-epure-on-the-future-of-blockchain)).

## What CargoDeed does

One deed per shipment, held on QoreChain's Native lane:

1. **Issue.** The carrier signs the deed with ML-DSA-87. The registry refuses a bill number that was ever used before and a second live deed for the same container, which is how cloned bills are stopped.
2. **Seal the documents.** The commercial invoice, packing list and certificate of origin are encrypted in the browser with ML-KEM-1024 to the buyer's QoreChain address. Only the envelope's SHA-256 goes on chain, inside the deed.
3. **Lock.** The buyer locks the price on the EVM lane.
4. **Settle.** The exporter signs the endorsement with ML-DSA-87. One transaction checks the signature with `pqcVerify`, pays the exporter and moves the title on the Native lane. If either side fails, both are undone.
5. **Surrender.** The buyer opens the documents, checks them against the deed and surrenders it to collect the cargo. A surrendered deed never moves again.

A stolen or quantum-broken secp256k1 key moves nothing at any step.

## QoreChain tech used

| QoreChain feature or kit | How CargoDeed uses it | Where |
|---|---|---|
| `pqcVerify` precompile (`0x…0a01`) | Verifies every ML-DSA-87 signature on issue, endorse and surrender | [`CargoDeedHouse._verify`](evm/src/CargoDeedHouse.sol) |
| `pqcKeyStatus` precompile (`0x…0a02`) | Reads each signer's registered key and its proof of possession, every time | [`CargoDeedHouse._verify`](evm/src/CargoDeedHouse.sol) |
| CrossVM bridge (`0x…0901`) | One EVM transaction writes the title change into the Native registry, atomically | [`CargoDeedHouse._callNative`](evm/src/CargoDeedHouse.sol) |
| Governance-approved Native contract | `cargodeed-registry`, stored and allowlisted by testnet governance, pinned to its code id | [`native/`](native), [proposal #54](https://api-testnet.qore.host/cosmos/gov/v1/proposals/54) |
| Hybrid native transactions (secp256k1 + ML-DSA-87) | Every Native transaction: funding, key registration, proposals, instantiation | [`native/scripts/chain.ts`](native/scripts/chain.ts) |
| Scoped EVM windows | The relayer and buyer open bounded windows (blocks, tx count, value) before EVM transactions | [`evm/scripts/cargodeed.ts`](evm/scripts/cargodeed.ts) |
| QoreSeal (ML-KEM-1024 + X25519) | Seals the trade documents to the buyer's and exporter's `qor1` addresses | `pnpm deed issue` |
| Registered KEM keys + recipient cards | The buyer's encryption key is on chain and bound to its account by a card signed with ML-DSA-87 and secp256k1 | `pnpm deed setup`, [`demo/cards`](demo/cards) |
| `@qorechain/sdk` | Unified accounts, key registration, windows, proposals | everywhere |
| `@qorechain/qoresign` | The eth_secp256k1 classical key for recipient cards | `pnpm deed setup` |
| `create-qorechain-dapp` | Scaffolded the Foundry and CosmWasm projects | `evm/`, `native/` |

## Post-quantum design

- **Signatures.** ML-DSA-87 (FIPS 204, NIST level 5) for every title action. Keys are never passed in by the caller: the contract reads the signer's key from the chain's registry and requires a proven key. Messages are domain separated (`CargoDeed:issue:v1`, `:endorse:v1`, `:surrender:v1`) and bound to the chain id, the contract, the deed, the parties, the price and a per-signer nonce.
- **Encryption.** Documents are sealed with QoreSeal's hybrid ML-KEM-1024 + X25519 envelopes (FIPS 203), so a copy recorded today stays unreadable after Q-Day as long as either algorithm holds.
- **Binding title to documents.** The deed stores the envelope hash. One changed bit and the envelope neither opens nor matches.
- **Transactions.** Every Native transaction in this project is signed hybrid. EVM transactions are admitted only through windows opened by hybrid-signed messages.

The full list of threats and defences, each mapped to the test that checks it, is in [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## Proof on testnet

| Check | Result | Transaction |
|---|---|---|
| Each party's real ML-DSA-87 signature through `pqcVerify` | accepted | `pnpm deed selftest` (read-only) |
| A forged ML-DSA-87 signature, and a classical secp256k1 signature | refused | `pnpm deed selftest` (read-only) |
| Store `cargodeed-registry` by governance | proposal #54 | [FFD65B2C…](https://explore.qore.network/tx/FFD65B2C2796AFCA5552571B6DFF8CD4CBEDF5752684B9811516B74B4A72402D?network=testnet) |
| Deploy `CargoDeedHouse` | deployed | [`0x5BC21b38…`](https://explore.qore.network/address/0x5BC21b38f8bb6b46BB90F701dfE899e40DBEF8e3?network=testnet) |
| Issue, lock, settle, surrender, refusals | _filled in after the end-to-end run_ | |

## Run it yourself

Requirements: Node.js 20+, pnpm, [Foundry](https://getfoundry.sh), Rust, and Docker for the reproducible wasm build.

```sh
# tests, no account needed
cd evm && pnpm install && forge install foundry-rs/forge-std --no-git && forge test
cd ../native && cargo test
```

```sh
# reproducible build of the Native contract (checksum in native/artifacts/checksums.txt)
cd native && pnpm install && pnpm build:wasm
```

End to end on the testnet, with a funded testnet account in `evm/.env` and `native/.env` (copy the `.env.example` files):

```sh
cd evm
pnpm window register      # register the account's ML-DSA-87 key
pnpm deed setup           # create, fund and register the carrier, exporter and buyer
pnpm deed selftest        # real pqcVerify: own signature accepted, forged and classical refused
pnpm deed issue           # seal the documents, carrier signs, deed issued on both lanes
pnpm deed lock 1 1        # buyer locks 1 QOR
pnpm deed attacks 1       # classical key, forged key, cloned bill, Native refusal: all refused
pnpm deed settle 1        # exporter endorses: payment and title move in one transaction
pnpm deed open            # buyer opens the documents and checks them against the deed
pnpm deed tamper          # one flipped bit: refused
pnpm deed atomicity       # a real transaction where the Native side refuses: nothing changes
pnpm deed surrender 1     # buyer surrenders the deed for the cargo
pnpm deed status 1        # the deed on both lanes
```

To deploy your own copy, store and allowlist the registry through governance (`pnpm propose-store`, `pnpm instantiate`, `pnpm propose-allowlist` in `native/`) and deploy the House with `pnpm deploy:testnet` in `evm/`. The order and why is in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md#wiring-without-an-admin).

## For judges

| Cross-VM requirement | Where |
|---|---|
| An EVM contract atomically calls an approved Native contract | `CargoDeedHouse.settle` → `_callNative` → `cargodeed-registry` `transfer` |
| Atomic execution shown on testnet | `pnpm deed atomicity` (a mined, reverted transaction where neither lane changes) and `pnpm deed settle` |

| Encrypted Apps requirement | Where |
|---|---|
| ML-KEM-1024 encryption to QoreChain-addressed recipients | `sealToAddresses` to the buyer's and exporter's `qor1` addresses |
| Registered recipient keys | `MsgRegisterKEMKey` in `pnpm deed setup` |
| ML-DSA key binding | Recipient cards signed with ML-DSA-87 + secp256k1, verified against the chain before sealing |
| Client-side encryption and decryption | `pnpm deed issue` seals locally, `pnpm deed open` opens locally |

## Why this can be a business

- **Who pays.** Carriers and freight forwarders pay per deed issued, replacing courier fees for paper sets. Banks and trade finance lenders pay for a title registry where duplicate financing is impossible by construction.
- **Why now.** Carriers are moving to electronic bills of lading by 2030, and those title documents are being signed today with keys that won't survive Q-Day. Switching later means re-issuing title.
- **Why QoreChain.** ML-DSA-87 is mandatory on every Native transaction, and an EVM contract can write to a Native contract atomically. CargoDeed needs both. Trade finance on CosmWasm is on QoreChain's own [roadmap](https://www.qorechain.io/roadmap) for 2028.
- **Where to start.** African SME exporters of cocoa, cashew, sesame and coffee selling to EU and Gulf buyers. They're the ones banks refuse first.

## Limitations

- **Testnet prototype.** Nothing here is audited. The Native registry and the QoreChain bridge run on `qorechain-diana` only, and cross-VM calls are paused on mainnet.
- **Payment in QOR.** The demo settles in test QOR. A stablecoin settlement (fUSD, also on the testnet) is a small change to `lock` and `settle`.
- **A signature isn't an inspection.** CargoDeed proves who issued and who holds a deed. It can't prove what's inside the container.
- **Legal status.** An electronic bill of lading is a title document only where the law recognises it (UNCITRAL MLETR, the UK Electronic Trade Documents Act 2023).
- **Public metadata.** Holders, bill numbers and prices are visible on chain. The commercial documents are the confidential part.

## Credits

- The cross-VM call pattern follows QoreChain's [Build Before Q-Day workshop 3](https://github.com/qorechain/build-before-qday/tree/main/workshop-3/02-cross-vm) (Apache-2.0).
- The governance store proposal follows the circuit-breaker pattern used on the testnet by earlier Cross-VM projects.
- Kits: [`@qorechain/sdk`](https://github.com/qorechain/qorechain-sdk), [`create-qorechain-dapp`](https://github.com/qorechain/qorechain-sdk/tree/main/cli), [`@qorechain/qoreseal`](https://github.com/qorechain/qoreseal), [`@qorechain/qoresign`](https://github.com/qorechain/qoresign), [forge-std](https://github.com/foundry-rs/forge-std), [CosmWasm](https://cosmwasm.com), [viem](https://viem.sh).
- How AI was used to build this: [AI_USAGE.md](AI_USAGE.md).

## License

[Apache-2.0](LICENSE)
