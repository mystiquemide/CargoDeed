/**
 * instantiate.ts - create the registry at its predicted address, with the
 * CargoDeedHouse EVM contract as its only controller and no admin.
 *
 *   pnpm instantiate        (after the store proposal passed)
 */
import { toUtf8 } from "@cosmjs/encoding";
import { MsgInstantiateContract2 } from "cosmjs-types/cosmwasm/wasm/v1/tx";

import { account, broadcast, requireEnv, restGet } from "./chain.js";
import { SALT, evmToNative, registryAddress, wasmChecksum } from "./addresses.js";

/** The code id whose on-chain checksum is our wasm's (newest first). */
export async function ourCodeId(): Promise<bigint> {
  const want = Buffer.from(wasmChecksum()).toString("hex");
  const res = await restGet<{ code_infos: { code_id: string; data_hash: string }[] }>(
    "/cosmwasm/wasm/v1/code?pagination.reverse=true&pagination.limit=50",
  );
  const hit = res.code_infos.find((c) => c.data_hash.toLowerCase() === want);
  if (!hit) throw new Error(`no stored code with checksum ${want} yet: has the store proposal passed?`);
  return BigInt(hit.code_id);
}

async function main(): Promise<void> {
  const acc = await account();
  const house = requireEnv("HOUSE_ADDRESS");
  const controller = evmToNative(house);
  const codeId = process.env.QORE_CODE_ID ? BigInt(process.env.QORE_CODE_ID) : await ourCodeId();
  const expected = registryAddress(acc.cosmos);

  const msg = {
    typeUrl: "/cosmwasm.wasm.v1.MsgInstantiateContract2",
    value: MsgInstantiateContract2.fromPartial({
      sender: acc.cosmos,
      admin: "",
      codeId,
      label: "cargodeed-registry",
      msg: toUtf8(JSON.stringify({ controller })),
      funds: [],
      salt: SALT,
      fixMsg: false,
    }),
  };
  console.log(`code id:    ${codeId}`);
  console.log(`controller: ${controller} (CargoDeedHouse ${house})`);
  console.log(`expected:   ${expected}`);
  const res = await broadcast([msg], "3000000", "300000");
  console.log(`tx:         ${res.transactionHash}`);
  const info = await restGet<{ contract_info: { code_id: string; admin: string } }>(`/cosmwasm/wasm/v1/contract/${expected}`);
  console.log(`on chain:   code ${info.contract_info.code_id}, admin "${info.contract_info.admin}"`);
}

if (import.meta.url === `file://${process.argv[1]}`) {
  main().catch((err: unknown) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  });
}
