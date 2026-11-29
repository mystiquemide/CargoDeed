/**
 * addresses.ts - the addresses CargoDeed is wired with, computed up front.
 *
 * The EVM contract needs the registry's address, and the registry needs the
 * EVM contract's address as its controller. Both are known before either is
 * deployed:
 * - the registry is created with instantiate2, so its address depends only on
 *   the code checksum, our account and a fixed salt (wasmd / ADR-028);
 * - an EVM contract's Native account is its 20-byte address in bech32 (qor1).
 */
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";

import { bech32 } from "@scure/base";

export const SALT = Buffer.from(process.env.CARGODEED_SALT ?? "cargodeed-registry-v1", "utf8");
export const WASM = process.env.QORE_WASM ?? "artifacts/cargodeed_registry.wasm";

const sha256 = (...parts: Uint8Array[]) => {
  const h = createHash("sha256");
  for (const p of parts) h.update(p);
  return new Uint8Array(h.digest());
};
const u64 = (n: number) => {
  const b = Buffer.alloc(8);
  b.writeBigUInt64BE(BigInt(n));
  return b;
};

export const toNative = (bytes: Uint8Array) => bech32.encode("qor", bech32.toWords(bytes), false);
export const fromNative = (addr: string) => new Uint8Array(bech32.fromWords(bech32.decode(addr as `${string}1${string}`, false).words));

export function wasmChecksum(path = WASM): Uint8Array {
  return sha256(readFileSync(path));
}

/** wasmd instantiate2 address with fix_msg = false. */
export function registryAddress(creator: string, checksum = wasmChecksum()): string {
  const c = fromNative(creator);
  const key = Buffer.concat([u64(checksum.length), checksum, u64(c.length), c, u64(SALT.length), SALT, u64(0)]);
  const typ = sha256(Buffer.from("module"));
  return toNative(sha256(typ, Buffer.from("wasm\0"), key));
}

/** The qor1 account of an EVM address (same 20 bytes). */
export function evmToNative(evm: string): string {
  if (!/^0x[0-9a-fA-F]{40}$/.test(evm)) throw new Error(`not an EVM address: ${evm}`);
  return toNative(Buffer.from(evm.slice(2), "hex"));
}
