import { useQuery } from "@tanstack/react-query";
import { motion } from "framer-motion";
import {
  ArrowRight,
  ArrowUpRight,
  FileLock2,
  FileSignature,
  Fingerprint,
  KeyRound,
  Layers,
  LockKeyhole,
  Network,
  PackageCheck,
  ScanSearch,
  ShieldCheck,
  Ship,
  Wallet,
} from "lucide-react";
import { Link } from "react-router-dom";
import { client, deedCount, eventsOf, readDeed } from "../lib/chain";
import { CONTRACTS, REPO } from "../lib/config";
import { ATTACK_LABELS, RUNS } from "../lib/proofs";
import { ChainError, Party, Reveal, Skeleton, amount, short } from "../components/ui";
import { Footer } from "../components/Footer";

function useStats() {
  return useQuery({
    queryKey: ["stats"],
    queryFn: async () => {
      const [a, b, c, block, events] = await Promise.all([
        deedCount("ledger"),
        deedCount("ledgerQor"),
        deedCount("house"),
        client.getBlockNumber(),
        eventsOf("ledger"),
      ]);
      const settled = events.filter((e) => e.kind === "Settled").reduce((sum, e) => sum + (e.args.price as bigint), 0n);
      return { deeds: a + b + c, block, settled };
    },
    refetchInterval: 15_000,
  });
}

function LiveDeed() {
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["hero-deed"],
    queryFn: async () => {
      const n = await deedCount("ledger");
      for (let id = n; id >= 1; id--) {
        const d = await readDeed("ledger", id);
        if (d?.events.some((e) => e.kind === "Settled")) return d;
      }
      return n ? readDeed("ledger", n) : null;
    },
  });
  const settle = data?.events.find((e) => e.kind === "Settled");

  return (
    <motion.div
      className="card deed"
      initial={{ opacity: 0, y: 18 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.7, delay: 0.15, ease: [0.22, 1, 0.36, 1] }}
      style={{ boxShadow: "0 1px 2px rgba(0,0,0,0.04), 0 24px 48px -28px rgba(17,24,39,0.18)" }}
    >
      <div className="deed-top">
        <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
          <FileLock2 size={18} color="#0f5e59" />
          <span className="deed-title">{data ? `Deed #${data.id}` : "Deed"}</span>
          <span className="muted" style={{ fontSize: 13 }}>
            live on testnet
          </span>
        </div>
        {data ? (
          data.surrendered ? (
            <span className="tag tag-gray">Surrendered</span>
          ) : (
            <span className="tag tag-live">Live title</span>
          )
        ) : null}
      </div>
      {isError ? (
        <ChainError onRetry={() => void refetch()} />
      ) : isLoading ? (
        <Skeleton lines={6} />
      ) : (
      <>
      <div className="deed-body">
        <div className="field">
          <label>Bill of lading</label>
          <div className="mono">{data?.shipment?.blNumber}</div>
        </div>
        <div className="field">
          <label>Container</label>
          <div className="mono">{data?.shipment?.container ?? ""}</div>
        </div>
        <div className="field" style={{ gridColumn: "1 / -1" }}>
          <label>Goods</label>
          <div>{data?.shipment?.goods ?? ""}</div>
        </div>
        <div className="field">
          <label>Route</label>
          <div>{data?.shipment ? `${data.shipment.portLoad} to ${data.shipment.portDischarge}` : ""}</div>
        </div>
        <div className="field">
          <label>Settled</label>
          <div>{settle ? amount(settle.args.price as bigint, 6, "fUSD") : ""}</div>
        </div>
        <div className="field">
          <label>Carrier</label>
          <div>{data ? <Party address={data.carrier} /> : ""}</div>
        </div>
        <div className="field">
          <label>Holder</label>
          <div>{data ? <Party address={data.holder} /> : ""}</div>
        </div>
      </div>
      <div className="deed-foot">
        <Fingerprint size={15} color="#0f5e59" />
        <span>Documents</span>
        <span className="mono" >
          {data?.shipment ? short(data.shipment.docsHash, 12, 8) : ""}
        </span>
        <span style={{ marginLeft: "auto" }}>{data ? <Link className="link" to={`/explorer?c=ledger&id=${data.id}`}>Open</Link> : null}</span>
      </div>
      </>
      )}
    </motion.div>
  );
}

const FACTS = [
  {
    figure: "$74 to 92bn",
    text: "Africa's unmet trade finance demand in 2024, possibly $102.6bn by 2027.",
    source: "AfDB via GTReview",
    href: "https://www.gtreview.com/news/africa/africas-trade-finance-gap-tops-us74bn-as-banks-retreat-afdb-warns/",
  },
  {
    figure: "65 to 75%",
    text: "Share of documents under letters of credit refused the first time they are presented.",
    source: "ICC Academy",
    href: "https://academy.iccwbo.org/11-questions-that-will-help-you-master-documentary-credits/",
  },
  {
    figure: "$3.5bn",
    text: "Liabilities left by Hin Leong in 2020, a collapse behind forged trade documents.",
    source: "Trade Finance Global",
    href: "https://www.tradefinanceglobal.com/posts/commodity-trade-finance-keeps-falling-same-fraud-does-not-have-to/",
  },
  {
    figure: "100% by 2030",
    text: "Carriers' commitment to electronic bills of lading, signed today with classical keys.",
    source: "DCSA",
    href: "https://dcsa.org/standards/booking/adoption-guide-booking-and-bill-of-lading",
  },
];

const STEPS = [
  { icon: FileSignature, title: "Issue", text: "The carrier signs the deed with ML-DSA-87. A reused bill number or a second live deed for a container is refused." },
  { icon: LockKeyhole, title: "Seal", text: "Invoice, packing list and certificate of origin are encrypted to the buyer with ML-KEM-1024. Only their hash goes on chain." },
  { icon: Wallet, title: "Lock", text: "The buyer locks the price in fUSD against the deed." },
  { icon: ShieldCheck, title: "Settle", text: "The exporter endorses with ML-DSA-87. One transaction pays the exporter and moves the title, or does neither." },
  { icon: PackageCheck, title: "Surrender", text: "The buyer checks the documents against the deed and surrenders it for the cargo. It never moves again." },
];

const TECH = [
  { icon: Fingerprint, tag: "pqcVerify 0x0a01", title: "ML-DSA-87 on every title action", text: "Issue, endorse and surrender are verified on chain against the signer's registered key, read from pqcKeyStatus." },
  { icon: Network, tag: "CrossVM bridge 0x0901", title: "One transaction, two lanes", text: "The EVM contract writes the title into a governance-stored CosmWasm registry in the same transaction as the payment." },
  { icon: KeyRound, tag: "QoreSeal", title: "Documents only the buyer can open", text: "Hybrid ML-KEM-1024 and X25519 envelopes to QoreChain addresses, with keys bound to accounts by signed recipient cards." },
  { icon: Layers, tag: "Hybrid transactions", title: "Every native step signed twice", text: "Funding, key registration, proposals and conversions carry secp256k1 and ML-DSA-87 signatures." },
  { icon: Wallet, tag: "fUSD + ERC-20 module", title: "Settled in a stablecoin", text: "Bank coins are converted with MsgConvertCoin, then locked and paid out as ERC-20 on the EVM lane." },
  { icon: ScanSearch, tag: "QoreScan + qore CLI", title: "Checkable by anyone", text: "A CycloneDX crypto inventory of the contracts and keys, and independent reads with QoreChain's own CLI and MCP tools." },
];

export function Home() {
  const stats = useStats();
  const latestRun = RUNS.find((r) => r.steps.some((s) => s.step === "attacks"));
  const attacks = latestRun?.steps.find((s) => s.step === "attacks")?.results ?? {};
  const refusedTotal = RUNS.reduce((n, r) => n + Object.keys(r.steps.find((s) => s.step === "attacks")?.results ?? {}).length, 0);

  return (
    <>
      <section className="hero">
        <div className="wrap hero-grid">
          <div className="hero-copy">
            <motion.span className="eyebrow" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.5 }}>
              <Ship size={15} /> Post-quantum title for cargo at sea
            </motion.span>
            <motion.h1 initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: [0.22, 1, 0.36, 1] }}>
              The bill of lading a quantum computer can't forge.
            </motion.h1>
            <motion.p className="lead" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.08, ease: [0.22, 1, 0.36, 1] }}>
              CargoDeed gives every shipment one deed. Only an ML-DSA-87 signature can issue, sell or surrender it, and the buyer's payment and the title move in the same
              transaction on QoreChain.
            </motion.p>
            <motion.div className="hero-cta" initial={{ opacity: 0, y: 12 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, delay: 0.16, ease: [0.22, 1, 0.36, 1] }}>
              <Link to="/explorer" className="btn btn-primary">
                Explore live deeds <ArrowRight size={17} />
              </Link>
              <Link to="/verify" className="btn btn-ghost">
                Verify documents
              </Link>
            </motion.div>
          </div>
          <LiveDeed />
        </div>
      </section>

      <div className="wrap">
        <Reveal>
          <div className="stats">
            <div className="stat">
              <b>{stats.data ? stats.data.deeds : stats.isError ? "Offline" : "..."}</b>
              <span>Deeds issued on testnet</span>
            </div>
            <div className="stat">
              <b>{stats.data ? amount(stats.data.settled, 6, "fUSD") : stats.isError ? "Offline" : "..."}</b>
              <span>Settled atomically</span>
            </div>
            <div className="stat">
              <b>{refusedTotal}</b>
              <span>Attacks tried, all refused</span>
            </div>
            <div className="stat">
              <b className="mono" style={{ fontSize: 26 }}>
                {stats.data ? `#${stats.data.block.toLocaleString("en-US")}` : stats.isError ? "Offline" : "..."}
              </b>
              <span>Latest testnet block</span>
            </div>
          </div>
        </Reveal>
      </div>

      <section>
        <div className="wrap">
          <Reveal>
            <div className="section-head">
              <span className="eyebrow">The problem</span>
              <h2>Title to cargo still runs on paper and on keys that won't last.</h2>
              <p className="lead">
                A bill of lading is the title to goods at sea: whoever holds it can claim the cargo, and banks lend against it. Cloned bills are rising, exporters wait weeks
                for paper to be paid, and the digital versions being rolled out now are signed with keys a quantum computer will break.
              </p>
            </div>
          </Reveal>
          <div className="grid-4">
            {FACTS.map((f, i) => (
              <Reveal key={f.figure} delay={i * 0.06}>
                <div className="card card-pad fact" style={{ height: "100%" }}>
                  <b>{f.figure}</b>
                  <p>{f.text}</p>
                  <a className="source" href={f.href} target="_blank" rel="noreferrer">
                    {f.source} <ArrowUpRight size={12} />
                  </a>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section className="rule">
        <div className="wrap">
          <Reveal>
            <div className="section-head">
              <span className="eyebrow">How it works</span>
              <h2>One deed per shipment. Five steps, each signed post-quantum.</h2>
            </div>
          </Reveal>
          <Reveal>
            <div className="steps">
              {STEPS.map((s, i) => (
                <div className="step" key={s.title}>
                  <span className="step-n">0{i + 1}</span>
                  <div className="icon-box">
                    <s.icon size={20} />
                  </div>
                  <h3>{s.title}</h3>
                  <p>{s.text}</p>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      <section className="rule">
        <div className="wrap grid-2" style={{ gap: 56, alignItems: "start" }}>
          <Reveal>
            <div className="section-head" style={{ marginBottom: 0 }}>
              <span className="eyebrow">Refused on chain</span>
              <h2>A stolen classical key moves nothing.</h2>
              <p className="lead">
                Every end-to-end run tries these attacks against the live contract. Each is refused by the contract itself, with the reason below. The full log of every run
                is public.
              </p>
              <div>
                <Link to="/proof" className="btn btn-ghost">
                  See every run <ArrowRight size={16} />
                </Link>
              </div>
            </div>
          </Reveal>
          <Reveal delay={0.08}>
            <div className="refusals">
              {Object.entries(attacks).map(([k, reason]) => (
                <div className="refusal" key={k}>
                  <ShieldCheck size={18} />
                  <span>{ATTACK_LABELS[k] ?? k}</span>
                  <span className="mono muted">{reason}</span>
                </div>
              ))}
            </div>
          </Reveal>
        </div>
      </section>

      <section className="rule">
        <div className="wrap">
          <Reveal>
            <div className="section-head">
              <span className="eyebrow">Built on QoreChain</span>
              <h2>What CargoDeed uses from QoreChain.</h2>
            </div>
          </Reveal>
          <div className="tech">
            {TECH.map((t, i) => (
              <Reveal key={t.title} delay={(i % 3) * 0.06}>
                <div className="card card-pad" style={{ height: "100%" }}>
                  <div className="icon-box">
                    <t.icon size={20} />
                  </div>
                  <span className="code-tag">{t.tag}</span>
                  <h3>{t.title}</h3>
                  <p>{t.text}</p>
                </div>
              </Reveal>
            ))}
          </div>
        </div>
      </section>

      <section style={{ paddingTop: 0 }}>
        <div className="wrap">
          <Reveal>
            <div className="card cta">
              <div style={{ display: "grid", gap: 10 }}>
                <h2 style={{ fontSize: 30 }}>Check every claim on chain.</h2>
                <p className="muted" style={{ margin: 0 }}>
                  Contracts {short(CONTRACTS.ledger.address, 6, 4)} and {short(CONTRACTS.house.address, 6, 4)} on the qorechain-diana testnet. Source, tests and threat model
                  are open.
                </p>
              </div>
              <div className="hero-cta" style={{ marginTop: 0 }}>
                <Link to="/explorer" className="btn btn-primary">
                  Open the explorer <ArrowRight size={17} />
                </Link>
                <a href={REPO} target="_blank" rel="noreferrer" className="btn btn-ghost">
                  Source code <ArrowUpRight size={16} />
                </a>
              </div>
            </div>
          </Reveal>
        </div>
      </section>
      <Footer />
    </>
  );
}
