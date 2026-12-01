import { mldsa87 } from "@qorechain/pqc";
import { decodeFunctionData, hexToBytes, parseAbi, type Address, type Hex } from "viem";
import { client } from "./chain";
import { CONTRACTS, type ContractKey } from "./config";

const ABI = parseAbi([
  "struct Shipment { string blNumber; string container; string goods; string quantity; string portLoad; string portDischarge; bytes32 docsHash; }",
  "function issue(Shipment s, address carrier, address holder, bytes carrierSig)",
  "function settle(uint256 id, bytes holderSig)",
  "function surrender(uint256 id, bytes holderSig)",
  "function issueMessage(Shipment s, address carrier, address holder) view returns (bytes)",
  "function endorseMessage(uint256 id) view returns (bytes)",
  "function surrenderMessage(uint256 id) view returns (bytes)",
  "function deeds(uint256) view returns (address carrier, address holder, bool surrendered)",
  "function pqcKeyStatus(address) view returns (bool registered, uint8 algorithmId, bytes pubkey, bool possessionProven)",
]);

const PQC_KEYS: Address = "0x0000000000000000000000000000000000000a02";

export interface SigCheck {
  action: "issue" | "settle" | "surrender";
  signer: Address;
  ok: boolean;
  keyBytes: number;
  sigBytes: number;
  messageBytes: number;
}

/**
 * Re-checks a title action's ML-DSA-87 signature in the browser with @qorechain/pqc.
 * The signature comes from the transaction's own call data, the signed message is rebuilt
 * by the contract as it stood one block before the transaction, and the public key is the
 * one the signer registered on chain. Nothing is taken from CargoDeed's servers.
 */
export async function checkSignature(key: ContractKey, txHash: Hex): Promise<SigCheck> {
  const address = CONTRACTS[key].address;
  const tx = await client.getTransaction({ hash: txHash });
  const { functionName, args } = decodeFunctionData({ abi: ABI, data: tx.input });
  const blockNumber = tx.blockNumber - 1n;

  let message: Hex;
  let signer: Address;
  let signature: Hex;
  if (functionName === "issue") {
    const [shipment, carrier, holder, carrierSig] = args;
    message = await client.readContract({ address, abi: ABI, functionName: "issueMessage", args: [shipment, carrier, holder], blockNumber });
    signer = carrier;
    signature = carrierSig;
  } else if (functionName === "settle" || functionName === "surrender") {
    const [id, holderSig] = args;
    const view = functionName === "settle" ? "endorseMessage" : "surrenderMessage";
    message = await client.readContract({ address, abi: ABI, functionName: view, args: [id], blockNumber });
    const [, holder] = await client.readContract({ address, abi: ABI, functionName: "deeds", args: [id], blockNumber });
    signer = holder;
    signature = holderSig;
  } else {
    throw new Error(`${functionName} carries no title signature`);
  }

  const [registered, , pubkey, proven] = await client.readContract({ address: PQC_KEYS, abi: ABI, functionName: "pqcKeyStatus", args: [signer] });
  const key_ = hexToBytes(pubkey);
  const sig = hexToBytes(signature);
  const msg = hexToBytes(message);
  return {
    action: functionName,
    signer,
    ok: registered && proven && mldsa87.verify(key_, msg, sig),
    keyBytes: key_.length,
    sigBytes: sig.length,
    messageBytes: msg.length,
  };
}
