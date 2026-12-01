# CargoDeed threat model

CargoDeed protects one asset: the title to a shipment. Whoever holds the deed owns the cargo, so the questions are who can create a deed, who can move it, and whether payment and title can come apart.

## Assets

| Asset | Where it lives | Why it matters |
|---|---|---|
| The deed (holder, status) | `cargodeed-registry` on the Native lane (or `CargoDeedLedger` on the EVM lane), mirrored in the contract that holds the payment | Ownership of the cargo |
| The buyer's locked payment | `CargoDeedHouse` / `CargoDeedLedger` balance, tracked by `totalLocked` | Paid to the holder only against the title |
| The trade documents | Off chain, in a QoreSeal envelope; only its SHA-256 is on chain | Commercially confidential for years |
| Each party's ML-DSA-87 key | The party's wallet; the public key is registered on chain | The only thing that authorises a title action |

## Actors and trust

- **Carrier.** Trusted to issue a deed only for cargo it actually loaded. CargoDeed proves who issued a deed; it can't prove what is inside the container.
- **Holder (exporter, then buyer).** Controls the deed through its ML-DSA-87 key only.
- **Relayer.** Anyone who submits signed actions and pays gas. Untrusted: it can't change a signed action, and it gains nothing by withholding one, because the signer can submit the same signature through any other relayer.
- **Governance.** Stores the registry code and allowlists it for the bridge, pinned to its code id. After that it has no role: the registry has no admin and no migrate entry point.
- **Attacker.** May hold a stolen or quantum-broken secp256k1 key, record all chain traffic and envelopes, and submit any transaction.

## Threats and defences

| # | Threat | Defence | Where | Checked by |
|---|---|---|---|---|
| T1 | A stolen or quantum-broken classical key moves a deed | Every issue, endorse and surrender needs an ML-DSA-87 signature checked by `pqcVerify` against the key in `pqcKeyStatus`. A secp256k1 signature is never accepted for a title action. | `CargoDeedCore._verify` | `test_IssueRefusesAClassicalOnlySignature`, `pnpm deed attacks` (1), `pnpm deed selftest` |
| T2 | An attacker signs with their own ML-DSA-87 key | The key is read from the chain registry for the named signer, never supplied by the caller | `CargoDeedCore._verify` | `test_IssueRefusesTheWrongSigner`, `test_SettleNeedsTheHoldersKeyNotTheBuyers`, `pnpm deed attacks` (2, 3) |
| T3 | A key registered without proof of possession | `possessionProven` must be true | `CargoDeedCore._verify` | `test_IssueNeedsARegisteredAndProvenKey` |
| T4 | Replay of a signature | Per-signer nonce, spent on every verified action. Messages are domain separated (`CargoDeed:<action>:v1`), bound to the chain id, the contract, the deed, the parties and the price. | `issueMessage`, `endorseMessage`, `surrenderMessage` | `test_IssueSignatureWorksOnce`, `test_IssueSignatureCoversEveryField`, `test_EndorsementCannotBeReplayedOnANewOffer`, `testFuzz_ForeignSignatureRefused` |
| T5 | Cloned bill of lading: the same cargo financed or sold twice | A bill number is accepted once, ever. A container carries at most one live deed. | `cargodeed-registry` `issue`, `CargoDeedLedger._recordIssue` | `cloned_bills_are_refused`, `container_frees_up_after_surrender_but_bl_never_does`, `test_ClonedBillIsRefused`, `test_SecondLiveDeedForAContainerIsRefused`, `pnpm deed attacks` (6, 7) |
| T6 | Payment without title, or title without payment | `settle` pays the holder and writes the transfer through the 0x0901 bridge in one transaction. Any failure on either lane reverts both. | `settle`, `_callNative` | `test_IssueIsUndoneWhenTheNativeSideRefuses`, `test_SettleIsUndoneWhenTheNativeSideRefuses`, `test_SurrenderIsUndoneWhenTheNativeSideRefuses`, `testFuzz_SettleConservesValue`, the invariants, `pnpm deed atomicity` |
| T7 | The registry's rules change after the fact | No admin, no migrate. Governance pins the bridge target to the code id. Only the House can write. | Instantiate, allowlist proposal | `only_the_controller_writes`, the on-chain `contract_info` |
| T8 | Someone other than the House writes to the registry | `info.sender` must equal the controller | Registry `execute` | `only_the_controller_writes` |
| T9 | A transfer or surrender for someone who isn't the holder | The registry checks `holder == from` itself, independent of the House | Registry `transfer`, `surrender` | `only_the_holder_moves_a_live_deed` |
| T10 | A surrendered deed is sold again | `Surrendered` is terminal on both lanes | Registry `live`, `CargoDeedCore._live` | `test_SurrenderIsTerminal`, `issue_transfer_surrender`, `pnpm deed e2e` |
| T11 | JSON injection into the bridge payload | Every string field is 1 to N printable ASCII characters, with no `"` and no `\`, checked on the EVM side and again on the Native side | `CargoDeedCore._ident` and `_text`, registry `ident` and `text` | `test_IssueRefusesJsonInjectionAndBadIdentifiers`, `testFuzz_IdentifierAlphabet`, `bad_fields_are_refused`, `identifiers_accept_only_the_allowed_alphabet`, `pnpm deed attacks` (8) |
| T12 | The bridge is inactive and calls silently "succeed" | An empty reply is treated as an error | `_callNative` | `test_InactiveBridgeIsAnError` |
| T13 | Harvest now, decrypt later on the trade documents | Documents are sealed client side with ML-KEM-1024 + X25519 (QoreSeal hybrid), so they stay safe as long as either holds. Only the envelope hash goes on chain. | `pnpm deed issue` | `pnpm deed open`, `pnpm deed tamper` (non-recipient refused) |
| T14 | A fake encryption key is slipped in for the buyer | The buyer's recipient card binds its encryption keys to the account, signed with its ML-DSA-87 and secp256k1 keys. The card is checked against the keys registered on chain before sealing. | `sealToAddresses` with cards | `pnpm deed setup`, `pnpm deed issue` |
| T15 | The documents are swapped after the deed is issued | The deed stores the envelope's SHA-256. One changed bit breaks both the hash and the decryption. | `docs_hash` | `pnpm deed tamper`, `pnpm deed open` (hash checked against the deed) |
| T16 | Reentrancy during payment | `nonReentrant` on every state-changing function. State and the title write happen before the payment. | `CargoDeedCore` | `test_HolderReenteringOnPaymentUndoesTheSettlement`, `test_BuyerReenteringOnRefundGetsNothingExtra` |
| T17 | The buyer's money is stuck if the holder never endorses | `refund` after `OFFER_TTL` (1 day). The buyer can't pull the money back while the holder may be signing. | `refund` | `test_RefundOnlyAfterExpiryAndOnlyToTheBuyer`, `pnpm deed attacks` (5) |
| T18 | A lock that doesn't actually pay | The price is pulled with `transferFrom` (fUSD) or must equal the QOR sent; a token call must succeed and return true, and QOR sent with a token lock is refused | `CargoDeedCore.lock`, `_tokenCall` | `test_LockNeedsTheExactPayment`, `testFuzz_SettleConservesValue` in both currencies |

## Known issue

| # | Threat | Status |
|---|---|---|
| T19 | A stranger freezes a live deed by locking a zero-price offer and never refunding it | Open in the deployed contracts. `lock` and `surrender` treat any offer as live, even an expired one, and only the offer's buyer can call `refund`. So the holder can't surrender and nobody else can buy, while the attacker pays only gas. It can't be used on the testnet deployment: every deed there is surrendered (the last live one, `CargoDeedLedger` deed #1, was surrendered by its holder on 1 December, [transaction](https://explore.qore.network/tx/0x17e03239b4f9fa8bf454c8aa8e13a34c75d94a9be9245e82fef340928f2839c7?network=testnet)), and only the carrier's ML-DSA-87 key can issue a new one. The fix for the next deployment: in `lock` and `surrender`, refund an expired offer to its buyer and clear it before going on, and refuse a zero price. Found in an external review on 1 December 2026. The House can't be redeployed before the deadline, because a new address needs a new bridge allowlist proposal. |

## Out of scope

- **Physical fraud.** Wrong goods in the container, or a carrier that colludes with the shipper. A post-quantum signature proves who said something, not that it's true.
- **Legal recognition.** An electronic bill of lading is a title document only where the law recognises it (UNCITRAL MLETR, the UK Electronic Trade Documents Act 2023). CargoDeed is a technical prototype on a testnet.
- **Key custody.** Losing an ML-DSA-87 key loses control of the deeds it holds. Rotating keys on chain is supported by QoreChain, and the House always reads the current key.
- **Privacy of the deed itself.** Holders, bill numbers and prices are public on chain. The commercial documents are the confidential part.
- **Governance capture.** A malicious governance majority could allowlist a different contract. It cannot change this registry's code or state.
