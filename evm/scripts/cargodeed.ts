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
  parseEther,
  formatEther,
  toHex,
  keccak256,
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

function house(): Hex {
  const h = process.env.HOUSE_ADDRESS?.trim() as Hex | undefined;
  if (!h || !/^0x[0-9a-fA-F]{40}$/.test(h)) throw new Error("Set HOUSE_ADDRESS (the CargoDeedHouse address) in .env");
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
  { type: "function", name: "lock", stateMutability: "payable", inputs: [{ name: "id", type: "uint256" }], outputs: [] },
  { type: "function", name: "settle", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "holderSig", type: "bytes" }], outputs: [] },
  { type: "function", name: "surrender", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }, { name: "holderSig", type: "bytes" }], outputs: [] },
  { type: "function", name: "refund", stateMutability: "nonpayable", inputs: [{ name: "id", type: "uint256" }], outputs: [] },
  { type: "function", name: "probeAtomicity", stateMutability: "nonpayable", inputs: [], outputs: [] },
  { type: "function", name: "deedCount", stateMutability: "view", inputs: [], outputs: [{ type: "uint256" }] },
  { type: "function", name: "deeds", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ name: "carrier", type: "address" }, { name: "holder", type: "address" }, { name: "surrendered", type: "bool" }] },
  { type: "function", name: "offers", stateMutability: "view", inputs: [{ type: "uint256" }], outputs: [{ name: "buyer", type: "address" }, { name: "price", type: "uint128" }, { name: "expires", type: "uint64" }] },
  { type: "function", name: "registry", stateMutability: "view", inputs: [], outputs: [{ type: "string" }] },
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
  { type: "error", name: "PriceTooHigh", inputs: [] },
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

async function nativeTx(p: Party, messages: EncodeObject[], mode: "hybrid" | "classical" = "hybrid", gas = "800000"): Promise<string> {
  const info = await getJson<{ account: Record<string, unknown> }>(`/cosmos/auth/v1beta1/accounts/${p.acc.cosmos}`);
  if (!info) throw new Error(`${p.name} (${p.acc.cosmos}) does not exist on chain yet: fund it first`);
  const a = ((info.account.base_account ?? info.account) as Record<string, string>);
  const signer = new EthNativeSigner(p.acc, { signMode: mode, rest: REST });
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
  const hash = await w.writeContract({ address: house(), abi: ABI, functionName: functionName as never, args: args as never, value, gas: 3_000_000n });
  const rcpt = await pub.waitForTransactionReceipt({ hash });
  if (rcpt.status !== "success") throw new Error(`${functionName} reverted: ${hash}`);
  return hash;
}

/** Run the call as a simulation and return the revert reason (or "ok"). */
async function dryRun(from: Hex, functionName: string, args: readonly unknown[], value = 0n): Promise<string> {
  try {
    await pub.simulateContract({ address: house(), abi: ABI, functionName: functionName as never, args: args as never, account: from, value, gas: 3_000_000n });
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
  async issue(bl = SAMPLE.blNumber, container = SAMPLE.container) {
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
    const file = path.join(DOCS, `${bl}.qoreseal`);
    writeFileSync(file, envelopeToText(envelope) + "\n");
    console.log(`documents sealed to the buyer and exporter with ML-KEM-1024 (${envelope.length} bytes) -> demo/documents/${bl}.qoreseal`);
    console.log(c.d(`  envelope sha256 ${docsHash}`));

    const s = { ...SAMPLE, blNumber: bl, container, docsHash };
    const message = await pub.readContract({ address: house(), abi: ABI, functionName: "issueMessage", args: [s, carrier.acc.evm as Hex, exporter.acc.evm as Hex] });
    const sig = pqcSign(carrier.acc.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
    console.log(`carrier signs the deed with ML-DSA-87 (${sig.length}-byte signature)`);
    await ensureWindow(relayer);
    const h = await send(relayer, "issue", [s, carrier.acc.evm, exporter.acc.evm, toHex(sig)]);
    const id = await pub.readContract({ address: house(), abi: ABI, functionName: "deedCount" });
    console.log(c.g(`deed #${id} issued`) + ` to the exporter, on both lanes in one tx  ${tx(h)}`);
  },

  /** The buyer locks the payment for a deed. */
  async lock(id = "1", qor = "1") {
    const buyer = await party("buyer");
    process.env.WINDOW_VALUE_QOR = qor;
    await ensureWindow(buyer, 2);
    const h = await send(buyer, "lock", [BigInt(id)], parseEther(qor));
    console.log(c.g(`buyer locked ${qor} QOR`) + ` against deed #${id}  ${tx(h)}`);
  },

  /** The exporter endorses: one tx pays the exporter and moves the title. */
  async settle(id = "1") {
    const [exporter, relayer] = await Promise.all([party("exporter"), party("relayer")]);
    const before = await pub.getBalance({ address: exporter.acc.evm as Hex });
    const message = await pub.readContract({ address: house(), abi: ABI, functionName: "endorseMessage", args: [BigInt(id)] });
    const sig = pqcSign(exporter.acc.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
    console.log(`exporter endorses deed #${id} to the buyer with ML-DSA-87`);
    await ensureWindow(relayer);
    const h = await send(relayer, "settle", [BigInt(id), toHex(sig)]);
    const after = await pub.getBalance({ address: exporter.acc.evm as Hex });
    console.log(c.g(`settled in one tx`) + `: exporter +${formatEther(after - before)} QOR, title moved to the buyer  ${tx(h)}`);
  },

  /** The buyer surrenders the deed to collect the cargo. */
  async surrender(id = "1") {
    const [buyer, relayer] = await Promise.all([party("buyer"), party("relayer")]);
    const message = await pub.readContract({ address: house(), abi: ABI, functionName: "surrenderMessage", args: [BigInt(id)] });
    const sig = pqcSign(buyer.acc.pqc.secretKey, Buffer.from(message.slice(2), "hex"));
    await ensureWindow(relayer);
    const h = await send(relayer, "surrender", [BigInt(id), toHex(sig)]);
    console.log(c.g(`deed #${id} surrendered`) + `: the cargo is released and the deed can never move again  ${tx(h)}`);
  },

  /** The buyer opens the sealed documents and checks them against the deed. */
  async open(bl = SAMPLE.blNumber, who = "buyer") {
    const p = await party(who as PartyName);
    const envelope = envelopeFromText(readFileSync(path.join(DOCS, `${bl}.qoreseal`), "utf8").trim());
    const deed = await registryQuery<{ docs_hash: string; holder: string; status: string }>({ by_bl: { bl_number: bl } });
    const hash = sha256Hex(envelope).slice(2);
    console.log(`envelope sha256 ${hash}`);
    console.log(`deed docs_hash  ${deed?.docs_hash ?? "(no deed on the registry yet)"}  ${deed?.docs_hash === hash ? c.g("MATCH") : c.r("MISMATCH")}`);
    const plain = openEnvelope({ chainId: CHAIN_ID, purpose: PURPOSE, envelope, keys: sealKeys(p) });
    console.log(c.g(`${who} opened the documents:`));
    console.log(new TextDecoder().decode(plain));
  },

  /** Flip one bit: the envelope refuses to open and no longer matches the deed. */
  async tamper(bl = SAMPLE.blNumber) {
    const buyer = await party("buyer");
    const envelope = envelopeFromText(readFileSync(path.join(DOCS, `${bl}.qoreseal`), "utf8").trim());
    envelope[envelope.length - 20] ^= 0x01;
    console.log(`tampered envelope sha256 ${sha256Hex(envelope).slice(2)} (no longer the deed's)`);
    try {
      openEnvelope({ chainId: CHAIN_ID, purpose: PURPOSE, envelope, keys: sealKeys(buyer) });
      console.log(c.r("opened a tampered envelope (should never happen)"));
    } catch (e) {
      console.log(c.g("REFUSED") + `: one bit changed and the envelope no longer opens (${(e as { code?: string }).code ?? (e as Error).message})`);
    }
  },

  /** Attacks, simulated so they cost nothing. Each must be refused. */
  async attacks(id = "1") {
    const [exporter, buyer, relayer, carrier] = await Promise.all([party("exporter"), party("buyer"), party("relayer"), party("carrier")]);
    const deed = await pub.readContract({ address: house(), abi: ABI, functionName: "deeds", args: [BigInt(id)] });
    const offer = await pub.readContract({ address: house(), abi: ABI, functionName: "offers", args: [BigInt(id)] });
    const from = relayer.acc.evm as Hex;

    if (offer[0] !== "0x0000000000000000000000000000000000000000") {
      const message = await pub.readContract({ address: house(), abi: ABI, functionName: "endorseMessage", args: [BigInt(id)] });
      const bytes = Buffer.from(message.slice(2), "hex");
      const classical = await ecdsaSign({ hash: keccak256(message), privateKey: exporter.acc.privateKey as Hex, to: "hex" });
      console.log(`1. endorse with the holder's classical secp256k1 key only:  ${c.g(await dryRun(from, "settle", [BigInt(id), classical]))}`);
      const forged = pqcSign(generatePqcKeypair().secretKey, bytes);
      console.log(`2. endorse with an attacker's own ML-DSA-87 key:            ${c.g(await dryRun(from, "settle", [BigInt(id), toHex(forged)]))}`);
      const buyerSig = pqcSign(buyer.acc.pqc.secretKey, bytes);
      console.log(`3. the buyer endorses to themself:                           ${c.g(await dryRun(from, "settle", [BigInt(id), toHex(buyerSig)]))}`);
    } else {
      console.log(c.d("(no live offer on this deed: lock one to run the endorsement attacks)"));
    }

    const d = await registryQuery<{ bl_number: string; container: string }>({ deed: { id: Number(id) } });
    if (d && !deed[2]) {
      const s = { ...SAMPLE, blNumber: d.bl_number, container: "MSKU0000001", docsHash: ("0x" + "11".repeat(32)) as Hex };
      const msg = await pub.readContract({ address: house(), abi: ABI, functionName: "issueMessage", args: [s, carrier.acc.evm as Hex, exporter.acc.evm as Hex] });
      const sig = pqcSign(carrier.acc.pqc.secretKey, Buffer.from(msg.slice(2), "hex"));
      console.log(`4. the real carrier re-issues bill ${d.bl_number} (cloned bill): ${c.g(await dryRun(from, "issue", [s, carrier.acc.evm, exporter.acc.evm, toHex(sig)]))}`);
    }
    console.log(`5. a write the Native registry refuses (atomicity probe):     ${c.g(await dryRun(from, "probeAtomicity", []))}`);
  },

  /** Send the atomicity probe for real: the tx is mined as reverted and neither lane changes. */
  async atomicity() {
    const relayer = await party("relayer");
    const before = await pub.readContract({ address: house(), abi: ABI, functionName: "deedCount" });
    const nativeBefore = await registryQuery<{ count: number }>({ count: {} });
    await ensureWindow(relayer);
    const w = wallet(relayer);
    const hash = await w.writeContract({ address: house(), abi: ABI, functionName: "probeAtomicity", args: [], gas: 3_000_000n });
    const rcpt = await pub.waitForTransactionReceipt({ hash });
    const after = await pub.readContract({ address: house(), abi: ABI, functionName: "deedCount" });
    const nativeAfter = await registryQuery<{ count: number }>({ count: {} });
    console.log(`tx ${rcpt.status === "reverted" ? c.g("REVERTED") : c.r(rcpt.status)}  ${tx(hash)}`);
    console.log(`EVM deedCount ${before} -> ${after}, Native count ${nativeBefore?.count} -> ${nativeAfter?.count}: ${before === after && nativeBefore?.count === nativeAfter?.count ? c.g("nothing changed on either lane") : c.r("CHANGED")}`);
  },

  /** One deed on both lanes. */
  async status(id = "1") {
    const [carrier, holder, surrendered] = await pub.readContract({ address: house(), abi: ABI, functionName: "deeds", args: [BigInt(id)] });
    const [buyer, price, expires] = await pub.readContract({ address: house(), abi: ABI, functionName: "offers", args: [BigInt(id)] });
    console.log(c.b(`EVM  CargoDeedHouse ${house()}`));
    console.log(`  deed #${id}: carrier ${carrier}, holder ${holder}, surrendered ${surrendered}`);
    console.log(`  offer: ${buyer === "0x0000000000000000000000000000000000000000" ? "none" : `${formatEther(price)} QOR from ${buyer}, expires ${new Date(Number(expires) * 1000).toISOString()}`}`);
    console.log(c.b(`Native  cargodeed-registry ${registry()}`));
    console.log(JSON.stringify(await registryQuery({ deed: { id: Number(id) } }), null, 2));
  },

  async help() {
    console.log(`pnpm deed <command>
  setup                  create, fund and register the carrier, exporter and buyer
  parties                balances, keys and windows
  selftest               real pqcVerify: own signature accepted, forged and classical refused
  issue [bl] [container] seal the documents, carrier signs, deed issued on both lanes
  lock [id] [qor]        buyer locks the payment
  settle [id]            exporter endorses: payment + title move in one tx
  attacks [id]           classical key, forged key, cloned bill, Native refusal: all refused
  atomicity              a real tx where the Native side refuses: nothing changes anywhere
  open [bl] [who]        open the sealed documents and check them against the deed
  tamper [bl]            flip one bit: refused
  surrender [id]         buyer surrenders the deed for the cargo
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
