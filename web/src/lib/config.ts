import type { Abi, Address } from "viem";

export const NETWORK = {
  name: "QoreChain testnet",
  chainId: "qorechain-diana",
  evmChainId: 9800,
  rest: "https://api-testnet.qore.host",
  evmRpc: "https://evm-testnet.qore.host",
  explorer: "https://explore.qore.network",
};

export const REPO = "https://github.com/mystiquemide/CargoDeed";
export const FILM = "https://youtu.be/zOxXWlevc30";
export const FEST = "https://build.qorechain.io/p/cargodeed";

export type ContractKey = "ledger" | "ledgerQor" | "house";

export interface DeedContract {
  key: ContractKey;
  label: string;
  short: string;
  address: Address;
  deployBlock: bigint;
  title: "evm" | "native";
  currency: { symbol: string; decimals: number };
}

export const FUSD: Address = "0x97143B771D34ddb9130b807b135Ae675A5a963CA";
export const REGISTRY = "qor1l0uehljc7y0eg68s34nx4n350kqz69x8pj88c05lt2qrgqymqdusgwp8z0";

export const CONTRACTS: Record<ContractKey, DeedContract> = {
  ledger: {
    key: "ledger",
    label: "CargoDeedLedger, settled in fUSD",
    short: "Ledger (fUSD)",
    address: "0x3D2f77E0EF5a3CCBF98e6BA5bF6E10AD3bF0fA88",
    deployBlock: 10968918n,
    title: "evm",
    currency: { symbol: "fUSD", decimals: 6 },
  },
  ledgerQor: {
    key: "ledgerQor",
    label: "CargoDeedLedger v1, settled in QOR",
    short: "Ledger v1 (QOR)",
    address: "0x817a3D3b3F8b3B07fbC9240c7fD717666879a2C2",
    deployBlock: 10964904n,
    title: "evm",
    currency: { symbol: "QOR", decimals: 18 },
  },
  house: {
    key: "house",
    label: "CargoDeedHouse, title on the Native registry",
    short: "House (cross-VM)",
    address: "0x26390E0dbb2DAfB2dFBF39A495c1E7AbD03b4968",
    deployBlock: 10968911n,
    title: "native",
    currency: { symbol: "fUSD", decimals: 6 },
  },
};

export const PARTIES: Record<string, string> = {
  "0xe3f99e667996de34fc3572ed67f2a76223e5e4d1": "Carrier",
  "0x4859803536e9a9b647d2b2228b1aaec0328cc9e7": "Exporter",
  "0x56f2d39f7a50a2987cd8c75314c95e2dad387232": "Buyer",
  "0x29c3d570b87988e66a91be789e46f28d4990cb22": "Relayer",
};

export const evmAddress = (address: string) => `${NETWORK.explorer}/address/${address}?network=testnet`;

export const DEED_ABI = [
  { type: "function", name: "deedCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "totalLocked", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "deeds", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ name: "carrier", type: "address" }, { name: "holder", type: "address" }, { name: "surrendered", type: "bool" }] },
  { type: "function", name: "offers", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ name: "buyer", type: "address" }, { name: "price", type: "uint128" }, { name: "expires", type: "uint64" }] },
  { type: "function", name: "idByBl", stateMutability: "view", inputs: [{ type: "string" }], outputs: [{ type: "uint256" }] },
  {
    type: "function",
    name: "record",
    stateMutability: "view",
    inputs: [{ type: "uint256" }],
    outputs: [
      {
        type: "tuple",
        components: [
          { name: "blNumber", type: "string" },
          { name: "container", type: "string" },
          { name: "goods", type: "string" },
          { name: "quantity", type: "string" },
          { name: "portLoad", type: "string" },
          { name: "portDischarge", type: "string" },
          { name: "docsHash", type: "bytes32" },
          { name: "issuedAt", type: "uint64" },
        ],
      },
    ],
  },
  {
    type: "function",
    name: "history",
    stateMutability: "view",
    inputs: [{ type: "uint256" }],
    outputs: [{ type: "tuple[]", components: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "price", type: "uint128" }, { name: "at", type: "uint64" }] }],
  },
  { type: "event", name: "Issued", inputs: [{ name: "id", type: "uint256", indexed: true }, { name: "carrier", type: "address", indexed: true }, { name: "holder", type: "address", indexed: true }, { name: "blNumber", type: "string", indexed: false }, { name: "docsHash", type: "bytes32", indexed: false }] },
  { type: "event", name: "Locked", inputs: [{ name: "id", type: "uint256", indexed: true }, { name: "buyer", type: "address", indexed: true }, { name: "price", type: "uint256", indexed: false }, { name: "expires", type: "uint64", indexed: false }] },
  { type: "event", name: "Settled", inputs: [{ name: "id", type: "uint256", indexed: true }, { name: "from", type: "address", indexed: true }, { name: "to", type: "address", indexed: true }, { name: "price", type: "uint256", indexed: false }] },
  { type: "event", name: "Surrendered", inputs: [{ name: "id", type: "uint256", indexed: true }, { name: "holder", type: "address", indexed: true }] },
  { type: "event", name: "Refunded", inputs: [{ name: "id", type: "uint256", indexed: true }, { name: "buyer", type: "address", indexed: true }, { name: "price", type: "uint256", indexed: false }] },
] as const satisfies Abi;
