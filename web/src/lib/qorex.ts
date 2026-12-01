import { connectQorex, getQorexNative, hasQorexSignAndBroadcast } from "@qorechain/wallet-adapter";
import { parseAbi, type Address } from "viem";
import { client, deedCount, readDeed } from "./chain";
import { NETWORK, type ContractKey } from "./config";

const CHAIN_ID = NETWORK.chainId as "qorechain-diana";
const PQC_KEYS: Address = "0x0000000000000000000000000000000000000a02";
const ABI = parseAbi(["function pqcKeyStatus(address) view returns (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)"]);

/** The QoreX provider adds getKey (Keplr shape) to what the adapter types. */
type QorexProvider = { getKey(chainId: string): Promise<{ bech32Address: string }> };

export type QorexAvailability = "ready" | "missing" | "outdated";

export function qorexAvailability(): QorexAvailability {
  const provider = getQorexNative();
  if (!provider) return "missing";
  return hasQorexSignAndBroadcast(provider) ? "ready" : "outdated";
}

const CHARSET = "qpzry9x8gf2tvdw0s3jn54khce6mua7l";

/** qor1... to the 0x form the EVM lane and the PQC precompiles use (same 20 bytes). */
export function qorToEvm(bech32: string): Address {
  const data = bech32.slice(bech32.lastIndexOf("1") + 1, -6);
  let acc = 0;
  let bits = 0;
  const out: number[] = [];
  for (const ch of data) {
    const v = CHARSET.indexOf(ch);
    if (v < 0) throw new Error("not a bech32 address");
    acc = (acc << 5) | v;
    bits += 5;
    if (bits >= 8) {
      bits -= 8;
      out.push((acc >> bits) & 0xff);
    }
  }
  if (out.length !== 20) throw new Error("not a 20-byte account");
  return `0x${out.map((b) => b.toString(16).padStart(2, "0")).join("")}` as Address;
}

export interface AccountReport {
  address: string;
  evm: Address;
  keyRegistered: boolean;
  keyProven: boolean;
  keyBytes: number;
  deeds: { key: ContractKey; id: number; bill: string; role: "holder" | "carrier"; surrendered: boolean }[];
}

/** Connects QoreX read-only (no signing), then reads the account's post-quantum status and its deeds. */
export async function connectAndRead(): Promise<AccountReport> {
  const provider = (await connectQorex({ chainId: CHAIN_ID })) as unknown as QorexProvider;
  const { bech32Address } = await provider.getKey(CHAIN_ID);
  const evm = qorToEvm(bech32Address);
  const [registered, , pubkey, proven] = await client.readContract({ address: PQC_KEYS, abi: ABI, functionName: "pqcKeyStatus", args: [evm] });

  const deeds: AccountReport["deeds"] = [];
  for (const key of ["ledger", "house", "ledgerQor"] as ContractKey[]) {
    const n = await deedCount(key);
    const all = await Promise.all(Array.from({ length: n }, (_, i) => readDeed(key, i + 1, false)));
    for (const d of all) {
      if (!d) continue;
      const role = d.holder.toLowerCase() === evm ? "holder" : d.carrier.toLowerCase() === evm ? "carrier" : null;
      if (role) deeds.push({ key, id: d.id, bill: d.shipment?.blNumber ?? "", role, surrendered: d.surrendered });
    }
  }
  return { address: bech32Address, evm, keyRegistered: registered, keyProven: proven, keyBytes: (pubkey.length - 2) / 2, deeds };
}
