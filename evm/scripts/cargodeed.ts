/**
 * cargodeed.ts - run CargoDeed end to end on the QoreChain testnet.
 *
 * Four parties, each a real testnet account with its own mnemonic:
 *   relayer   the deployer (QORE_MNEMONIC): pays fees and submits signed actions
 *   carrier   issues deeds (signs with ML-DSA-87)
 *   exporter  first holder; endorses the deed to the buyer (signs with ML-DSA-87)
 *   buyer     locks the payment, opens the sealed documents, surrenders the deed
 *
 * The parties' mnemonics live in secrets/parties.json (gitignored).
 *
 *   pnpm deed help
 */
import { createHash } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

import { StargateClient } from "@cosmjs/stargate";
import { BinaryWriter } from "cosmjs-types/binary";
import { Coin } from "cosmjs-types/cosmos/base/v1beta1/coin";
import type { EncodeObject } from "@cosmjs/proto-signing";
import {
  EthNativeSigner,
  buildRegisterPqcKeyMsg,
  deriveUnifiedAccount,
  fetchEvmWindow,
  fetchPqcStatus,
  generateMnemonic,
  generatePqcKeypair,
  getNetwork,
  msg as qmsg,
  openEvmWindowMsg,
  pqcSign,
  qorechainRegistry,
  signProofOfPossession,
  type UnifiedAccount,
} from "@qorechain/sdk";
import { classicalKeyFromPrivate } from "@qorechain/qoresign";
import {
  deriveSealKeys,
  envelopeFromText,
  envelopeToText,
  open as openEnvelope,
  signRecipientCard,
  verifyRecipientCard,
  type RecipientCard,
} from "@qorechain/qoreseal";
import { fetchKemKey, sealToAddresses } from "@qorechain/qoreseal/network";
import {
  createPublicClient,
  createWalletClient,
  defineChain,
  http,
  parseUnits,
  formatUnits,
  zeroAddress,
  toHex,
  keccak256,
  getAddress,
  type Hex,
  type Abi,
  BaseError,
  ContractFunctionRevertedError,
} from "viem";
import { privateKeyToAccount, sign as ecdsaSign } from "viem/accounts";

// ------------------------------------------------------------------- config

const NET = getNetwork("testnet");
const REST = process.env.QORE_REST_URL?.trim() || NET.endpoints.rest;
const RPC = process.env.QORE_RPC_URL?.trim() || NET.endpoints.rpc;
const EVM_RPC = process.env.QORE_EVM_RPC?.trim() || "https://evm-testnet.qore.host";
const CHAIN_ID = NET.chainId;
const EXPLORER = "https://explore.qore.network/tx/";
const PURPOSE = "cargodeed-docs";
const ROOT = path.resolve(path.dirname(new URL(import.meta.url).pathname), "..");
const SECRETS = path.join(ROOT, "secrets");
const PARTIES_FILE = path.join(SECRETS, "parties.json");
const DEMO = path.resolve(ROOT, "..", "demo");
const CARDS = path.join(DEMO, "cards");
const DOCS = path.join(DEMO, "documents");

const chain = defineChain({
  id: 9800,
  name: "QoreChain Diana testnet",
  nativeCurrency: { name: "QOR", symbol: "QOR", decimals: 18 },
  rpcUrls: { default: { http: [EVM_RPC] } },
});
const pub = createPublicClient({ chain, transport: http(EVM_RPC) });

const PARTY_NAMES = ["carrier", "exporter", "buyer"] as const;
type PartyName = (typeof PARTY_NAMES)[number] | "relayer";

const c = { b: (s: string) => `\x1b[1m${s}\x1b[0m`, g: (s: string) => `\x1b[32m${s}\x1b[0m`, r: (s: string) => `\x1b[31m${s}\x1b[0m`, d: (s: string) => `\x1b[2m${s}\x1b[0m` };

/** house: title on the Native lane through the bridge. ledger: title on the EVM lane. */
const MODE = (process.env.CARGODEED_MODE ?? "house") as "house" | "ledger";

function target(): Hex {
  const name = MODE === "ledger" ? "LEDGER_ADDRESS" : "HOUSE_ADDRESS";
  const h = process.env[name]?.trim() as Hex | undefined;
  if (!h || !/^0x[0-9a-fA-F]{40}$/.test(h)) throw new Error(`Set ${name} in .env`);
  return h;
}

function registry(): string {
  const r = process.env.REGISTRY_CONTRACT?.trim();
  if (!r) throw new Error("Set REGISTRY_CONTRACT in .env");
  return r;
}

// -------------------------------------------------------------------- abi

const SHIPMENT = {
  type: "tuple",
  name: "s",
  components: [
    { name: "blNumber", type: "string" },
    { name: "container", type: "string" },
    { name: "goods", type: "string" },
    { name: "quantity", type: "string" },
    { name: "portLoad", type: "string" },
    { name: "portDischarge", type: "string" },
    { name: "docsHash", type: "bytes32" },
  ],
} as const;

const ABI = [
  { type: "function", name: "issueMessage", stateMutability: "view", inputs: [SHIPMENT, { name: "carrier", type: "address" }, { name: "holder", type: "address" }], outputs: [{ type: "bytes" }] },
  { type: "function", name: "endorseMessage", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }], outputs: [{ type: "bytes" }] },
  { type: "function", name: "surrenderMessage", stateMutability: "view", inputs: [{ name: "id", type: "uint256" }], outputs: [{ type: "bytes" }] },
  { type: "function", name: "issue", stateMutability: "nonpayable", inputs: [SHIPMENT, { name: "carrier", type: "address" }, { name: "holder", type: "address" }, { name: "carrierSig", type: "bytes" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "lock", stateMutability: "payable", inputs: [{ name: "id", type: "uint256" }, { name: "price", type: "uint128" }], outputs: [] },
  { type: "function", name: "payToken", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] },
  { type: "error", name: "BadPayment", inputs: [] },
  { type: "function", name: "settle", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "holderSig", type: "bytes" }], outputs: [] },
  { type: "function", name: "surrender", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "holderSig", type: "bytes" }], outputs: [] },
  { type: "function", name: "refund", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }], outputs: [] },
  { type: "function", name: "probeAtomicity", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "deedCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "deeds", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ name: "carrier", type: "address" }, { name: "holder", type: "address" }, { name: "surrendered", type: "bool" }] },
  { type: "function", name: "offers", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ name: "buyer", type: "address" }, { name: "price", type: "uint128" }, { name: "expires", type: "uint64" }] },
  { type: "function", name: "registry", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "totalLocked", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "idByBl", stateMutability: "view", inputs: [{ type: "string" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "record", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "tuple", components: [{ name: "blNumber", type: "string" }, { name: "container", type: "string" }, { name: "goods", type: "string" }, { name: "quantity", type: "string" }, { name: "portLoad", type: "string" }, { name: "portDischarge", type: "string" }, { name: "docsHash", type: "bytes32" }, { name: "issuedAt", type: "uint64" }] }] },
  { type: "function", name: "history", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ type: "tuple[]", components: [{ name: "from", type: "address" }, { name: "to", type: "address" }, { name: "price", type: "uint128" }, { name: "at", type: "uint64" }] }] },
  { type: "error", name: "DuplicateBl", inputs: [{ name: "blNumber", type: "string" }] },
  { type: "error", name: "ContainerLive", inputs: [{ name: "container", type: "string" }] },
  { type: "error", name: "HistoryFull", inputs: [{ name: "id", type: "uint256" }] },
  { type: "error", name: "KeyNotRegistered", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "KeyNotProven", inputs: [{ name: "account", type: "address" }] },
  { type: "error", name: "BadPqcSignature", inputs: [] },
  { type: "error", name: "BadField", inputs: [] },
  { type: "error", name: "BadAddress", inputs: [] },
  { type: "error", name: "UnknownDeed", inputs: [] },
  { type: "error", name: "DeedSurrendered", inputs: [] },
  { type: "error", name: "OfferExists", inputs: [] },
  { type: "error", name: "NoOffer", inputs: [] },
  { type: "error", name: "OfferExpired", inputs: [] },
  { type: "error", name: "OfferLive", inputs: [] },
  { type: "error", name: "NotBuyer", inputs: [] },
  { type: "error", name: "BuyerIsHolder", inputs: [] },
  { type: "error", name: "BridgeCallFailed", inputs: [{ name: "reason", type: "bytes" }] },
  { type: "error", name: "BridgeNotActive", inputs: [] },
  { type: "error", name: "TransferFailed", inputs: [] },
  { type: "error", name: "Reentrancy", inputs: [] },
] as const satisfies Abi;

const PQC_ABI = [
  { type: "function", name: "pqcVerify", stateMutability: "view", inputs: [{ type: "bytes" }, { type: "bytes" }, { type: "bytes" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "pqcKeyStatus", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "bool" }, { type: "uint8" }, { type: "bytes" }, { type: "bool" }] },
] as const satisfies Abi;

// ---------------------------------------------------------------- parties

interface Party {
  name: PartyName;
  mnemonic: string;
  acc: UnifiedAccount;
}

function loadMnemonics(): Record<string, string> {
  if (!existsSync(PARTIES_FILE)) return {};
  return JSON.parse(readFileSync(PARTIES_FILE, "utf8"));
}

async function party(name: PartyName): Promise<Party> {
  const mnemonic = name === "relayer" ? process.env.QORE_MNEMONIC?.trim() : loadMnemonics()[name];
  if (!mnemonic) throw new Error(name === "relayer" ? "Set QORE_MNEMONIC in .env" : `no ${name} yet: run  pnpm deed setup`);
  return { name, mnemonic, acc: await deriveUnifiedAccount(mnemonic, 0) };
}

function sealKeys(p: Party) {
  return deriveSealKeys({ mnemonic: p.mnemonic, index: 0 });
}

// ---------------------------------------------------------- native lane I/O

async function getJson<T>(p: string): Promise<T | null> {
  const r = await fetch(`${REST}${p}`);
  return r.ok ? ((await r.json()) as T) : null;
}

async function uqor(address: string): Promise<bigint> {
  const b = await getJson<{ balance?: { amount: string } }>(`/cosmos/bank/v1beta1/balances/${address}/by_denom?denom=uqor`);
  return BigInt(b?.balance?.amount ?? "0");
}

async function nativeTx(
  p: Party,
  messages: EncodeObject[],
  mode: "hybrid" | "classical" = "hybrid",
  gas = "800000",
  extraTypes: [string, never][] = [],
): Promise<string> {
  const info = await getJson<{ account: Record<string, unknown> }>(`/cosmos/auth/v1beta1/accounts/${p.acc.cosmos}`);
  if (!info) throw new Error(`${p.name} (${p.acc.cosmos}) does not exist on chain yet: fund it first`);
  const a = ((info.account.base_account ?? info.account) as Record<string, string>);
  const signer = new EthNativeSigner(p.acc, { signMode: mode, rest: REST, registry: qorechainRegistry(extraTypes) });
  const transport = await StargateClient.connect(RPC);
  try {
    const res = await signer.signAndBroadcast(transport, {
      chainId: CHAIN_ID,
      accountNumber: BigInt(a.account_number ?? "0"),
      sequence: BigInt(a.sequence ?? "0"),
      fee: { amount: [{ denom: "uqor", amount: String(BigInt(gas) / 8n) }], gas },
      messages,
    });
    if (res.code !== 0) throw new Error(`refused (code ${res.code}): ${res.rawLog}`);
    return res.transactionHash;
  } finally {
    transport.disconnect();
  }
}

async function registryQuery<T>(query: object): Promise<T | null> {
  const q = Buffer.from(JSON.stringify(query)).toString("base64");
  const r = await getJson<{ data: T }>(`/cosmwasm/wasm/v1/contract/${registry()}/smart/${q}`);
  return r?.data ?? null;
}

/** One deed's title record, from whichever lane holds it. */
interface Title {
  id: number;
  bl_number: string;
  container: string;
  docs_hash: string;
  holder: string;
  status: string;
  transfers: number;
}

async function titleOf(id: number): Promise<Title | null> {
  if (MODE === "house") {
    const d = await registryQuery<{ id: number; bl_number: string; container: string; docs_hash: string; holder: string; status: string; history: unknown[] }>({ deed: { id } });
    return d ? { ...d, transfers: d.history.length } : null;
  }
  const [, holder, surrendered] = await pub.readContract({ address: target(), abi: ABI, functionName: "deeds", args: [BigInt(id)] });
  if (holder === "0x0000000000000000000000000000000000000000") return null;
  const r = await pub.readContract({ address: target(), abi: ABI, functionName: "record", args: [BigInt(id)] });
  const h = await pub.readContract({ address: target(), abi: ABI, functionName: "history", args: [BigInt(id)] });
  return { id, bl_number: r.blNumber, container: r.container, docs_hash: r.docsHash.slice(2), holder: holder.toLowerCase(), status: surrendered ? "surrendered" : "issued", transfers: h.length };
}

async function titleByBl(bl: string): Promise<Title | null> {
  if (MODE === "house") {
    const d = await registryQuery<{ id: number }>({ by_bl: { bl_number: bl } });
    return d ? titleOf(d.id) : null;
  }
  const id = await pub.readContract({ address: target(), abi: ABI, functionName: "idByBl", args: [bl] });
  return id === 0n ? null : titleOf(Number(id));
}

// ---------------------------------------------------------------- currency

const ERC20_ABI = [
  { type: "function", name: "balanceOf", stateMutability: "view", inputs: [{ type: "address" }], outputs: [{ type: "uint256" }] },
  { type: "function", name: "approve", stateMutability: "nonpayable", inputs: [{ type: "address" }, { type: "uint256" }], outputs: [{ type: "bool" }] },
  { type: "function", name: "symbol", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
  { type: "function", name: "decimals", stateMutability: "view", inputs: [], outputs: [{ type: "uint8" }] },
] as const satisfies Abi;

/** The contract's payment currency: QOR, or an ERC-20 such as fUSD. */
async function currency() {
  const token = await pub.readContract({ address: target(), abi: ABI, functionName: "payToken" });
  if (token === zeroAddress) return { token, symbol: "QOR", decimals: 18 };
  const [symbol, decimals] = await Promise.all([
    pub.readContract({ address: token, abi: ERC20_ABI, functionName: "symbol" }),
    pub.readContract({ address: token, abi: ERC20_ABI, functionName: "decimals" }),
  ]);
  return { token, symbol, decimals };
}

async function balanceIn(token: Hex, who: Hex): Promise<bigint> {
  return token === zeroAddress ? pub.getBalance({ address: who }) : pub.readContract({ address: token, abi: ERC20_ABI, functionName: "balanceOf", args: [who] });
}

/** MsgConvertCoin (cosmos.evm.erc20.v1): bank coin -> ERC-20 on the EVM lane.
 *  Fields: coin = 1, receiver (0x) = 2, sender (qor1) = 3. Encoded by hand:
 *  cosmjs-types has no erc20 module. */
const MsgConvertCoin = {
  encode(m: { coin: { denom: string; amount: string }; receiver: string; sender: string }, w = BinaryWriter.create()) {
    Coin.encode(Coin.fromPartial(m.coin), w.uint32(10).fork()).ldelim();
    w.uint32(18).string(m.receiver);
    w.uint32(26).string(m.sender);
    return w;
  },
  decode(): never {
    throw new Error("decode not needed");
  },
  fromPartial<T>(m: T): T {
    return m;
  },
};

/** Make sure `to` holds `amount` of the ERC-20 form of `token`, converting
 *  the relayer's bank coins (the faucet pays fest tokens as bank coins). */
async function ensureErc20(token: Hex, to: Hex, amount: bigint): Promise<void> {
  const have = await balanceIn(token, to);
  if (have >= amount) return;
  const relayer = await party("relayer");
  const denom = `erc20:${getAddress(token)}`;
  const need = (amount - have).toString();
  const h = await nativeTx(relayer, [{ typeUrl: "/cosmos.evm.erc20.v1.MsgConvertCoin", value: { coin: { denom, amount: need }, receiver: to, sender: relayer.acc.cosmos } }], "hybrid", "800000", [["/cosmos.evm.erc20.v1.MsgConvertCoin", MsgConvertCoin as never]]);
  console.log(c.d(`  converted ${need} ${denom} from the relayer's bank coins to ERC-20 for ${to}  ${tx(h)}`));
  proof("convert", { denom, amount: need, receiver: to, tx: h, explorer: tx(h) });
  await new Promise((ok) => setTimeout(ok, 7000));
}

// ------------------------------------------------------------------- proof

const PROOF_DIR = path.join(DEMO, "proof");
let proofFile: string | undefined;

/** Append one step to the run's proof file (demo/proof/<mode>-<time>.json). */
function proof(step: string, entry: Record<string, unknown>): void {
  mkdirSync(PROOF_DIR, { recursive: true });
  proofFile ??= process.env.PROOF_FILE ?? path.join(PROOF_DIR, `${MODE}-${new Date().toISOString().replace(/[:.]/g, "-")}.json`);
  const log = existsSync(proofFile) ? JSON.parse(readFileSync(proofFile, "utf8")) : { mode: MODE, contract: target(), chain: CHAIN_ID, steps: [] };
  log.steps.push({ step, at: new Date().toISOString(), ...entry });
  writeFileSync(proofFile, JSON.stringify(log, null, 2) + "\n");
}

// ------------------------------------------------------------- evm lane I/O

async function ensureWindow(p: Party, txs = 4): Promise<void> {
  const w = await fetchEvmWindow({ rest: REST, address: p.acc.cosmos });
  if (w.found && w.live && Number(w.remainingTxs) >= 1 && Number(w.remainingBlocks) > 30) return;
  // Each admitted tx may consume value + gas x fee cap: 3,000,000 gas at 250 gwei = 0.75 QOR.
  const perTx = 3_000_000n * 250_000_000_000n / 1_000_000_000_000n; // in uqor
  const valueBudget = BigInt(Math.round(Number(process.env.WINDOW_VALUE_QOR ?? "0") * 1e6));
  const m = openEvmWindowMsg({ sender: p.acc.cosmos, blocks: 1200n, maxTxs: BigInt(txs), maxValue: perTx * BigInt(txs) + valueBudget });
  const tx = await nativeTx(p, [m]);
  console.log(c.d(`  ${p.name}: EVM window opened for ${txs} txs (${EXPLORER}${tx}?network=testnet)`));
  await new Promise((ok) => setTimeout(ok, 7000));
}

function wallet(p: Party) {
  return createWalletClient({ chain, transport: http(EVM_RPC), account: privateKeyToAccount(p.acc.privateKey as Hex) });
}

async function send(p: Party, functionName: string, args: readonly unknown[], value = 0n): Promise<Hex> {
  const w = wallet(p);
  // The testnet bills at least half the gas limit, so the limit is the estimate plus 30%, not a flat 3M.
  const est = await pub.estimateContractGas({ address: target(), abi: ABI, functionName: functionName as never, args: args as never, value, account: w.account });
  const hash = await w.writeContract({ address: target(), abi: ABI, functionName: functionName as never, args: args as never, value, gas: (est * 13n) / 10n });
  const rcpt = await pub.waitForTransactionReceipt({ hash });
  if (rcpt.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
  proof(functionName, { from: p.name, tx: hash, block: Number(rcpt.blockNumber), gasUsed: Number(rcpt.gasUsed), explorer: tx(hash) });
  return hash;
}

/** Run the call as a simulation and return the revert reason (or "ok"). */
async function dryRun(from: Hex, functionName: string, args: readonly unknown[], value = 0n): Promise<string> {
  try {
    await pub.simulateContract({ address: target(), abi: ABI, functionName: functionName as never, args: args as never, account: from, value, gas: 3_000_000n });
    return "ok";
  } catch (e) {
    if (e instanceof BaseError) {
      const revert = e.walk((x) => x instanceof ContractFunctionRevertedError);
      if (revert instanceof ContractFunctionRevertedError) {
        const name = revert.data?.errorName ?? revert.reason ?? "reverted";
        if (name === "BridgeCallFailed") {
          const raw = String(revert.data?.args?.[0] ?? "");
          const text = Buffer.from(raw.replace(/^0x/, ""), "hex").toString("utf8").replace(/[^\x20-\x7e]/g, "");
          return `BridgeCallFailed: ${text || raw}`;
        }
        return name;
      }
      return e.shortMessage;
    }
    return String(e);
  }
}

const sha256Hex = (b: Uint8Array) => ("0x" + createHash("sha256").update(b).digest("hex")) as Hex;
const tx = (h: string) => `${EXPLORER}${h}?network=testnet`;

// ------------------------------------------------------------------ commands

const SAMPLE = {
  blNumber: "CDGH2611290001",
  container: "MSKU7654321",
  goods: "Cocoa beans, grade 1, 1000 bags of 62.5 kg",
  quantity: "62500 KG",
  portLoad: "GHTEM",
  portDischarge: "NLRTM",
};

/** Bill and container numbers unique to this run. */
const stamp = () => new Date().toISOString().replace(/\D/g, "").slice(2, 14);
let seq = 0;
const freshBl = () => `CDGH${stamp()}${seq++}`;
const freshContainer = () => `MSKU${stamp().slice(-7)}${seq++}`;
let lastDeed: { id: number; bl: string; container: string } | undefined;

const commands: Record<string, (...a: string[]) => Promise<void>> = {
  /** Create the three parties, fund them, register their ML-DSA-87 keys, the
   *  buyer's ML-KEM-1024 key and the buyer's signed recipient card. */
  async setup(qorEach = "6") {
    mkdirSync(SECRETS, { recursive: true, mode: 0o700 });
    const m = loadMnemonics();
    for (const n of PARTY_NAMES) if (!m[n]) m[n] = generateMnemonic();
    writeFileSync(PARTIES_FILE, JSON.stringify(m, null, 2), { mode: 0o600 });

    const relayer = await party("relayer");
    for (const n of PARTY_NAMES) {
      const p = await party(n);
      console.log(c.b(n), p.acc.evm, p.acc.cosmos);
      if ((await uqor(p.acc.cosmos)) < 1_000_000n) {
        const amount = String(Math.round(Number(qorEach) * 1e6));
        const h = await nativeTx(relayer, [qmsg.bank.send({ fromAddress: relayer.acc.cosmos, toAddress: p.acc.cosmos, amount: [{ denom: "uqor", amount }] })]);
        console.log(c.d(`  funded ${qorEach} QOR  ${tx(h)}`));
        await new Promise((ok) => setTimeout(ok, 6000));
      }
      const pqc = await fetchPqcStatus({ rest: REST, address: p.acc.cosmos });
      if (!pqc.registered) {
        const pop = signProofOfPossession({ chainId: CHAIN_ID, account: p.acc.cosmos, keypair: p.acc.pqc });
        const h = await nativeTx(p, [buildRegisterPqcKeyMsg(p.acc.cosmos, { pqcKeypair: p.acc.pqc, proofOfPossession: pop })], "classical");
        console.log(`  ML-DSA-87 key registered  ${tx(h)}`);
        await new Promise((ok) => setTimeout(ok, 6000));
      } else console.log(c.d("  ML-DSA-87 key already registered"));
    }
    // Recipients of sealed documents: the buyer (and the exporter, to keep a copy).
    for (const n of ["buyer", "exporter"] as const) {
      const p = await party(n);
      const keys = sealKeys(p);
      const kem = await fetchKemKey({ rest: REST, address: p.acc.cosmos });
      if (!kem.registered || !kem.publicKey || toHex(kem.publicKey) !== toHex(keys.mlkemPublicKey)) {
        const h = await nativeTx(p, [qmsg.pqc.registerKemKey({ sender: p.acc.cosmos, algorithmId: 2, publicKey: keys.mlkemPublicKey })]);
        console.log(`${n}: ML-KEM-1024 key registered  ${tx(h)}`);
        await new Promise((ok) => setTimeout(ok, 6000));
      }
      const card = signRecipientCard({
        chainId: CHAIN_ID,
        address: p.acc.cosmos,
        keys,
        classicalKey: classicalKeyFromPrivate(Buffer.from(p.acc.privateKey.replace(/^0x/, ""), "hex"), "eth_secp256k1"),
        pqKey: p.acc.pqc,
      });
      mkdirSync(CARDS, { recursive: true });
      writeFileSync(path.join(CARDS, `${n}.json`), JSON.stringify(card, null, 2) + "\n");
      console.log(`${n}: recipient card signed (ML-DSA-87 + secp256k1) -> demo/cards/${n}.json`);
    }
  },

  /** Balances, keys and windows of every party. */
  async parties() {
    for (const n of ["relayer", ...PARTY_NAMES] as PartyName[]) {
      const p = await party(n);
      const pqc = await fetchPqcStatus({ rest: REST, address: p.acc.cosmos });
      const kem = await fetchKemKey({ rest: REST, address: p.acc.cosmos });
      const w = await fetchEvmWindow({ rest: REST, address: p.acc.cosmos });
      console.log(
        `${c.b(n.padEnd(8))} ${p.acc.evm}  ${(Number(await uqor(p.acc.cosmos)) / 1e6).toFixed(2)} QOR  ` +
          `ML-DSA-87 ${pqc.registered ? c.g("yes") : c.r("no")}  ML-KEM-1024 ${kem.registered ? c.g("yes") : "no"}  ` +
          `window ${w.found && w.live ? `${w.remainingTxs} txs` : "none"}`,
      );
    }
  },

  /** Check the real precompiles: each party's key on chain, a real ML-DSA-87
   *  signature accepted, a forged one and a classical one refused. */
  async selftest() {
    const PQC = (a: string) => a as Hex;
    const message = new TextEncoder().encode("CargoDeed selftest " + new Date().toISOString());
    for (const n of PARTY_NAMES) {
      const p = await party(n);
      const [registered, alg, pubkey, proven] = await pub.readContract({ address: PQC("0x0000000000000000000000000000000000000a02"), abi: PQC_ABI, functionName: "pqcKeyStatus", args: [p.acc.evm as Hex] });
      const sig = pqcSign(p.acc.pqc.secretKey, message);
      const ok = await pub.readContract({ address: PQC("0x0000000000000000000000000000000000000a01"), abi: PQC_ABI, functionName: "pqcVerify", args: [pubkey, toHex(sig), toHex(message)] });
      const forged = await pub.readContract({ address: PQC("0x0000000000000000000000000000000000000a01"), abi: PQC_ABI, functionName: "pqcVerify", args: [pubkey, toHex(pqcSign(generatePqcKeypair().secretKey, message)), toHex(message)] });
      const classical = await ecdsaSign({ hash: keccak256(message), privateKey: p.acc.privateKey as Hex, to: "hex" });
      const cl = await pub.readContract({ address: PQC("0x0000000000000000000000000000000000000a01"), abi: PQC_ABI, functionName: "pqcVerify", args: [pubkey, classical, toHex(message)] }).catch(() => false);
      console.log(`${c.b(n.padEnd(8))} key: registered=${registered} alg=${alg} proven=${proven} (${(pubkey.length - 2) / 2} bytes)  own sig ${ok ? c.g("ACCEPTED") : c.r("refused")}  forged ${forged ? c.r("ACCEPTED") : c.g("refused")}  classical ${cl ? c.r("ACCEPTED") : c.g("refused")}`);
    }
  },

  /** The carrier issues a deed. The exporter seals the trade documents to the
   *  buyer first; the deed carries the envelope's SHA-256. */
  async issue(bl = freshBl(), container = freshContainer()) {
    const [carrier, exporter, buyer, relayer] = await Promise.all([party("carrier"), party("exporter"), party("buyer"), party("relayer")]);

    const documents = JSON.stringify({
      commercialInvoice: { number: `INV-${bl}`, seller: "Ashanti Cocoa Cooperative, Kumasi, Ghana", buyer: "Rotterdam Chocolate BV, Netherlands", amount: "184,375.00 USD", incoterm: "FOB Tema" },
      packingList: { packages: "1000 jute bags", gross: "63,100 KG", net: "62,500 KG", marks: "ACC/RCB/2611" },
      certificateOfOrigin: { country: "Ghana", issuer: "Ghana National Chamber of Commerce", number: `CO-${bl}` },
      billOfLading: { ...SAMPLE, blNumber: bl, container },
    }, null, 2);
    const cards = Object.fromEntries(
      (["buyer", "exporter"] as const).map((n) => [n, JSON.parse(readFileSync(path.join(CARDS, `${n}.json`), "utf8")) as RecipientCard]),
    );
    const envelope = await sealToAddresses({
      rest: REST,
      chainId: CHAIN_ID,
      purpose: PURPOSE,
      recipients: [
        { address: buyer.acc.cosmos, card: cards.buyer },
        { address: exporter.acc.cosmos, card: cards.exporter },
      ],
      plaintext: new TextEncoder().encode(documents),
    });
    const docsHash = sha256Hex(envelope);
    mkdirSync(DOCS, { recursive: true });
    writeFileSync(path.join(DOCS, `${bl}.qoreseal`), envelopeToText(envelope) + "\n");
    console.log(`documents sealed to the buyer and exporter with ML-KEM-1024 (${envelope.length} bytes) -> demo/documents/${bl}.qoreseal`);
    console.log(c.d(`  envelope sha256 ${docsHash}`));
    proof("seal", { bl, envelopeBytes: envelope.length, docsHash, recipients: [buyer.acc.cosmos, exporter.acc.cosmos] });

    const s = { ...SAMPLE, blNumber: bl, container, docsHash };
    const message = await pub.readContract({ address: target(), abi: ABI, functionName: "issueMessage", args: [s, carrier.acc.evm as Hex, exporter.acc.evm as Hex] });
    const sig = pqcSign(carrier.acc.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
    console.log(`carrier signs the deed with ML-DSA-87 (${sig.length}-byte signature over ${(message.length - 2) / 2} bytes)`);
    await ensureWindow(relayer);
    const h = await send(relayer, "issue", [s, carrier.acc.evm, exporter.acc.evm, toHex(sig)]);
    const id = await pub.readContract({ address: target(), abi: ABI, functionName: "deedCount" });
    console.log(c.g(`deed #${id} issued`) + ` for bill ${bl} to the exporter  ${tx(h)}`);
    lastDeed = { id: Number(id), bl, container };
  },

  /** The buyer locks the payment for a deed, in the contract's currency. */
  async lock(id = "1", amount = "1") {
    const buyer = await party("buyer");
    const cur = await currency();
    const price = parseUnits(amount, cur.decimals);
    if (cur.token === zeroAddress) {
      process.env.WINDOW_VALUE_QOR = amount;
      await ensureWindow(buyer, 2);
      const h = await send(buyer, "lock", [BigInt(id), price], price);
      console.log(c.g(`buyer locked ${amount} QOR`) + ` against deed #${id}  ${tx(h)}`);
      return;
    }
    await ensureErc20(cur.token, buyer.acc.evm as Hex, price);
    await ensureWindow(buyer, 3);
    const w = wallet(buyer);
    const approve = await w.writeContract({ address: cur.token, abi: ERC20_ABI, functionName: "approve", args: [target(), price] });
    await pub.waitForTransactionReceipt({ hash: approve });
    proof("approve", { from: "buyer", token: cur.token, amount: price.toString(), tx: approve, explorer: tx(approve) });
    const h = await send(buyer, "lock", [BigInt(id), price]);
    console.log(c.g(`buyer locked ${amount} ${cur.symbol}`) + ` against deed #${id}  ${tx(h)}`);
  },

  /** The exporter endorses: one tx pays the exporter and moves the title. */
  async settle(id = "1") {
    const [exporter, relayer] = await Promise.all([party("exporter"), party("relayer")]);
    const cur = await currency();
    const before = await balanceIn(cur.token, exporter.acc.evm as Hex);
    const message = await pub.readContract({ address: target(), abi: ABI, functionName: "endorseMessage", args: [BigInt(id)] });
    const sig = pqcSign(exporter.acc.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
    console.log(`exporter endorses deed #${id} to the buyer with ML-DSA-87`);
    await ensureWindow(relayer);
    const h = await send(relayer, "settle", [BigInt(id), toHex(sig)]);
    const after = await balanceIn(cur.token, exporter.acc.evm as Hex);
    console.log(c.g(`settled in one tx`) + `: exporter +${formatUnits(after - before, cur.decimals)} ${cur.symbol}, title moved to the buyer  ${tx(h)}`);
    proof("payout", { to: "exporter", amount: (after - before).toString(), currency: cur.symbol });
  },

  /** The holder (the buyer by default) surrenders the deed to collect the cargo. */
  async surrender(id = "1", who = "buyer") {
    const [holder, relayer] = await Promise.all([party(who as PartyName), party("relayer")]);
    const message = await pub.readContract({ address: target(), abi: ABI, functionName: "surrenderMessage", args: [BigInt(id)] });
    const sig = pqcSign(holder.acc.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
    await ensureWindow(relayer);
    const h = await send(relayer, "surrender", [BigInt(id), toHex(sig)]);
    console.log(c.g(`deed #${id} surrendered`) + `: the cargo is released and the deed can never move again  ${tx(h)}`);
  },

  /** The buyer opens the sealed documents and checks them against the deed. */
  async open(bl = lastDeed?.bl ?? "", who = "buyer") {
    const p = await party(who as PartyName);
    const envelope = envelopeFromText(readFileSync(path.join(DOCS, `${bl}.qoreseal`), "utf8").trim());
    const deed = await titleByBl(bl);
    const hash = sha256Hex(envelope).slice(2);
    const match = deed?.docs_hash === hash;
    console.log(`envelope sha256 ${hash}`);
    console.log(`deed docs_hash  ${deed?.docs_hash ?? "(no deed for this bill)"}  ${match ? c.g("MATCH") : c.r("MISMATCH")}`);
    const plain = new TextDecoder().decode(openEnvelope({ chainId: CHAIN_ID, purpose: PURPOSE, envelope, keys: sealKeys(p) }));
    console.log(c.g(`${who} opened the documents`) + c.d(` (${plain.length} characters)`));
    proof("open", { bl, who, hashMatchesDeed: match, plaintextChars: plain.length });
    if (!match) throw new Error("the documents do not match the deed");
  },

  /** Flip one bit: the envelope refuses to open and no longer matches the deed. */
  async tamper(bl = lastDeed?.bl ?? "") {
    const buyer = await party("buyer");
    const envelope = envelopeFromText(readFileSync(path.join(DOCS, `${bl}.qoreseal`), "utf8").trim());
    envelope[envelope.length - 20] ^= 0x01;
    const deed = await titleByBl(bl);
    const hash = sha256Hex(envelope).slice(2);
    console.log(`tampered envelope sha256 ${hash}: ${hash === deed?.docs_hash ? c.r("still matches") : c.g("no longer the deed's")}`);
    try {
      openEnvelope({ chainId: CHAIN_ID, purpose: PURPOSE, envelope, keys: sealKeys(buyer) });
      throw new Error("opened a tampered envelope");
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (!code) throw e;
      console.log(c.g("REFUSED") + `: one bit changed and the envelope no longer opens (${code})`);
      proof("tamper", { bl, refused: code, hashMatchesDeed: hash === deed?.docs_hash });
    }
    const exporterOnly = await party("carrier");
    try {
      openEnvelope({ chainId: CHAIN_ID, purpose: PURPOSE, envelope: envelopeFromText(readFileSync(path.join(DOCS, `${bl}.qoreseal`), "utf8").trim()), keys: sealKeys(exporterOnly) });
      throw new Error("a non-recipient opened the documents");
    } catch (e) {
      const code = (e as { code?: string }).code;
      if (!code) throw e;
      console.log(c.g("REFUSED") + `: the carrier is not a recipient and cannot read the documents (${code})`);
      proof("non-recipient", { bl, who: "carrier", refused: code });
    }
  },

  /** Attacks, simulated against the live contract so they cost nothing. Each must be refused. */
  async attacks(id = String(lastDeed?.id ?? 1)) {
    const [exporter, buyer, relayer, carrier] = await Promise.all([party("exporter"), party("buyer"), party("relayer"), party("carrier")]);
    const deed = await pub.readContract({ address: target(), abi: ABI, functionName: "deeds", args: [BigInt(id)] });
    const offer = await pub.readContract({ address: target(), abi: ABI, functionName: "offers", args: [BigInt(id)] });
    const from = relayer.acc.evm as Hex;
    const results: Record<string, string> = {};
    const report = (n: string, label: string, outcome: string) => {
      results[n] = outcome;
      console.log(`${label.padEnd(64)} ${outcome === "ok" ? c.r("ACCEPTED") : c.g(outcome)}`);
    };

    if (offer[0] !== "0x0000000000000000000000000000000000000000") {
      const message = await pub.readContract({ address: target(), abi: ABI, functionName: "endorseMessage", args: [BigInt(id)] });
      const bytes = Buffer.from(message.slice(2), "hex");
      const classical = await ecdsaSign({ hash: keccak256(message), privateKey: exporter.acc.privateKey as Hex, to: "hex" });
      report("classicalEndorse", "1. endorse with the holder's classical secp256k1 key only", await dryRun(from, "settle", [BigInt(id), classical]));
      report("forgedEndorse", "2. endorse with an attacker's own ML-DSA-87 key", await dryRun(from, "settle", [BigInt(id), toHex(pqcSign(generatePqcKeypair().secretKey, bytes))]));
      report("buyerEndorse", "3. the buyer endorses the deed to themself", await dryRun(from, "settle", [BigInt(id), toHex(pqcSign(buyer.acc.pqc.secretKey, bytes))]));
      const cMsg = await pub.readContract({ address: target(), abi: ABI, functionName: "surrenderMessage", args: [BigInt(id)] });
      report("surrenderDuringOffer", "4. the holder surrenders while a buyer's money is locked", await dryRun(from, "surrender", [BigInt(id), toHex(pqcSign(exporter.acc.pqc.secretKey, Buffer.from(cMsg.slice(2), "hex")))]));
      report("refundEarly", "5. the buyer pulls the money back before the offer expires", await dryRun(buyer.acc.evm as Hex, "refund", [BigInt(id)]));
    } else {
      console.log(c.d("(no live offer on this deed: lock one to run the endorsement attacks)"));
    }

    const d = await titleOf(Number(id));
    if (d && !deed[2]) {
      const s = { ...SAMPLE, blNumber: d.bl_number, container: "TEMU0000001", docsHash: ("0x" + "11".repeat(32)) as Hex };
      const msg = await pub.readContract({ address: target(), abi: ABI, functionName: "issueMessage", args: [s, carrier.acc.evm as Hex, exporter.acc.evm as Hex] });
      report("clonedBill", `6. the real carrier re-issues bill ${d.bl_number} (cloned bill)`, await dryRun(from, "issue", [s, carrier.acc.evm, exporter.acc.evm, toHex(pqcSign(carrier.acc.pqc.secretKey, Buffer.from(msg.slice(2), "hex")))]));
      const s2 = { ...SAMPLE, blNumber: freshBl(), container: d.container, docsHash: ("0x" + "22".repeat(32)) as Hex };
      const msg2 = await pub.readContract({ address: target(), abi: ABI, functionName: "issueMessage", args: [s2, carrier.acc.evm as Hex, exporter.acc.evm as Hex] });
      report("containerLive", `7. a second live deed for container ${d.container}`, await dryRun(from, "issue", [s2, carrier.acc.evm, exporter.acc.evm, toHex(pqcSign(carrier.acc.pqc.secretKey, Buffer.from(msg2.slice(2), "hex")))]));
      const s3 = { ...SAMPLE, blNumber: freshBl(), container: freshContainer(), goods: 'x"},"fail":{"', docsHash: ("0x" + "33".repeat(32)) as Hex };
      const msg3 = await pub.readContract({ address: target(), abi: ABI, functionName: "issueMessage", args: [s3, carrier.acc.evm as Hex, exporter.acc.evm as Hex] });
      report("jsonInjection", "8. a deed whose goods field injects JSON", await dryRun(from, "issue", [s3, carrier.acc.evm, exporter.acc.evm, toHex(pqcSign(carrier.acc.pqc.secretKey, Buffer.from(msg3.slice(2), "hex")))]));
      const s4 = { ...SAMPLE, blNumber: freshBl(), container: freshContainer(), docsHash: ("0x" + "44".repeat(32)) as Hex };
      const msg4 = await pub.readContract({ address: target(), abi: ABI, functionName: "issueMessage", args: [s4, carrier.acc.evm as Hex, exporter.acc.evm as Hex] });
      report("exporterIssues", "9. the exporter issues a deed in the carrier's name", await dryRun(from, "issue", [s4, carrier.acc.evm, exporter.acc.evm, toHex(pqcSign(exporter.acc.pqc.secretKey, Buffer.from(msg4.slice(2), "hex")))]));
    }
    if (MODE === "house") report("nativeRefusal", "10. a write the Native registry refuses (atomicity probe)", await dryRun(from, "probeAtomicity", []));
    proof("attacks", { deed: Number(id), simulated: true, results });
    if (Object.values(results).includes("ok")) throw new Error("an attack was accepted");
  },

  /** Send the atomicity probe for real: the tx is mined as reverted and neither lane changes. */
  async atomicity() {
    if (MODE !== "house") throw new Error("atomicity is the cross-VM proof: run with CARGODEED_MODE=house");
    const relayer = await party("relayer");
    const before = await pub.readContract({ address: target(), abi: ABI, functionName: "deedCount" });
    const nativeBefore = await registryQuery<{ count: number }>({ count: {} });
    await ensureWindow(relayer);
    const w = wallet(relayer);
    const hash = await w.writeContract({ address: target(), abi: ABI, functionName: "probeAtomicity", args: [], gas: 3_000_000n });
    const rcpt = await pub.waitForTransactionReceipt({ hash });
    const after = await pub.readContract({ address: target(), abi: ABI, functionName: "deedCount" });
    const nativeAfter = await registryQuery<{ count: number }>({ count: {} });
    const unchanged = before === after && nativeBefore?.count === nativeAfter?.count;
    console.log(`tx ${rcpt.status === "reverted" ? c.g("REVERTED") : c.r(rcpt.status)}  ${tx(hash)}`);
    console.log(`EVM deedCount ${before} -> ${after}, Native count ${nativeBefore?.count} -> ${nativeAfter?.count}: ${unchanged ? c.g("nothing changed on either lane") : c.r("CHANGED")}`);
    proof("atomicity", { tx: hash, status: rcpt.status, evmCount: [Number(before), Number(after)], nativeCount: [nativeBefore?.count, nativeAfter?.count], explorer: tx(hash) });
  },

  /** One deed on both lanes. */
  async status(id = String(lastDeed?.id ?? 1)) {
    const [carrier, holder, surrendered] = await pub.readContract({ address: target(), abi: ABI, functionName: "deeds", args: [BigInt(id)] });
    const [buyer, price, expires] = await pub.readContract({ address: target(), abi: ABI, functionName: "offers", args: [BigInt(id)] });
    console.log(c.b(`${MODE === "house" ? "CargoDeedHouse" : "CargoDeedLedger"} ${target()}`));
    console.log(`  deed #${id}: carrier ${carrier}, holder ${holder}, surrendered ${surrendered}`);
    console.log(`  offer: ${buyer === "0x0000000000000000000000000000000000000000" ? "none" : `${formatUnits(price, (await currency()).decimals)} ${(await currency()).symbol} from ${buyer}, expires ${new Date(Number(expires) * 1000).toISOString()}`}`);
    const t = await titleOf(Number(id));
    console.log(c.b(MODE === "house" ? `Native cargodeed-registry ${registry()}` : "EVM title record"));
    console.log(JSON.stringify(t, null, 2));
  },

  /** The whole shipment, every step checked, every tx written to demo/proof. */
  async e2e(amount = "1") {
    const [exporter, buyer] = await Promise.all([party("exporter"), party("buyer")]);
    const expect = (ok: boolean, what: string) => {
      if (!ok) throw new Error(`check failed: ${what}`);
      console.log(c.g("  ✓ ") + what);
    };
    console.log(c.b(`\n== CargoDeed end to end (${MODE}) on ${CHAIN_ID} ==\n`));
    await commands.selftest();

    console.log(c.b("\n1. issue"));
    await commands.issue();
    const d = lastDeed!;
    const t1 = await titleOf(d.id);
    expect(t1?.holder === exporter.acc.evm.toLowerCase() && t1.status === "issued", `deed #${d.id} held by the exporter on the ${MODE === "house" ? "Native" : "EVM"} registry`);

    console.log(c.b("\n2. lock"));
    await commands.lock(String(d.id), amount);
    expect((await pub.readContract({ address: target(), abi: ABI, functionName: "offers", args: [BigInt(d.id)] }))[0].toLowerCase() === buyer.acc.evm.toLowerCase(), "the buyer's payment is locked");

    console.log(c.b("\n3. attacks (all must be refused)"));
    await commands.attacks(String(d.id));

    console.log(c.b("\n4. settle"));
    await commands.settle(String(d.id));
    const t2 = await titleOf(d.id);
    expect(t2?.holder === buyer.acc.evm.toLowerCase() && t2.transfers === 1, "title moved to the buyer, one paid transfer recorded");
    expect((await pub.readContract({ address: target(), abi: ABI, functionName: "totalLocked" })) === 0n, "no payment left locked in the contract");

    console.log(c.b("\n5. documents"));
    await commands.open(d.bl, "buyer");
    await commands.tamper(d.bl);

    if (MODE === "house") {
      console.log(c.b("\n6. atomicity"));
      await commands.atomicity();
    }

    console.log(c.b("\n7. surrender"));
    await commands.surrender(String(d.id));
    const t3 = await titleOf(d.id);
    expect(t3?.status.toLowerCase() === "surrendered", "the deed is surrendered");
    const cur = await currency();
    const after = await dryRun(buyer.acc.evm as Hex, "lock", [BigInt(d.id), 1n], cur.token === zeroAddress ? 1n : 0n);
    expect(after === "DeedSurrendered", `a surrendered deed can't be sold again (${after})`);
    proof("surrendered-resale", { deed: d.id, simulated: true, result: after });

    console.log(c.b(`\nproof written to ${path.relative(path.resolve(ROOT, ".."), proofFile!)}`));
  },

  async help() {
    console.log(`pnpm deed <command>      (CARGODEED_MODE=house|ledger, default house)
  setup                  create, fund and register the carrier, exporter and buyer
  parties                balances, keys and windows
  selftest               real pqcVerify: own signature accepted, forged and classical refused
  e2e [qor]              the whole shipment, every step checked, proof in demo/proof/
  issue [bl] [container] seal the documents, carrier signs, deed issued
  lock [id] [qor]        buyer locks the payment
  settle [id]            exporter endorses: payment + title move in one tx
  attacks [id]           classical key, forged key, cloned bill, Native refusal: all refused
  atomicity              a real tx where the Native side refuses: nothing changes anywhere
  open [bl] [who]        open the sealed documents and check them against the deed
  tamper [bl]            flip one bit: refused
  surrender [id] [who]   the holder (buyer by default) surrenders the deed
  status [id]            the deed on both lanes`);
  },
};

const [cmd = "help", ...args] = process.argv.slice(2);
const run = commands[cmd];
if (!run) {
  console.error(`unknown command "${cmd}"`);
  process.exit(1);
}
run(...args).catch((err: unknown) => {
  console.error(c.r(err instanceof Error ? err.message : String(err)));
  process.exitCode = 1;
});
