import { ArrowUpRight, Check, CloudOff, Copy, RotateCw } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { useQuery } from "@tanstack/react-query";
import { formatUnits } from "viem";
import { cosmosTxHash } from "../lib/chain";
import { NETWORK, PARTIES, evmAddress } from "../lib/config";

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
      title="Copy full hash"
      aria-label={`Copy full hash ${text}`}
    >
      <span className="mono">{label ?? short(text, 10, 8)}</span>
      {done ? <Check size={14} color="#15803d" /> : <Copy size={14} />}
      <span className="sr-only" aria-live="polite">
        {done ? "Copied" : ""}
      </span>
    </button>
  );
}

export const EXPLORER_HINT = "Opens QoreChain's explorer. If it shows Mainnet, switch it to Testnet at the top.";

/** Links a transaction to QoreChain's explorer by its Cosmos hash, resolving EVM hashes through the REST API. */
export function TxLink({ hash, children, className = "link" }: { hash: string; children: ReactNode; className?: string }) {
  const evm = hash.startsWith("0x");
  const resolved = useQuery({ queryKey: ["cosmos-hash", hash], queryFn: () => cosmosTxHash(hash), enabled: evm, staleTime: Infinity });
  const native = evm ? resolved.data : hash;
  const href = native
    ? `${NETWORK.explorer}/tx/${native}`
    : `${NETWORK.rest}/cosmos/tx/v1beta1/txs?query=${encodeURIComponent(`ethereum_tx.ethereumTxHash='${hash}'`)}`;
  return (
    <a className={className} href={href} target="_blank" rel="noreferrer" title={EXPLORER_HINT}>
      {children}
    </a>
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

export function Skeleton({ lines = 4, label = "Loading deeds from the testnet" }: { lines?: number; label?: string }) {
  return (
    <div className="skeleton" role="status" aria-busy="true" aria-label={label}>
      {Array.from({ length: lines }, (_, i) => (
        <i key={i} style={{ width: `${[92, 70, 84, 56, 76][i % 5]}%` }} />
      ))}
    </div>
  );
}

export function StateMessage({
  icon,
  title,
  children,
  action,
  role,
}: {
  icon: ReactNode;
  title: string;
  children?: ReactNode;
  action?: ReactNode;
  role?: "alert" | "status";
}) {
  return (
    <div className="state" role={role}>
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
    <StateMessage role="alert" icon={<CloudOff size={22} color="#b42318" />} title="The testnet isn't answering">
      Deeds are read live from QoreChain and the network didn't respond. Anything already on chain is unaffected. Try again, or check the network on the
      QoreChain explorer.
      <div style={{ display: "flex", gap: 10, justifyContent: "center", flexWrap: "wrap", marginTop: 14 }}>
        <button className="btn btn-ghost" onClick={onRetry}>
          <RotateCw size={15} /> Try again
        </button>
        <a className="btn btn-ghost" href={`${NETWORK.explorer}/?network=testnet`} target="_blank" rel="noreferrer">
          QoreChain explorer <ArrowUpRight size={15} />
        </a>
      </div>
    </StateMessage>
  );
}
