import { ArrowUpRight, Check, CloudOff, Copy, RotateCw } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { formatUnits } from "viem";
import { PARTIES, evmAddress } from "../lib/config";

/** Static wrapper. The hero carries the page's only entrance motion. */
export function Reveal({ children }: { children: ReactNode; delay?: number }) {
  return <div>{children}</div>;
}

/** The signature mark: an inked stamp for a title action verified with ML-DSA-87. */
export function Seal({ size = 104 }: { size?: number }) {
  const id = useId();
  return (
    <svg className="seal" width={size} height={size} viewBox="0 0 100 100" role="img" aria-label="ML-DSA-87 verified on QoreChain">
      <defs>
        <path id={id} d="M50 50 m-38 0 a38 38 0 1 1 76 0 a38 38 0 1 1 -76 0" />
      </defs>
      <circle cx="50" cy="50" r="47" fill="none" strokeWidth="1.5" />
      <circle cx="50" cy="50" r="31" fill="none" strokeWidth="1" />
      <text className="seal-ring">
        <textPath href={`#${id}`} textLength="226">
          VERIFIED ON QORECHAIN · POST-QUANTUM ·
        </textPath>
      </text>
      <text className="seal-mid" x="50" y="47" textAnchor="middle">
        ML-DSA
      </text>
      <text className="seal-num" x="50" y="62" textAnchor="middle">
        87
      </text>
    </svg>
  );
}

export function SealMark() {
  return (
    <span className="seal-mark">
      <svg width="18" height="18" viewBox="0 0 20 20" aria-hidden="true">
        <circle cx="10" cy="10" r="9" fill="none" strokeWidth="1.25" />
        <circle cx="10" cy="10" r="6.5" fill="none" strokeWidth="1" />
        <path d="M7 10.2l2 2 4-4.2" fill="none" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      ML-DSA-87 verified
    </span>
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
      style={{ border: 0, background: "transparent", padding: 0, cursor: "pointer", display: "inline-flex", alignItems: "center", gap: 6, color: "#6b7280", font: "inherit" }}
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
