import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import { ArrowLeftRight, ArrowRight, Check, Copy, FileSignature, Layers, PackageCheck, ShieldCheck, Wallet } from "lucide-react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { client, deedCount, readDeed, type DeedView } from "../../lib/chain";
import { CONTRACTS } from "../../lib/config";
import { RUNS } from "../../lib/proofs";
import { ChainError, Party, Seal, Skeleton, amount, short } from "../../components/ui";

const COMMAND = "pnpm deed e2e 250";

const EVENT_LABEL: Record<string, { icon: typeof Wallet; text: string }> = {
  Issued: { icon: FileSignature, text: "Issued by the carrier, ML-DSA-87 verified" },
  Locked: { icon: Wallet, text: "Buyer locked the payment" },
  Settled: { icon: ArrowLeftRight, text: "Exporter paid, title moved, one transaction" },
  Surrendered: { icon: PackageCheck, text: "Surrendered for the cargo" },
  Refunded: { icon: Wallet, text: "Payment refunded" },
};

function useHeroData() {
  return useQuery({
    queryKey: ["hero"],
    queryFn: async () => {
      const [a, b, c, block] = await Promise.all([deedCount("ledger"), deedCount("ledgerQor"), deedCount("house"), client.getBlockNumber()]);
      let deed: DeedView | null = null;
      for (let id = a; id >= 1 && !deed; id--) {
        const d = await readDeed("ledger", id);
        if (d?.events.some((e) => e.kind === "Settled")) deed = d;
      }
      return { deeds: a + b + c, block, deed };
    },
    refetchInterval: 20_000,
  });
}

export function CopyCommand() {
  const [done, setDone] = useState(false);
  return (
    <button
      className="code-pill"
      onClick={() => {
        void navigator.clipboard.writeText(COMMAND);
        setDone(true);
        setTimeout(() => setDone(false), 1400);
      }}
      title="Copy command"
      aria-label={`Copy command: ${COMMAND}`}
    >
      <span>
        <span className="prompt">$ </span>
        {COMMAND}
      </span>
      {done ? <Check size={15} /> : <Copy size={15} />}
      <span className="sr-only" aria-live="polite">
        {done ? "Copied" : ""}
      </span>
    </button>
  );
}

function Console({ data, isLoading, isError, retry }: { data?: { deed: DeedView | null }; isLoading: boolean; isError: boolean; retry: () => void }) {
  const d = data?.deed;
  const settle = d?.events.find((e) => e.kind === "Settled");
  return (
    <motion.div
      className="console"
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.6, delay: 0.2, ease: [0.22, 1, 0.36, 1] }}
    >
      <div className="console-bar">
        <div className="console-dots">
          <i />
          <i />
          <i />
        </div>
        <span className="console-url">cargodeed.midelabs.xyz/explorer</span>
      </div>
      <div className="console-body">
        <aside className="console-side">
          <span className="cs-label">Contracts</span>
          <span className="cs-item on">
            <Layers size={15} /> {CONTRACTS.ledger.short}
          </span>
          <span className="cs-item">
            <Layers size={15} /> {CONTRACTS.house.short}
          </span>
          <span className="cs-item">
            <Layers size={15} /> {CONTRACTS.ledgerQor.short}
          </span>
          <span className="cs-label" style={{ marginTop: 12 }}>
            Checks
          </span>
          <span className="cs-item">
            <ShieldCheck size={15} /> pqcVerify
          </span>
          <span className="cs-item">
            <ShieldCheck size={15} /> Bill index
          </span>
        </aside>
        <div className="console-main">
          {isError ? (
            <ChainError onRetry={retry} />
          ) : isLoading || !d ? (
            <Skeleton lines={7} />
          ) : (
            <>
              <div className="cm-head">
                <span className="cm-title">Deed #{d.id}</span>
                <span className={`tag ${d.surrendered ? "tag-gray" : "tag-live"}`}>{d.surrendered ? "Surrendered" : "Live title"}</span>
              </div>
              <div className="bl-doc">
                <div className="bl-top">
                  <div>
                    <span className="bl-kind">Bill of lading</span>
                    <span className="bl-no mono">{d.shipment?.blNumber}</span>
                  </div>
                  <Seal size={96} />
                </div>
                <dl className="bl-grid">
                  <div>
                    <dt>Issued by</dt>
                    <dd>
                      <Party address={d.carrier} />
                    </dd>
                  </div>
                  <div>
                    <dt>Held by</dt>
                    <dd>
                      <Party address={d.holder} />
                    </dd>
                  </div>
                  <div>
                    <dt>Container</dt>
                    <dd className="mono">{d.shipment?.container}</dd>
                  </div>
                  <div>
                    <dt>Port of loading</dt>
                    <dd>{d.shipment?.portLoad}</dd>
                  </div>
                  <div>
                    <dt>Port of discharge</dt>
                    <dd>{d.shipment?.portDischarge}</dd>
                  </div>
                  <div>
                    <dt>Settled</dt>
                    <dd>{settle ? amount(settle.args.price as bigint, 6, "fUSD") : "Open"}</dd>
                  </div>
                  <div className="wide">
                    <dt>Goods</dt>
                    <dd>{d.shipment?.goods}</dd>
                  </div>
                </dl>
              </div>
              <div className="cm-rows">
                {d.events.map((e) => {
                  const m = EVENT_LABEL[e.kind];
                  return (
                    <div className="cm-row" key={`${e.tx}-${e.kind}`}>
                      <m.icon size={15} />
                      <span>{m.text}</span>
                      <span className="mono">{short(e.tx, 6, 4)}</span>
                    </div>
                  );
                })}
              </div>
              <div className="cm-hash">
                <span>docs sha256</span>
                <span>{d.shipment ? short(d.shipment.docsHash, 18, 12) : ""}</span>
              </div>
            </>
          )}
        </div>
      </div>
    </motion.div>
  );
}

export function Hero() {
  const q = useHeroData();
  const refused = RUNS.reduce((n, r) => n + Object.keys(r.steps.find((s) => s.step === "attacks")?.results ?? {}).length, 0);
  const fade = (delay: number) => ({
    initial: { opacity: 0, y: 12 },
    animate: { opacity: 1, y: 0 },
    transition: { duration: 0.55, delay, ease: [0.22, 1, 0.36, 1] as const },
  });

  return (
    <section className="lp-hero">
      <div className="wrap">
        <motion.h1 {...fade(0)}>The bill of lading a quantum computer can't forge</motion.h1>
        <motion.p className="lp-sub" {...fade(0.06)}>
          One deed per shipment on QoreChain. Only an ML-DSA-87 signature can issue, sell or surrender it, and the buyer's payment and the title move in the same
          transaction.
        </motion.p>
        <motion.ul className="lp-checks" {...fade(0.1)}>
          <li>
            <Check size={16} /> Signed with ML-DSA-87
          </li>
          <li>
            <Check size={16} /> Paid and transferred in one transaction
          </li>
          <li>
            <Check size={16} /> Documents sealed with ML-KEM-1024
          </li>
        </motion.ul>
        <motion.div className="lp-cta" {...fade(0.14)}>
          <Link to="/explorer" className="btn btn-primary">
            Explore live deeds <ArrowRight size={16} />
          </Link>
          <CopyCommand />
        </motion.div>
        <motion.p className="lp-proof" {...fade(0.18)}>
          <b>{q.data ? q.data.deeds : "..."}</b> deeds on the testnet, <b>{refused}</b> attacks refused, latest block{" "}
          <b className="mono">{q.data ? `#${q.data.block.toLocaleString("en-US")}` : "..."}</b>
        </motion.p>
        <Console data={q.data} isLoading={q.isLoading} isError={q.isError} retry={() => void q.refetch()} />
      </div>
    </section>
  );
}
