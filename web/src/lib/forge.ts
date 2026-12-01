import { mldsa87 } from "@qorechain/pqc";
import { BaseError, ContractFunctionRevertedError, bytesToHex, hexToBytes, parseAbi, type Address, type Hex } from "viem";
import { client } from "./chain";
import { CONTRACTS, type ContractKey } from "./config";

const ABI = parseAbi([
  "struct Shipment { string blNumber; string container; string goods; string quantity; string portLoad; string portDischarge; bytes32 docsHash; }",
  "function issue(Shipment s, address carrier, address holder, bytes carrierSig) returns (uint256)",
  "function issueMessage(Shipment s, address carrier, address holder) view returns (bytes)",
  "error KeyNotRegistered(address account)",
  "error KeyNotProven(address account)",
  "error BadPqcSignature()",
  "error BadField()",
  "error BadAddress()",
]);

export interface ForgeResult {
  refusedWith: string | null;
  bill: string;
  keyBytes: number;
  sigBytes: number;
  validUnderOwnKey: boolean;
}

const randomDigits = (n: number) => Array.from(crypto.getRandomValues(new Uint8Array(n)), (b) => b % 10).join("");
const randomAddress = () => bytesToHex(crypto.getRandomValues(new Uint8Array(20))) as Address;

/**
 * Plays an attacker who wants to issue a bill in the real carrier's name. The browser makes a
 * fresh ML-DSA-87 key, signs the exact message the contract expects, and submits issue() as a
 * read-only call. Nothing is signed by a wallet and nothing is sent.
 */
export async function forgeIssue(key: ContractKey, carrier: Address): Promise<ForgeResult> {
  const address = CONTRACTS[key].address;
  const shipment = {
    blNumber: `FORGED-${randomDigits(8)}`,
    container: `FAKE${randomDigits(7)}`,
    goods: "Cocoa beans, grade 1",
    quantity: "1000 BAGS",
    portLoad: "GHTEM",
    portDischarge: "NLRTM",
    docsHash: bytesToHex(crypto.getRandomValues(new Uint8Array(32))) as Hex,
  };
  const attacker = randomAddress();

  const message = await client.readContract({ address, abi: ABI, functionName: "issueMessage", args: [shipment, carrier, attacker] });
  const { publicKey, secretKey } = mldsa87.keygen();
  const msg = hexToBytes(message);
  const sig = mldsa87.sign(secretKey, msg);

  let refusedWith: string | null = null;
  try {
    await client.simulateContract({ address, abi: ABI, functionName: "issue", args: [shipment, carrier, attacker, bytesToHex(sig)], account: attacker });
  } catch (err) {
    const reverted = err instanceof BaseError ? err.walk((e) => e instanceof ContractFunctionRevertedError) : null;
    if (!(reverted instanceof ContractFunctionRevertedError)) throw err;
    refusedWith = reverted.data?.errorName ?? "reverted";
  }
  return { refusedWith, bill: shipment.blNumber, keyBytes: publicKey.length, sigBytes: sig.length, validUnderOwnKey: mldsa87.verify(publicKey, msg, sig) };
}
