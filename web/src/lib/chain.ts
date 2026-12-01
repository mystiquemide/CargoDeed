import { createPublicClient, defineChain, http, type Address, type Hex } from "viem";
import { CONTRACTS, DEED_ABI, NETWORK, REGISTRY, type ContractKey } from "./config";

export const diana = defineChain({
  id: NETWORK.evmChainId,
  name: NETWORK.name,
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [NETWORK.evmRpc] } },
});

export const client = createPublicClient({ chain: diana, transport: http(NETWORK.evmRpc, { batch: true }) });

const ZERO = "0x0000000000000000000000000000000000000000";

export interface Shipment {
  blNumber: string;
  container: string;
  goods: string;
  quantity: string;
  portLoad: string;
  portDischarge: string;
  docsHash: string;
  issuedAt?: number;
}

export interface DeedEvent {
  kind: "Issued" | "Locked" | "Settled" | "Surrendered" | "Refunded";
  tx: Hex;
  block: bigint;
  args: Record<string, unknown>;
}

export interface DeedView {
  contract: ContractKey;
  id: number;
  carrier: Address;
  holder: Address;
  surrendered: boolean;
  offer: { buyer: Address; price: bigint; expires: number } | null;
  shipment: Shipment | null;
  events: DeedEvent[];
}

export async function deedCount(key: ContractKey): Promise<number> {
  const n = await client.readContract({ address: CONTRACTS[key].address, abi: DEED_ABI, functionName: "deedCount" });
  return Number(n);
}

async function nativeQuery<T>(query: object): Promise<T | null> {
  const q = btoa(JSON.stringify(query));
  const res = await fetch(`${NETWORK.rest}/cosmwasm/wasm/v1/contract/${REGISTRY}/smart/${q}`);
  if (!res.ok) return null;
  const body = (await res.json()) as { data?: T };
  return body.data ?? null;
}

export async function eventsOf(key: ContractKey, id?: number): Promise<DeedEvent[]> {
  const c = CONTRACTS[key];
  const latest = await client.getBlockNumber();
  const step = 9_999n;
  const ranges: [bigint, bigint][] = [];
  for (let from = c.deployBlock; from <= latest; from += step + 1n) {
    ranges.push([from, from + step > latest ? latest : from + step]);
  }
  const chunks = await Promise.all(
    ranges.map(([fromBlock, toBlock]) =>
      client.getContractEvents({
        address: c.address,
        abi: DEED_ABI,
        fromBlock,
        toBlock,
        ...(id !== undefined ? { args: { id: BigInt(id) } } : {}),
      }),
    ),
  );
  return chunks
    .flat()
    .map((l) => ({ kind: l.eventName as DeedEvent["kind"], tx: l.transactionHash as Hex, block: l.blockNumber as bigint, args: l.args as Record<string, unknown> }))
    .sort((a, b) => (a.block < b.block ? -1 : a.block > b.block ? 1 : 0));
}

async function readShipment(key: ContractKey, id: number): Promise<Shipment | null> {
  const c = CONTRACTS[key];
  if (c.title === "evm") {
    const r = await client.readContract({ address: c.address, abi: DEED_ABI, functionName: "record", args: [BigInt(id)] });
    return { ...r, docsHash: r.docsHash.slice(2), issuedAt: Number(r.issuedAt) };
  }
  const d = await nativeQuery<{ bl_number: string; container: string; goods: string; quantity: string; port_load: string; port_discharge: string; docs_hash: string }>({ deed: { id } });
  return d ? { blNumber: d.bl_number, container: d.container, goods: d.goods, quantity: d.quantity, portLoad: d.port_load, portDischarge: d.port_discharge, docsHash: d.docs_hash } : null;
}

/** Reads a deed. All reads run in parallel; pass withEvents = false when the history isn't shown. */
/** QoreChain's explorer indexes Cosmos transaction hashes; an EVM transaction is wrapped in one. */
export async function cosmosTxHash(evmHash: string): Promise<string | null> {
  const q = encodeURIComponent(`ethereum_tx.ethereumTxHash='${evmHash}'`);
  const res = await fetch(`${NETWORK.rest}/cosmos/tx/v1beta1/txs?query=${q}&pagination.limit=1`);
  if (!res.ok) return null;
  const body = (await res.json()) as { tx_responses?: { txhash: string }[] };
  return body.tx_responses?.[0]?.txhash ?? null;
}

export async function readDeed(key: ContractKey, id: number, withEvents = true): Promise<DeedView | null> {
  const c = CONTRACTS[key];
  const [[carrier, holder, surrendered], [buyer, price, expires], shipment, events] = await Promise.all([
    client.readContract({ address: c.address, abi: DEED_ABI, functionName: "deeds", args: [BigInt(id)] }),
    client.readContract({ address: c.address, abi: DEED_ABI, functionName: "offers", args: [BigInt(id)] }),
    readShipment(key, id).catch(() => null),
    withEvents ? eventsOf(key, id) : Promise.resolve([] as DeedEvent[]),
  ]);
  if (holder === ZERO) return null;

  return {
    contract: key,
    id,
    carrier,
    holder,
    surrendered,
    offer: buyer === ZERO ? null : { buyer, price, expires: Number(expires) },
    shipment,
    events,
  };
}

export async function findByBill(key: ContractKey, bill: string): Promise<number | null> {
  const c = CONTRACTS[key];
  if (c.title === "native") {
    const d = await nativeQuery<{ id: number }>({ by_bl: { bl_number: bill.trim() } });
    return d?.id ?? null;
  }
  const id = await client.readContract({ address: c.address, abi: DEED_ABI, functionName: "idByBl", args: [bill.trim()] }).catch(() => 0n);
  return id === 0n ? null : Number(id);
}

/** Every deed whose documents hash matches, across all contracts. */
export async function findByDocsHash(hash: string): Promise<{ key: ContractKey; id: number; bill: string }[]> {
  const want = hash.toLowerCase().replace(/^0x/, "");
  const hits: { key: ContractKey; id: number; bill: string }[] = [];
  for (const key of ["ledger", "ledgerQor"] as ContractKey[]) {
    const c = CONTRACTS[key];
    const n = await deedCount(key);
    const records = await Promise.all(
      Array.from({ length: n }, (_, i) => client.readContract({ address: c.address, abi: DEED_ABI, functionName: "record", args: [BigInt(i + 1)] })),
    );
    records.forEach((r, i) => {
      if (r.docsHash.slice(2).toLowerCase() === want) hits.push({ key, id: i + 1, bill: r.blNumber });
    });
  }
  // Cross-VM deeds keep their record on the Native registry.
  const houseCount = await deedCount("house");
  const native = await Promise.all(
    Array.from({ length: houseCount }, (_, i) => nativeQuery<{ bl_number: string; docs_hash: string }>({ deed: { id: i + 1 } })),
  );
  native.forEach((d, i) => {
    if (d && d.docs_hash.toLowerCase().replace(/^0x/, "") === want) hits.push({ key: "house", id: i + 1, bill: d.bl_number });
  });
  return hits;
}

export async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = await crypto.subtle.digest("SHA-256", bytes);
  return Array.from(new Uint8Array(digest), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** The envelope bytes inside a `qoreseal:` text file (base64url, no padding). */
export function envelopeBytes(text: string): Uint8Array<ArrayBuffer> {
  const body = text.trim().replace(/^qoreseal:/, "");
  const b64 = body.replace(/-/g, "+").replace(/_/g, "/") + "===".slice((body.length + 3) % 4);
  return Uint8Array.from(atob(b64), (ch) => ch.charCodeAt(0));
}
