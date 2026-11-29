/**
 * chain.ts - shared setup for the Native scripts.
 *
 * One testnet account is used for both lanes: QORE_MNEMONIC derives the
 * unified account (m/44'/60'/0'/0/0), so the same key is the EVM deployer
 * (0x...) and the Native account (qor1...). Every Native transaction is
 * signed hybrid: secp256k1 + ML-DSA-87.
 */
import { StargateClient } from "@cosmjs/stargate";
import type { EncodeObject } from "@cosmjs/proto-signing";
import { EthNativeSigner, deriveUnifiedAccount, getNetwork, qorechainRegistry, type UnifiedAccount } from "@qorechain/sdk";
import { MsgInstantiateContract, MsgInstantiateContract2, MsgExecuteContract } from "cosmjs-types/cosmwasm/wasm/v1/tx";
import { MsgSubmitProposal, MsgVote } from "cosmjs-types/cosmos/gov/v1/tx";

export type NetworkName = "testnet" | "mainnet";

export function net() {
  const name = (process.env.QORE_NETWORK ?? "testnet") as NetworkName;
  if (name !== "testnet" && name !== "mainnet") throw new Error(`QORE_NETWORK must be testnet or mainnet`);
  const n = getNetwork(name);
  return {
    name,
    chainId: n.chainId,
    rest: process.env.QORE_REST_URL?.trim() || n.endpoints.rest,
    rpc: process.env.QORE_RPC_URL?.trim() || n.endpoints.rpc,
  };
}

export function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) throw new Error(`Set ${name} in .env`);
  return value;
}

export async function account(): Promise<UnifiedAccount> {
  return deriveUnifiedAccount(requireEnv("QORE_MNEMONIC"), 0);
}

export async function restGet<T>(path: string): Promise<T> {
  const res = await fetch(`${net().rest}${path}`);
  const body = (await res.json()) as T & { message?: string };
  if (!res.ok) throw new Error(`${path}: HTTP ${res.status} ${body.message ?? ""}`);
  return body;
}

async function sequence(address: string): Promise<{ accountNumber: bigint; sequence: bigint }> {
  const body = await restGet<{ account?: Record<string, unknown> }>(`/cosmos/auth/v1beta1/accounts/${address}`);
  const acc = (body.account?.base_account ?? body.account ?? {}) as Record<string, string>;
  return { accountNumber: BigInt(acc.account_number ?? "0"), sequence: BigInt(acc.sequence ?? "0") };
}

/** Sign hybrid and broadcast. Throws if the chain rejects the transaction. */
export const registry = () =>
  qorechainRegistry([]);

export async function broadcast(messages: EncodeObject[], gas = "3000000", feeUqor = "300000") {
  const n = net();
  const acc = await account();
  const registry = qorechainRegistry([
    ["/cosmwasm.wasm.v1.MsgInstantiateContract", MsgInstantiateContract],
    ["/cosmwasm.wasm.v1.MsgInstantiateContract2", MsgInstantiateContract2],
    ["/cosmwasm.wasm.v1.MsgExecuteContract", MsgExecuteContract],
    ["/cosmos.gov.v1.MsgSubmitProposal", MsgSubmitProposal],
    ["/cosmos.gov.v1.MsgVote", MsgVote],
  ]);
  const signer = new EthNativeSigner(acc, { signMode: "hybrid", rest: n.rest, registry });
  const transport = await StargateClient.connect(n.rpc);
  try {
    const res = await signer.signAndBroadcast(transport, {
      chainId: n.chainId,
      ...(await sequence(acc.cosmos)),
      fee: { amount: [{ denom: "uqor", amount: feeUqor }], gas },
      messages,
    });
    if (res.code !== 0) throw new Error(`tx ${res.transactionHash} failed (code ${res.code}): ${res.rawLog}`);
    return res;
  } finally {
    transport.disconnect();
  }
}
