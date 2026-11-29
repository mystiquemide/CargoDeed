# How AI was used to build CargoDeed

CargoDeed was built by one person, MystiqueMide, from 29 November to 2 December 2026. MystiqueMide led the project: set the goal and the constraints, made every product, design and release decision, ran all contact with the QoreChain team, and directed Claude Code (Anthropic), used as an engineering agent with shell, chain and GitHub access, through each phase. This file records who decided what, what the agent executed, and the mistakes caught along the way, so a reader can judge the result knowing how it was made.

## Who did what

| Area | MystiqueMide (lead) | Claude Code (agent) |
|---|---|---|
| Research | Set the goal, the prize targets and the filters: one real problem, nothing crowded or generic, no receipts, reports, escrow or auditor ideas | Read the fest rules, prizes, FAQ and all 242 project pages, the founder's interview, the roadmap and the kits; gathered sourced problem data |
| Idea and name | Set the brief, weighed the shortlist and chose trade finance, the cross-VM category and the name CargoDeed | Drafted candidates to that brief and checked each against every fest project, the wider market and name collisions |
| Plan | Set the build order (backend first, frontend last), the proof bar and where planning docs live | Wrote the lean canvas, PRD, technical spec and threat model for review |
| Contracts | Asked for deeper test coverage and more on-chain proof; reviewed | Wrote `cargodeed-registry` (Rust), `CargoDeedCore`, `CargoDeedHouse` and `CargoDeedLedger` (Solidity) with 142 tests, fuzzing and invariants, and fUSD settlement |
| Chain work | Funded the testnet account, got the governance proposals voted through with the QoreChain team, made the repo public | Built the wasm reproducibly, wrote the governance, instantiate2 and demo scripts, ran them on the testnet |
| Site | Chose the Prisma design system, set the brand rules, approved each section, ordered the UX, accessibility and copy audits and the fixes | Built the site to that system, ran the audits, applied the fixes and deployed |
| Docs | Set the README standard (detailed, diagrams, sources, proof); reviewed | Wrote the README, the threat model and this file |

Every on-chain claim in the README was checked against the testnet (REST, EVM RPC or the explorer) before it was written. Keys never left the build machine: they live in gitignored files and were never printed or sent to the model provider's tools.

## Mistakes caught during the build

1. **Native contracts can't be deployed directly.** The first plan assumed a normal upload. Reading the workshop code and the testnet's governance history showed that code is stored only by governance, and only allowlisted contracts can be called through the bridge. The plan changed to two proposals, submitted on day 1 because each vote takes 4 hours.
2. **`MsgStoreCode` is switched off by a circuit breaker.** Found through `/cosmos/circuit/v1/disable_list`. The proposal resets the breaker, stores the code and trips it again, the same pattern earlier projects used.
3. **The first store proposal ran out of gas** (11.7M used against an 8M limit). The limit was raised and the proposal resubmitted.
4. **Two accounts from one mnemonic.** The SDK's native and unified derivations give different `qor1` addresses. Everything was moved to the unified account, so one funded key works on both lanes.
5. **A chicken-and-egg wiring problem.** The House needs the registry's address and the registry needs the House's. Solved with `instantiate2`, whose address can be computed in advance, so no admin setter was needed.
6. **cosmjs's `instantiate2Address` crashed** on the installed bech32 library. The derivation (ADR-028) was reimplemented in a few lines and checked against wasmd's published test vector before any address was trusted.
7. **The SDK's cross-VM params helper refused the chain's live settings.** It rejects an `svm:` target that is already on chain, so using it would have meant deleting another route. The proposal message is encoded directly from the live parameters, changing only CargoDeed's two entries.
8. **A Foundry test checked the wrong call.** `expectRevert` caught a view call made while building the arguments, not the call under test. The test was rewritten. The contract was right.
9. **Stack too deep** in `issue`. Fixed by compiling with `via_ir`, not by weakening the checks.
10. **Mixed-case precompile addresses** failed Solidity's checksum rule and were written in lower case.
11. **A reentrancy test asserted something that can't be observed.** It read a value the attacker stored just before its own call reverted, so the value was always empty. The assertion was removed; the test still proves the re-entry is refused and the refund is undone.
12. **Every testnet transaction was billed half its gas limit**, whatever it used. The CLI now estimates gas instead of sending a fixed 3M limit.
13. **The first fUSD conversion failed** inside the chain's ERC-20 module. The chain's history showed every successful `MsgConvertCoin` uses about 445k gas; the script had set 400k. Raised to 800k.
14. **A test passed for the wrong reason.** A "no allowance" lock succeeded because an approval from an earlier step was still in place. The test now resets the allowance first.
15. **The wasm optimizer couldn't reach crates.io** from inside Docker. Fixed by passing the build machine's CA bundle and proxy into the container.

## What the AI didn't do

It didn't vote on governance, didn't hold or request any mainnet funds, and didn't post on social media or Discord. The human did all communication with the QoreChain team.
