import { motion } from "framer-motion";
import { ArrowUpRight, Check, CloudOff, Copy, RotateCw } from "lucide-react";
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
      {name ? <b style={{ fontWeight: 600, color: "#1d242f" }}>{name}</b> : null}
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
      style={{ border: 0, background: "transparent", padding: 0, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, color: "#4b5563", font: "inherit" }}
      title="Copy"
    >
      <span className="mono">{label ?? short(text, 10, 8)}</span>
      {done ? <Check size={14} color="#15803d" /> : <Copy size={14} />}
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

export function Skeleton({ lines = 4 }: { lines?: number }) {
  return (
    <div className="skeleton" aria-busy="true" aria-label="Loading">
      {Array.from({ length: lines }, (_, i) => (
        <i key={i} style={{ width: `${[92, 70, 84, 56, 76][i % 5]}%` }} />
      ))}
    </div>
  );
}

export function StateMessage({ icon, title, children, action }: { icon: ReactNode; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="state">
      {icon}
      <b>{title}</b>
      {children ? <span style={{ maxWidth: 460 }}>{children}</span> : null}
      {action}
    </div>
  );
}

/** The chain could not be read: say so plainly and offer a retry. */
export function ChainError({ onRetry }: { onRetry: () => void }) {
  return (
    <StateMessage icon={<CloudOff size={22} color="#b42318" />} title="The testnet isn't answering right now.">
      Deeds are read live from QoreChain, and the network didn't respond. Nothing is wrong with your deed or your documents.
      <div>
        <button className="btn btn-ghost" style={{ marginTop: 14 }} onClick={onRetry}>
          <RotateCw size={15} /> Try again
        </button>
      </div>
    </StateMessage>
  );
}
