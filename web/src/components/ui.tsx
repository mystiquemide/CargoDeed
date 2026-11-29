import { motion } from "framer-motion";
import { ArrowUpRight, Check, Copy } from "lucide-react";
import { useState, type ReactNode } from "react";
import { formatUnits } from "viem";
import { PARTIES, evmAddress } from "../lib/config";

export function Reveal({ children, delay = 0 }: { children: ReactNode; delay?: number }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 14 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: "-60px" }}
      transition={{ duration: 0.5, delay, ease: [0.22, 1, 0.36, 1] }}
    >
      {children}
    </motion.div>
  );
}

export const short = (s: string, head = 8, tail = 6) => (s.length > head + tail + 1 ? `${s.slice(0, head)}…${s.slice(-tail)}` : s);

export function amount(value: bigint, decimals: number, symbol: string) {
  const n = Number(formatUnits(value, decimals));
  return `${n.toLocaleString("en-US", { maximumFractionDigits: 4 })} ${symbol}`;
}

export function Party({ address }: { address: string }) {
  const name = PARTIES[address.toLowerCase()];
  return (
    <a className="link" href={evmAddress(address)} target="_blank" rel="noreferrer">
      {name ? <b style={{ fontWeight: 600, color: "#14130f" }}>{name}</b> : null}
      <span className="mono">{short(address, 6, 4)}</span>
    </a>
  );
}

export function CopyText({ text, label }: { text: string; label?: string }) {
  const [done, setDone] = useState(false);
  return (
    <button
      type="button"
      onClick={() => {
        void navigator.clipboard.writeText(text);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
      style={{ border: 0, background: "transparent", padding: 0, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, color: "#4a4842", font: "inherit" }}
      title="Copy"
    >
      <span className="mono">{label ?? short(text, 10, 8)}</span>
      {done ? <Check size={14} color="#1f7a4d" /> : <Copy size={14} />}
    </button>
  );
}

export function ExtLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <a className="link" href={href} target="_blank" rel="noreferrer">
      {children}
      <ArrowUpRight size={14} />
    </a>
  );
}
