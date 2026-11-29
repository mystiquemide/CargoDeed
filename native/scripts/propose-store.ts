/**
 * propose-store.ts - submit the governance proposal that stores
 * cargodeed-registry on chain.
 *
 * Nobody can upload Wasm directly on QoreChain, and MsgStoreCode is also
 * disabled by the circuit breaker. So the proposal carries three messages,
 * all from the governance module: reset the breaker for MsgStoreCode, store
 * the code, trip the breaker again. The code id exists once the vote passes.
 *
 *   pnpm propose-store
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { gzipSync } from "node:zlib";

import { MsgStoreCode } from "cosmjs-types/cosmwasm/wasm/v1/tx";
import { AccessType } from "cosmjs-types/cosmwasm/wasm/v1/types";
import { MsgResetCircuitBreaker, MsgTripCircuitBreaker } from "cosmjs-types/cosmos/circuit/v1/tx";
import { MsgSubmitProposal } from "cosmjs-types/cosmos/gov/v1/tx";

import { account, broadcast, net, restGet } from "./chain.js";

const WASM = process.env.QORE_WASM ?? "artifacts/cargodeed_registry.wasm";
const REPO = "https://github.com/mystiquemide/qorechain-hack";
const STORE = "/cosmwasm.wasm.v1.MsgStoreCode";

async function main(): Promise<void> {
  const n = net();
  if (n.name !== "testnet") throw new Error("This script only proposes on the testnet.");
  const acc = await account();

  const gov = await restGet<{ account: { base_account?: { address: string }; address?: string } }>(
    "/cosmos/auth/v1beta1/module_accounts/gov",
  );
  const authority = gov.account.base_account?.address ?? gov.account.address;
  if (!authority) throw new Error("Could not read the governance module address");
  const params = await restGet<{ params: { min_deposit: { denom: string; amount: string }[] } }>(
    "/cosmos/gov/v1/params/deposit",
  );

  const raw = readFileSync(WASM);
  const sha = createHash("sha256").update(raw).digest("hex");
  const any = (typeUrl: string, value: Uint8Array) => ({ typeUrl, value });

  const messages = [
    any("/cosmos.circuit.v1.MsgResetCircuitBreaker",
      MsgResetCircuitBreaker.encode({ authority, msgTypeUrls: [STORE] }).finish()),
    any(STORE, MsgStoreCode.encode(MsgStoreCode.fromPartial({
      sender: authority,
      wasmByteCode: gzipSync(raw, { level: 9 }),
      instantiatePermission: { permission: AccessType.ACCESS_TYPE_EVERYBODY, addresses: [] },
    })).finish()),
    any("/cosmos.circuit.v1.MsgTripCircuitBreaker",
      MsgTripCircuitBreaker.encode({ authority, msgTypeUrls: [STORE] }).finish()),
  ];

  const summary =
    `Stores cargodeed-registry 0.1.0 (sha256 ${sha}, ${raw.length} bytes, built with cosmwasm/optimizer:0.16.1 ` +
    `from native/ in ${REPO}) for the Build Before Q-Day Cross-VM track. It is the Native-lane title registry of ` +
    `CargoDeed, a post-quantum electronic bill of lading: the CargoDeedHouse EVM contract checks every ML-DSA-87 ` +
    `signature with pqcVerify, moves the payment and writes the title change here through the 0x0901 bridge in the ` +
    `same transaction. It will be instantiated with no admin (never migratable) and one immutable controller, the ` +
    `CargoDeedHouse contract. It refuses a reused bill of lading number, a second live deed for a container, and any ` +
    `transfer or surrender not made for the current holder. A second proposal will add the instance to ` +
    `bridge_allowed_targets with a pin.`;

  const proposal = {
    typeUrl: "/cosmos.gov.v1.MsgSubmitProposal",
    value: MsgSubmitProposal.fromPartial({
      messages,
      initialDeposit: params.params.min_deposit,
      proposer: acc.cosmos,
      metadata: "",
      title: "Testnet: store cargodeed-registry, the Native title registry of CargoDeed (cross-VM bills of lading)",
      summary,
      expedited: false,
    }),
  };

  console.log(`proposer: ${acc.cosmos}`);
  console.log(`wasm:     ${WASM} (${raw.length} bytes, sha256 ${sha})`);
  console.log(`deposit:  ${params.params.min_deposit.map((c) => c.amount + c.denom).join(", ")}`);
  const res = await broadcast([proposal], "20000000", "2000000");
  console.log(`submitted: ${res.transactionHash} (height ${res.height})`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
