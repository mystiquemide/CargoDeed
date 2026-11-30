# CargoDeed

![CargoDeed: the bill of lading a quantum computer can't forge](docs/cover.png)

**The bill of lading a quantum computer can't forge.**
Own the cargo. Pay and transfer in one transaction.

[![ci](https://github.com/mystiquemide/CargoDeed/actions/workflows/ci.yml/badge.svg)](https://github.com/mystiquemide/CargoDeed/actions/workflows/ci.yml)
![tests](https://img.shields.io/badge/tests-142%20passing-2ea44f)
![network](https://img.shields.io/badge/QoreChain-diana%20testnet-6b46c1)
![license](https://img.shields.io/badge/license-Apache--2.0-blue)

CargoDeed is a post-quantum electronic bill of lading on [QoreChain](https://www.qorechain.io). Each shipment gets one deed: the title to the cargo. Only an ML-DSA-87 signature can issue, transfer or surrender it, and the buyer's stablecoin payment and the title move in the same transaction, so nobody ever holds the money without the title or the title without the money.

Built for [Build Before Q-Day](https://build.qorechain.io) (Cross-VM track). Live on the `qorechain-diana` testnet.

- [The problem](#the-problem)
- [What CargoDeed does](#what-cargodeed-does)
- [How it works](#how-it-works)
- [QoreChain tech used](#qorechain-tech-used)
- [Post-quantum design](#post-quantum-design)
- [Proof on testnet](#proof-on-testnet)
- [Tests](#tests)
- [Contract reference](#contract-reference)
- [Run it yourself](#run-it-yourself)
- [For judges](#for-judges)
- [Why this can be a business](#why-this-can-be-a-business)
- [Limitations](#limitations)
- [Credits](#credits)

## Deployments (testnet `qorechain-diana`, EVM chain id 9800)

| Contract | Address | What it is |
|---|---|---|
| `CargoDeedHouse` | [`0x26390E0dbb2DAfB2dFBF39A495c1E7AbD03b4968`](https://explore.qore.network/address/0x26390E0dbb2DAfB2dFBF39A495c1E7AbD03b4968?network=testnet) | Cross-VM: payment and signature checks on EVM, title on the Native registry |
| `cargodeed-registry` | `qor1l0uehljc7y0eg68s34nx4n350kqz69x8pj88c05lt2qrgqymqdusgwp8z0` | Native title registry (CosmWasm), stored by governance |
| `CargoDeedLedger` | [`0x3D2f77E0EF5a3CCBF98e6BA5bF6E10AD3bF0fA88`](https://explore.qore.network/address/0x3D2f77E0EF5a3CCBF98e6BA5bF6E10AD3bF0fA88?network=testnet) | The same rules with the title on the EVM lane |
| fUSD (payment token) | [`0x97143B771D34ddb9130b807b135Ae675A5a963CA`](https://explore.qore.network/address/0x97143B771D34ddb9130b807b135Ae675A5a963CA?network=testnet) | The testnet's "Fest USD" stablecoin, 6 decimals |

Earlier versions, kept for their proof runs: `CargoDeedLedger` v1 settling in QOR, [`0x817a3D3b…`](https://explore.qore.network/address/0x817a3D3b3F8b3B07fbC9240c7fD717666879a2C2?network=testnet).

Web app: [cargodeed.midelabs.xyz](https://cargodeed.midelabs.xyz) (deed explorer, document verifier, proof runs). Video: _added at submission_

## The problem

A bill of lading is the title to goods at sea. Whoever holds it can claim the cargo, and banks lend against it. It still mostly travels as paper, and its digital versions are signed with classical keys.

- **Forgery is growing.** The International Maritime Bureau reports "a worrying increase in cloned bills of lading" ([TT Club](https://www.ttclub.com/news-and-resources/news/article/how-fake-documents-can-exploit-gaps-in-trade-finance/)). Forged bills, invoices and warehouse receipts sit behind collapses like Hin Leong in 2020, which left $3.5bn in liabilities ([Trade Finance Global](https://www.tradefinanceglobal.com/posts/commodity-trade-finance-keeps-falling-same-fraud-does-not-have-to/)), and the same goods get financed twice ([HFW](https://www.hfw.com/insights/warehouse-receipt-fraud-and-duplicate-financing/)).
- **Exporters wait to be paid.** 65 to 75% of documents presented under letters of credit are refused the first time ([ICC Academy](https://academy.iccwbo.org/11-questions-that-will-help-you-master-documentary-credits/)), and payment waits on paper crossing oceans.
- **Africa carries the worst of it.** Unmet trade finance demand in Africa was $74 to 92bn in 2024 and could reach $102.6bn by 2027 ([AfDB via GTReview](https://www.gtreview.com/news/africa/africas-trade-finance-gap-tops-us74bn-as-banks-retreat-afdb-warns/)). African SMEs get trade finance approved 63% of the time, against 80% overall ([CEPR](https://cepr.org/voxeu/columns/africas-trade-finance-market-facts-and-challenges)).
- **Digital title is coming, on keys that won't last.** Major carriers committed to 100% electronic bills of lading by 2030 ([DCSA](https://dcsa.org/standards/booking/adoption-guide-booking-and-bill-of-lading)). The platforms in use today sign with classical keys. A title document must stay unforgeable for years, and as QoreChain's founder puts it, "the real quantum risk on a ledger is forgery, not decryption" ([U.Today](https://u.today/interviews/from-post-quantum-cryptography-to-ai-qorechain-founder-liviu-epure-on-the-future-of-blockchain)).

## What CargoDeed does

One deed per shipment:

1. **Issue.** The carrier signs the deed with ML-DSA-87. A bill number that was ever used before is refused, and so is a second live deed for the same container. That's how cloned bills are stopped.
2. **Seal the documents.** The commercial invoice, packing list and certificate of origin are encrypted on the exporter's machine with ML-KEM-1024 to the buyer's QoreChain address. Only the envelope's SHA-256 goes on chain, inside the deed.
3. **Lock.** The buyer locks the price in fUSD, a dollar stablecoin on the testnet.
4. **Settle.** The exporter signs the endorsement with ML-DSA-87. One transaction checks the signature with `pqcVerify`, pays the exporter and moves the title. If any part fails, all of it is undone.
5. **Surrender.** The buyer opens the documents, checks them against the deed and surrenders it to collect the cargo. A surrendered deed never moves again.

A stolen or quantum-broken secp256k1 key moves nothing at any step.

## How it works

### Architecture

```mermaid
flowchart TB
    subgraph parties["Parties (each with an ML-DSA-87 key registered on chain)"]
        C[Carrier]
        E[Exporter]
        B[Buyer]
    end
    R[Relayer<br/>pays gas, can't change anything]

    subgraph evm["EVM lane"]
        H["CargoDeedHouse<br/>payment, offers, signature checks"]
        V["pqcVerify 0x…0a01"]
        K["pqcKeyStatus 0x…0a02"]
        X["CrossVM bridge 0x…0901"]
    end

    subgraph native["Native lane (CosmWasm)"]
        G["cargodeed-registry<br/>title of record, no admin"]
    end

    subgraph off["Off chain"]
        D["Trade documents<br/>QoreSeal: ML-KEM-1024 + X25519"]
    end

    C -- "signs issue" --> R
    E -- "signs endorse" --> R
    B -- "locks payment" --> H
    B -- "signs surrender" --> R
    R --> H
    H -- "read signer's key" --> K
    H -- "verify signature" --> V
    H -- "same transaction" --> X
    X -- "issue / transfer / surrender" --> G
    E -- "seals to buyer's qor1 address" --> D
    D -. "SHA-256 stored in the deed" .-> G
```

The money and the signature checks live on the EVM lane, where `pqcVerify` is exposed to contracts and where wallets and stablecoins are. The title lives on the Native lane, where every transaction is already hybrid-signed and where QoreChain plans trade finance and tokenised securities ([roadmap](https://www.qorechain.io/roadmap), 2028). The bridge makes them one transaction: a Native refusal reverts the EVM side, and an EVM revert undoes the Native write. That's delivery versus payment for a title document, enforced by the chain instead of an escrow agent.

`CargoDeedLedger` is the same contract with the title kept on the EVM lane, enforcing the same registry rules. Both inherit `CargoDeedCore`, so the signatures, offers and payments are identical code.

### One settlement, step by step

```mermaid
sequenceDiagram
    autonumber
    participant B as Buyer
    participant E as Exporter
    participant R as Relayer
    participant H as CargoDeedHouse (EVM)
    participant P as pqcKeyStatus / pqcVerify
    participant N as cargodeed-registry (Native)

    B->>H: approve fUSD, then lock(id, price)
    H-->>B: Locked
    E->>H: endorseMessage(id) (view)
    H-->>E: bytes binding chain, contract, deed, holder, buyer, price, nonce
    E->>E: ML-DSA-87 sign (4,627-byte signature)
    E->>R: signature
    R->>H: settle(id, signature)
    H->>P: pqcKeyStatus(exporter)
    P-->>H: registered, proven, 2,592-byte key
    H->>P: pqcVerify(key, signature, message)
    P-->>H: true
    H->>N: executeCrossVMCall: transfer {id, from, to, price}
    N-->>H: ok (refuses if the exporter isn't the holder)
    H->>E: pay the price in fUSD
    Note over H,N: one transaction: if any step fails, all of it is undone
```

### The life of a deed

```mermaid
stateDiagram-v2
    [*] --> Issued: issue (carrier's ML-DSA-87)
    Issued --> Offered: lock (buyer's payment)
    Offered --> Issued: settle (holder's ML-DSA-87, title + payment move together)
    Offered --> Issued: refund (after 24h, buyer only)
    Issued --> Surrendered: surrender (holder's ML-DSA-87)
    Surrendered --> [*]
    note right of Surrendered
        terminal: can't be locked,
        sold or surrendered again
    end note
```

### Wiring the two contracts without an admin

The House needs the registry's address and the registry needs the House's. There's no setter for either:

1. The registry is created with `instantiate2`, so its address is fixed in advance by the code checksum, the creator and a salt (`cargodeed-registry-v1`). [`native/scripts/addresses.ts`](native/scripts/addresses.ts) computes it, and the derivation was checked against wasmd's published test vector.
2. `CargoDeedHouse` is deployed pointing at that address.
3. The registry is instantiated with the House's `qor1` account (the same 20 bytes as its EVM address) as its only controller, with no admin.
4. Governance adds the registry to `bridge_allowed_targets`, pinned to its code id.

Native code on QoreChain can only be stored by governance, and `MsgStoreCode` sits behind a circuit breaker, so the store proposal resets the breaker, stores the code and trips it again in one proposal.

## QoreChain tech used

| QoreChain feature or kit | How CargoDeed uses it | Where |
|---|---|---|
| `pqcVerify` precompile (`0x…0a01`) | Verifies every ML-DSA-87 signature on issue, endorse and surrender | [`CargoDeedCore._verify`](evm/src/CargoDeedCore.sol) |
| `pqcKeyStatus` precompile (`0x…0a02`) | Reads each signer's registered key and its proof of possession, every time | [`CargoDeedCore._verify`](evm/src/CargoDeedCore.sol) |
| CrossVM bridge (`0x…0901`) | One EVM transaction writes the title change into the Native registry, atomically | [`CargoDeedHouse._callNative`](evm/src/CargoDeedHouse.sol) |
| Governance-stored Native contract | `cargodeed-registry`, stored by testnet governance and allowlisted with a code pin | [`native/`](native), [`propose-store.ts`](native/scripts/propose-store.ts), [`propose-allowlist.ts`](native/scripts/propose-allowlist.ts) |
| Hybrid native transactions (secp256k1 + ML-DSA-87) | Every Native transaction: funding, key registration, proposals, instantiation | [`native/scripts/chain.ts`](native/scripts/chain.ts) |
| ML-DSA-87 key registration with proof of possession | Each party registers its key before it can sign anything | `pnpm deed setup` |
| Scoped EVM windows | The relayer and buyer open bounded windows (blocks, tx count, value) before EVM transactions | [`evm/scripts/cargodeed.ts`](evm/scripts/cargodeed.ts) |
| QoreSeal (ML-KEM-1024 + X25519) | Seals the trade documents to the buyer's and exporter's `qor1` addresses | `pnpm deed issue` |
| On-chain KEM keys and recipient cards | The buyer's encryption key is on chain and bound to its account by a card signed with ML-DSA-87 and secp256k1 | `pnpm deed setup`, [`demo/cards`](demo/cards) |
| `@qorechain/sdk` | Unified accounts, key registration, windows, proposals, ML-DSA-87 signing | everywhere |
| `@qorechain/qoresign` | The eth_secp256k1 classical key for recipient cards | `pnpm deed setup` |
| `create-qorechain-dapp` | Scaffolded the Foundry and CosmWasm projects | `evm/`, `native/` |
| Fest stablecoin fUSD and the ERC-20 module | Settlement currency; the faucet's bank coins are converted to the ERC-20 form with `MsgConvertCoin` before the buyer approves and locks | [`CargoDeedCore`](evm/src/CargoDeedCore.sol) `payToken`, `ensureErc20` in [`cargodeed.ts`](evm/scripts/cargodeed.ts) |
| QoreScan | CycloneDX 1.6 cryptographic inventory (CBOM) of the contracts and every party's keys, mapped to FINMA Guidance 05/2026 | [`docs/cbom/`](docs/cbom), `pnpm cbom` |
| `qore` CLI and `@qorechain/mcp` | Read-only, independent checks of the deeds, keys and transactions, from a terminal or an AI assistant | [`evm/scripts/verify.sh`](evm/scripts/verify.sh), `pnpm verify`, [`.mcp.json`](.mcp.json) |

## Post-quantum design

**Signatures.** ML-DSA-87 (FIPS 204, NIST level 5) authorises every title action. The contract never takes a key from the caller: it reads the signer's key from the chain's registry and requires a proven key. Anyone can relay a signed action, and the relayer can't alter it.

**What each party signs.** Each message is ABI-encoded, domain separated and bound to the chain id, the contract and a per-signer nonce, so a signature works for exactly one action, once:

| Action | Signer | Message fields |
|---|---|---|
| issue | carrier | `"CargoDeed:issue:v1"`, chain id, contract, next deed id, hash of every shipment field, documents hash, carrier, first holder, carrier's nonce |
| endorse | holder | `"CargoDeed:endorse:v1"`, chain id, contract, deed id, holder, buyer, price, holder's nonce |
| surrender | holder | `"CargoDeed:surrender:v1"`, chain id, contract, deed id, holder, holder's nonce |

**Encryption.** Documents are sealed with QoreSeal's hybrid ML-KEM-1024 + X25519 envelopes (FIPS 203), so a copy recorded today stays unreadable after Q-Day as long as either algorithm holds. Each recipient's encryption key is registered on chain and bound to the account by a recipient card signed with both its ML-DSA-87 and secp256k1 keys; the card is checked against the chain before anything is sealed.

**Binding the title to the documents.** The deed stores the envelope's SHA-256. One changed bit and the envelope neither decrypts nor matches.

**Transactions.** Every Native transaction in this project is signed hybrid. EVM transactions are admitted only through windows opened by hybrid-signed messages.

All threats and defences, each mapped to the test or command that checks it: [docs/THREAT_MODEL.md](docs/THREAT_MODEL.md).

## Proof on testnet

### A full shipment settled in fUSD (`CargoDeedLedger`)

Run with `CARGODEED_MODE=ledger pnpm deed e2e 250`. The complete log, with every result, is in [`demo/proof/`](demo/proof).

| Step | Result | Transaction |
|---|---|---|
| Real `pqcVerify`, each party's own ML-DSA-87 signature | accepted (3 of 3) | read-only call |
| Real `pqcVerify`, a forged ML-DSA-87 and a classical secp256k1 signature | refused (6 of 6) | read-only call |
| Seal the trade documents to the buyer and exporter | 4,141-byte ML-KEM-1024 envelope | [`demo/documents`](demo/documents) |
| Carrier issues deed #2 (4,627-byte signature over 352 bytes) | issued | [0x39022aca…](https://explore.qore.network/tx/0x39022acafd430ec9be2b30c1726417a6f2ae51e1781890c9f6f7589424a609f5?network=testnet) |
| Convert 250 fUSD from bank coins to ERC-20 for the buyer (`MsgConvertCoin`, hybrid-signed) | converted | [AB5A3E20…](https://explore.qore.network/tx/AB5A3E20D57B094C30BA0CAEF5FB2BAC72B7EFFA9E69D60A64C14838CFDD41B8?network=testnet) |
| Buyer approves and locks 250 fUSD | locked | [approve](https://explore.qore.network/tx/0x103b067b1f0b16c4853ff00f29c4deb00d948ff770f69e226ba9e7d1ab148807?network=testnet), [lock](https://explore.qore.network/tx/0xcdc948232c30491612d74043e896c856b0ca73fd2287932214880bf3a3ee7a8b?network=testnet) |
| Endorse with the holder's classical key only | refused: `BadPqcSignature` | simulated |
| Endorse with an attacker's own ML-DSA-87 key | refused: `BadPqcSignature` | simulated |
| The buyer endorses the deed to themself | refused: `BadPqcSignature` | simulated |
| The holder surrenders while the buyer's money is locked | refused: `OfferLive` | simulated |
| The buyer pulls the money back before expiry | refused: `OfferLive` | simulated |
| The real carrier re-issues the same bill (cloned bill) | refused: `DuplicateBl` | simulated |
| A second live deed for the same container | refused: `ContainerLive` | simulated |
| A deed whose goods field injects JSON | refused: `BadField` | simulated |
| The exporter issues a deed in the carrier's name | refused: `BadPqcSignature` | simulated |
| Exporter endorses: 250 fUSD paid and title moved in one tx | settled | [0x2aa0bc9a…](https://explore.qore.network/tx/0x2aa0bc9aed5753f3048290bb27d646e5b1dd3620732dadfb0afe6cd2a58a740b?network=testnet) |
| Buyer opens the documents, hash matches the deed | opened, match | local |
| One flipped bit in the envelope | refused: `DECRYPTION_FAILED` | local |
| The carrier (not a recipient) opens the documents | refused: `NOT_A_RECIPIENT` | local |
| Buyer surrenders the deed | surrendered | [0xa6c773ce…](https://explore.qore.network/tx/0xa6c773ce165c686066d4c307940fd103a710fdf3249ce2b2399a69b41be790d4?network=testnet) |
| Lock a surrendered deed | refused: `DeedSurrendered` | simulated |

Two earlier shipments settled in QOR on `CargoDeedLedger` v1, with the same nine attacks refused each time:
run 1 ([issue](https://explore.qore.network/tx/0x71cd683e81542ab5ee515d80c0c7b1437a7d4e8de94af19595e510900f2f9ca7?network=testnet), [lock](https://explore.qore.network/tx/0xaeca4881edcad9940d503b209b9d6ac7089c610f72754397570390d0601d3d97?network=testnet), [settle](https://explore.qore.network/tx/0x150702bac18bd788f59b40f2d53eb484f81d8ff71d1e2c34e2866b6ccffd8bbf?network=testnet), [surrender](https://explore.qore.network/tx/0x77ca06b2b3f80bf108a7f7181b6adbab35d9f0e2323f8d11e258780b2b4e3104?network=testnet)) and
run 2 ([issue](https://explore.qore.network/tx/0xa717c7ab5633485e6d3b0bb3a1319a3c1bbb139f390cdd958ca7ebf9959e9232?network=testnet), [lock](https://explore.qore.network/tx/0xa313411623384b405c1852892e9712de3ff37d820111bb85bf57955e4d529bb5?network=testnet), [settle](https://explore.qore.network/tx/0x7d9353468433839c2bbab5cdb50a8951abac16d91f46a6eef586dadf1fa809c4?network=testnet), [surrender](https://explore.qore.network/tx/0xa65162a691b29853eb7ae4ce04e902cbf18ba040b7ee9d6e07c181494a2d7362?network=testnet)).

### Check it without our scripts

`pnpm verify` (in `evm/`) re-reads everything with QoreChain's own read-only `qore` CLI: each party's ML-DSA-87 key and its proof of possession, deed 1's carrier, holder and status, the bill-of-lading index, the payment still locked in each contract (zero), and the hybrid signature on the governance proposal. With an MCP-capable assistant, [`.mcp.json`](.mcp.json) connects it to the same tools (`get_pq_status`, `read_contract`, `get_transaction`).

### Cryptographic inventory

[`docs/cbom/cargodeed.cbom.json`](docs/cbom/cargodeed.cbom.json) is a QoreScan CycloneDX 1.6 CBOM of the contracts and every party's on-chain keys: ML-DSA-87 and ML-KEM-1024 (NIST category 5, FIPS 204 and 203) for everything that authorises or protects a title, with secp256k1 only as the classical half of hybrid transactions. [`docs/cbom/finma-report.md`](docs/cbom/finma-report.md) maps it to FINMA Guidance 05/2026.

"Simulated" attacks are `eth_call`s against the live contract on the testnet: the same code path as a transaction, without paying gas to be refused.

### Cross-VM (`CargoDeedHouse` + Native registry)

| Step | Status |
|---|---|
| Store `cargodeed-registry` by governance | proposal #55 passed: validators rebuilt the source, matched the checksum and voted yes; stored as code 868 |
| Instantiate at the pre-computed address, controller = House, no admin | [8D636329…](https://explore.qore.network/tx/8D636329EFDD418774088A9F17E5C4F76539807C61F08C88618918ECAA788028?network=testnet) |
| Allowlist the registry for the bridge, pinned to code 868 | proposal #56 ([60BAC35D…](https://explore.qore.network/tx/60BAC35D1EB5D812DF2633A6069567E3279B4A9CA8021F2651CADD378332A4FB?network=testnet)) closed without quorum; resubmitted as proposal #57 ([29758378…](https://explore.qore.network/tx/29758378CA6EFFE57F9FC3879728FEC4CDDE7FB7CB07254581D544354C478101?network=testnet)), voting until 30 Nov 07:40 UTC |
| Full shipment with the title on the Native lane, and a mined reverted transaction where neither lane changes | `pnpm deed e2e` |

## Tests

142 tests, all passing in CI. The shared core suite and each contract's own suite run twice, once settling in QOR and once in an ERC-20 stablecoin. The EVM suites run against fake PQC precompiles and a fake bridge, because Foundry's local EVM has neither; real ML-DSA-87 signatures against the real precompiles are covered by `pnpm deed selftest` and the end-to-end run above.

| Suite | Tests | What it covers |
|---|---|---|
| Shared core, run against `CargoDeedHouse` (QOR and fUSD) | 2 × (19 + 4 fuzz) | Classical, forged, wrong-signer and unproven-key refusals; replay; every signed field; bad identifiers and JSON injection; exact payment and token allowance; lock rules; resale chain; refunds; surrender rules |
| Shared core, run against `CargoDeedLedger` (QOR and fUSD) | 2 × (19 + 4 fuzz) | The same, against the EVM-only title |
| `CargoDeedHouse` only (QOR and fUSD) | 2 × 9 | The exact JSON sent to the Native registry for each action; issue, settle and surrender undone when the Native side refuses; one bridge call per action; inactive bridge is an error |
| `CargoDeedLedger` only (QOR and fUSD) | 2 × 6 | Cloned bills, live containers, container reuse after surrender, bounded transfer history |
| Invariants | 4 | Over 6,400 random calls: the contract's balance equals the locked payments, locked payments equal the open offers, deeds stay consistent, no value is created or lost |
| Reentrancy | 2 | A holder and a buyer that try to re-enter on payment: refused and fully undone |
| `cargodeed-registry` (Rust) | 14 | Controller-only writes, cloned bills, live containers, holder checks, terminal surrender, field validation, address normalisation, bounded history, queries |

```sh
cd evm && forge test          # 128 tests
cd native && cargo test       # 14 tests
```

The fuzz tests cover payment conservation for any price, signatures over any other message, random signature bytes and every identifier character.

## Contract reference

`CargoDeedCore` (inherited by both contracts):

| Function | Who calls | Does |
|---|---|---|
| `issueMessage(s, carrier, holder)` | anyone (view) | The exact bytes the carrier signs |
| `issue(s, carrier, holder, carrierSig)` | anyone | Verifies the carrier's ML-DSA-87 signature, creates the deed, records the title |
| `lock(id, price)` | buyer | Locks the price for 24 hours: in `payToken` (approved first), or in QOR sent as value when `payToken` is zero |
| `endorseMessage(id)` | anyone (view) | The exact bytes the holder signs to sell to the locked buyer |
| `settle(id, holderSig)` | anyone | Verifies the holder's signature, records the transfer, pays the holder |
| `surrenderMessage(id)` | anyone (view) | The exact bytes the holder signs to surrender |
| `surrender(id, holderSig)` | anyone | Verifies the holder's signature, marks the deed surrendered |
| `refund(id)` | buyer | Takes the payment back after the offer expired |
| `deeds(id)`, `offers(id)`, `nonces(a)`, `deedCount()`, `totalLocked()`, `payToken()` | anyone (view) | State |

`CargoDeedHouse` adds `registry()`, `probeAtomicity()` (always reverts after a Native refusal, to show atomicity) and the bridge writes. `CargoDeedLedger` adds `record(id)`, `history(id)`, `idByBl(bl)` and the registry rules.

`cargodeed-registry` (Native): execute `issue`, `transfer`, `surrender`, `fail` (controller only); query `config`, `deed`, `by_bl`, `count`, `latest`.

Gas on the testnet, with the real ML-DSA-87 verification (fUSD run receipts): `issue` 574,892, `lock` 125,408 (including the token transfer), `settle` 348,118 (including the payout), `surrender` 232,817. Verifying a 4,627-byte ML-DSA-87 signature is most of `issue`, `settle` and `surrender`; `issue` also stores the shipment record.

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
pnpm window register                    # register the account's ML-DSA-87 key
pnpm deed setup                         # create, fund and register the carrier, exporter and buyer
CARGODEED_MODE=ledger pnpm deed e2e     # the whole shipment against CargoDeedLedger
pnpm deed e2e                           # the whole shipment across both lanes (CargoDeedHouse)
```

Or step by step: `selftest`, `issue`, `lock <id> <qor>`, `attacks <id>`, `settle <id>`, `open <bl>`, `tamper <bl>`, `atomicity`, `surrender <id>`, `status <id>`. `pnpm deed help` lists them.

To deploy your own copy: in `native/`, `pnpm propose-store`, wait for the vote, `pnpm instantiate`, `pnpm propose-allowlist`, wait for the vote; in `evm/`, `pnpm deploy:testnet` (House) or `pnpm deploy:ledger`. The House must be deployed before the registry is instantiated, since the registry's controller is the House.

### Repository map

| Path | What |
|---|---|
| [`evm/src/CargoDeedCore.sol`](evm/src/CargoDeedCore.sol) | Signatures, offers, payment, field rules |
| [`evm/src/CargoDeedHouse.sol`](evm/src/CargoDeedHouse.sol) | Title on the Native lane through the bridge |
| [`evm/src/CargoDeedLedger.sol`](evm/src/CargoDeedLedger.sol) | Title on the EVM lane |
| [`evm/test/`](evm/test) | Foundry suites, invariants, reentrancy, fakes |
| [`evm/scripts/cargodeed.ts`](evm/scripts/cargodeed.ts) | `pnpm deed`: the testnet run |
| [`native/contracts/cargodeed-registry`](native/contracts/cargodeed-registry) | The Native registry and its tests |
| [`native/scripts/`](native/scripts) | Reproducible build, governance proposals, instantiate2 |
| [`demo/`](demo) | Recipient cards, sealed documents (ciphertext only), proof logs |
| [`docs/THREAT_MODEL.md`](docs/THREAT_MODEL.md) | Threats, defences and the checks for each |
| [`docs/cbom/`](docs/cbom) | QoreScan cryptographic inventory and FINMA mapping |
| [`evm/scripts/verify.sh`](evm/scripts/verify.sh) | Independent checks with the `qore` CLI |

## For judges

| Cross-VM requirement | Where |
|---|---|
| An EVM contract atomically calls an approved Native contract | `CargoDeedHouse.settle` → `_recordTransfer` → `_callNative` → `cargodeed-registry` `transfer`, likewise for `issue` and `surrender` |
| Atomic execution shown on testnet | `pnpm deed atomicity`: a mined, reverted transaction where neither lane changes; the House tests where a Native refusal undoes issue, settle and surrender |

| Encrypted Apps requirement | Where |
|---|---|
| ML-KEM-1024 encryption to QoreChain-addressed recipients | `sealToAddresses` to the buyer's and exporter's `qor1` addresses |
| Registered recipient keys | `MsgRegisterKEMKey` in `pnpm deed setup` |
| ML-DSA key binding | Recipient cards signed with ML-DSA-87 + secp256k1, verified against the chain before sealing |
| Client-side encryption and decryption | `pnpm deed issue` seals locally, `pnpm deed open` opens locally |

## Why this can be a business

- **Who pays.** Carriers and freight forwarders pay per deed issued, replacing courier fees for paper sets. Banks and trade finance lenders pay for a title registry where financing the same cargo twice is impossible by construction.
- **Why now.** Carriers are moving to electronic bills of lading by 2030, and those title documents are being signed today with keys that won't survive Q-Day. Switching later means re-issuing title.
- **Why QoreChain.** ML-DSA-87 is mandatory on every Native transaction, and an EVM contract can write to a Native contract atomically. CargoDeed needs both, and trade finance on CosmWasm is on QoreChain's own roadmap for 2028.
- **Where to start.** African SME exporters of cocoa, cashew, sesame and coffee selling to EU and Gulf buyers. They're the ones banks refuse first.
- **What's been tried.** Bank-led blockchain trade platforms (TradeLens, we.trade, Marco Polo, Contour) shut down in 2022 and 2023, on funding and onboarding rather than technology ([S&P Global](https://www.spglobal.com/market-intelligence/en/news-insights/articles/2022/10/trade-finance-industry-remains-hopeful-on-blockchain-despite-failed-projects-72557910)). CargoDeed isn't a consortium: it's one primitive, a title that can't be cloned or forged and moves only against payment, that existing eBL platforms and lenders can build on.

## Limitations

- **Testnet prototype.** Nothing here is audited. The bridge and the Native registry run on `qorechain-diana` only, and cross-VM calls are paused on mainnet.
- **Test money.** fUSD is the testnet's fest stablecoin, with no value and no link to a real dollar. A production version would settle in a regulated stablecoin.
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
