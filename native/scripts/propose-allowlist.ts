/**
 * propose-allowlist.ts - submit the governance proposal that lets the CrossVM
 * bridge (0x...0901) call cargodeed-registry, pinned to its code.
 *
 * The crossvm MsgUpdateParams replaces every parameter at once, so it is built
 * from the parameters in force: only the registry target and its pin are
 * added, everything else (other builders' targets included) stays the same.
 * It is encoded directly: the SDK 0.14 composer refuses the live `svm:` target
 * that the chain already holds, and dropping it would change someone else's
 * route.
 *
 *   pnpm propose-allowlist     (after pnpm instantiate)
 */
import { qorechainTypes } from "@qorechain/sdk";
import { MsgSubmitProposal } from "cosmjs-types/cosmos/gov/v1/tx";

import { account, broadcast, net, restGet } from "./chain.js";
import { registryAddress } from "./addresses.js";

async function main(): Promise<void> {
  const n = net();
  if (n.name !== "testnet") throw new Error("This script only proposes on the testnet.");
  const acc = await account();
  const target = registryAddress(acc.cosmos);
  const info = await restGet<{ contract_info: { code_id: string; admin: string } }>(`/cosmwasm/wasm/v1/contract/${target}`);
  if (info.contract_info.admin) throw new Error(`the registry has an admin (${info.contract_info.admin}); refusing`);

  const gov = await restGet<{ account: { base_account?: { address: string }; address?: string } }>(
    "/cosmos/auth/v1beta1/module_accounts/gov",
  );
  const authority = gov.account.base_account?.address ?? gov.account.address;
  if (!authority) throw new Error("Could not read the governance module address");

  type Live = {
    params: Record<string, unknown> & {
      bridge_allowed_targets: string[];
      bridge_target_pins: { target: string; code_id: string; history_len: string }[];
      bridge_svm_strict_cpi?: string[];
    };
  };
  // The endpoint answers with the parameters at the top level (older nodes wrap them in `params`).
  const raw = await restGet<Live & Live["params"]>("/qorechain/crossvm/v1/params");
  const live = raw.params ?? raw;
  const entry = `cosmwasm:${target}`;
  if (live.bridge_allowed_targets.includes(entry)) {
    console.log("The registry is already allowlisted; nothing to do.");
    return;
  }
  if ((live.bridge_svm_strict_cpi ?? []).length > 0) {
    throw new Error("bridge_svm_strict_cpi is set on chain; this encoder would drop it. Stop and update the script.");
  }
  const p = live as Record<string, string | number | boolean>;
  const { MsgUpdateParams } = qorechainTypes.crossvm;
  const value = MsgUpdateParams.fromPartial({
    authority,
    maxMessageSize: String(p.max_message_size),
    maxQueueSize: Number(p.max_queue_size),
    queueTimeoutBlocks: String(p.queue_timeout_blocks),
    enabled: Boolean(p.enabled),
    bridgeAllowedTargets: [...live.bridge_allowed_targets, entry],
    bridgeTargetPins: [
      ...live.bridge_target_pins.map((x) => ({ target: x.target, codeId: x.code_id, historyLen: x.history_len })),
      { target: entry, codeId: info.contract_info.code_id, historyLen: "1" },
    ],
    maxPendingPerSender: Number(p.max_pending_per_sender),
    maxCosmosTxGas: String(p.max_cosmos_tx_gas),
    recordRetentionBlocks: String(p.record_retention_blocks),
    maxBlockWasmGas: String(p.max_block_wasm_gas),
    maxTxWasmShareBps: Number(p.max_tx_wasm_share_bps),
    maxBlockLevelWasmGas: String(p.max_block_level_wasm_gas),
    queueWasmReserveBps: Number(p.queue_wasm_reserve_bps),
    wasmCongestionMaxFactor: Number(p.wasm_congestion_max_factor),
    wasmCongestionTargetBps: Number(p.wasm_congestion_target_bps),
    maxBlockUploadBps: Number(p.max_block_upload_bps),
    maxQueueTimeoutsPerBlock: Number(p.max_queue_timeouts_per_block),
  });
  const update = { typeUrl: "/qorechain.crossvm.v1.MsgUpdateParams", value: MsgUpdateParams.encode(value).finish() };

  const summary =
    `Adds the CargoDeed title registry ${target} (code ${info.contract_info.code_id}, no admin, history_len 1) to ` +
    `bridge_allowed_targets with a pin, so the CargoDeedHouse EVM contract can issue, transfer and surrender ` +
    `post-quantum bills of lading in the same transaction as the ML-DSA-87 check and the payment. The registry ` +
    `accepts writes only from its controller CargoDeedHouse. All other cross-VM parameters and existing targets ` +
    `are unchanged.`;

  const proposal = {
    typeUrl: "/cosmos.gov.v1.MsgSubmitProposal",
    value: MsgSubmitProposal.fromPartial({
      messages: [update],
      initialDeposit: (await restGet<{ params: { min_deposit: { denom: string; amount: string }[] } }>(
        "/cosmos/gov/v1/params/deposit",
      )).params.min_deposit,
      proposer: acc.cosmos,
      metadata: "",
      title: "Testnet: allow cross-VM bridge calls to the CargoDeed title registry",
      summary,
      expedited: false,
    }),
  };
  console.log(`target:   ${entry} (code ${info.contract_info.code_id})`);
  const res = await broadcast([proposal], "3000000", "300000");
  console.log(`submitted: ${res.transactionHash} (height ${res.height})`);
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
