import { ArrowRight, ArrowUpRight, Check, ChevronDown, FileLock2, Fingerprint, KeyRound, Layers, Network, ScanSearch, ShieldCheck, Wallet, X } from "lucide-react";
import { useQuery } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { Link } from "react-router-dom";
import { deedCount } from "../../lib/chain";
import { CONTRACTS, FEST, FILM, REGISTRY, REPO } from "../../lib/config";
import { ATTACK_LABELS, RUNS, shortReason, type ProofStep } from "../../lib/proofs";
import { Reveal, TxLink, short } from "../../components/ui";
import { CopyCommand } from "./Hero";

const latest = RUNS[0];
const step = (name: string): ProofStep | undefined => latest?.steps.find((s) => s.step === name);

function Head({ label, title, sub, center }: { label: string; title: string; sub?: ReactNode; center?: boolean }) {
  return (
    <Reveal>
      <div className={`lp-head${center ? " center" : ""}`}>
        <span className="lp-label">{label}</span>
        <h2>{title}</h2>
        {sub ? <p>{sub}</p> : null}
      </div>
    </Reveal>
  );
}

/* S2 */

const STACK = [
  { icon: Fingerprint, name: "pqcVerify", code: "0x0a01" },
  { icon: Network, name: "CrossVM bridge", code: "0x0901" },
  { icon: KeyRound, name: "QoreSeal", code: "ML-KEM-1024" },
  { icon: Layers, name: "Hybrid signing", code: "ML-DSA-87" },
  { icon: Wallet, name: "fUSD", code: "ERC-20 module" },
  { icon: ScanSearch, name: "QoreScan", code: "CycloneDX CBOM" },
];

export function TrustStrip() {
  return (
    <section className="lp-trust">
      <div className="wrap">
        <p className="lp-trust-title">Built on QoreChain primitives, live on the qorechain-diana testnet</p>
        <div className="lp-trust-row">
          {STACK.map((s) => (
            <div key={s.name} className="lp-trust-item">
              <s.icon size={20} />
              <div>
                <b>{s.name}</b>
                <span className="mono">{s.code}</span>
              </div>
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* S3 */

const BEFORE = [
  "Three paper originals, couriered between banks and buyers",
  "A cloned or forged original is hard to spot until the cargo is gone",
  "Payment and title move separately, so one side carries the risk",
  "Invoices and certificates travel as plain email attachments",
  "Digital versions are signed with keys a quantum computer can break",
];
const AFTER = [
  "One deed per shipment, held on chain by whoever owns the cargo",
  "A reused bill number or a second live deed for a container is refused",
  "The buyer's payment and the title move in one transaction, or neither does",
  "Documents are sealed to the buyer with ML-KEM-1024, only the hash is public",
  "Issue, endorse and surrender each need an ML-DSA-87 signature",
];

export function BeforeAfter() {
  return (
    <section>
      <div className="wrap">
        <Head
          center
          label="Before and after"
          title="Same shipment, different title"
          sub="A bill of lading is the title to goods at sea. Whoever holds it claims the cargo, and banks lend against it."
        />
        <div className="lp-compare">
          <Reveal>
            <div className="lp-col">
              <div className="lp-col-head">
                <span className="lp-col-tag">Today</span>
                <b>Paper bill of lading</b>
              </div>
              <ul>
                {BEFORE.map((t) => (
                  <li key={t}>
                    <X size={16} className="no" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
          <Reveal delay={0.06}>
            <div className="lp-col on">
              <div className="lp-col-head">
                <span className="lp-col-tag on">CargoDeed</span>
                <b>Post-quantum deed on QoreChain</b>
              </div>
              <ul>
                {AFTER.map((t) => (
                  <li key={t}>
                    <Check size={16} className="yes" />
                    {t}
                  </li>
                ))}
              </ul>
            </div>
          </Reveal>
        </div>
      </div>
    </section>
  );
}

/* S4 */

function Term({ lines }: { lines: { t: string; k?: "cmd" | "ok" | "dim" }[] }) {
  return (
    <div className="lp-term">
      {lines.map((l, i) => (
        <div key={i} className={l.k ?? ""}>
          {l.k === "cmd" ? <span className="prompt">$ </span> : null}
          {l.t}
        </div>
      ))}
    </div>
  );
}

const txLine = (s?: ProofStep) => (s?.tx ? `tx ${short(s.tx, 8, 6)}  gas ${s.gasUsed?.toLocaleString("en-US")}` : "tx pending");

export function ThreeSteps() {
  const attacks = Object.keys(step("attacks")?.results ?? {}).length;
  const STEPS = [
    {
      n: "01",
      title: "Issue",
      text: "The carrier signs the shipment with ML-DSA-87. pqcVerify checks it against the carrier's registered key before the deed exists.",
      lines: [
        { t: "pnpm deed issue", k: "cmd" as const },
        { t: `bill ${String(step("seal")?.bl ?? "")}`, k: "dim" as const },
        { t: "pqcVerify ML-DSA-87  ok", k: "ok" as const },
        { t: txLine(step("issue")), k: "dim" as const },
      ],
    },
    {
      n: "02",
      title: "Settle",
      text: "The buyer locks the price. The exporter endorses with ML-DSA-87, and one transaction pays the exporter and moves the title.",
      lines: [
        { t: "pnpm deed settle", k: "cmd" as const },
        { t: `${attacks} attacks tried first, all refused`, k: "dim" as const },
        { t: "paid + title moved  ok", k: "ok" as const },
        { t: txLine(step("settle")), k: "dim" as const },
      ],
    },
    {
      n: "03",
      title: "Surrender",
      text: "The buyer opens the sealed documents, checks their hash against the deed and surrenders it for the cargo. It never moves again.",
      lines: [
        { t: "pnpm deed surrender", k: "cmd" as const },
        { t: "documents hash matches deed", k: "dim" as const },
        { t: "deed surrendered  ok", k: "ok" as const },
        { t: txLine(step("surrender")), k: "dim" as const },
      ],
    },
  ];
  return (
    <section className="lp-band">
      <div className="wrap">
        <Head
          center
          label="How it works"
          title="Three signatures from ship to shore"
          sub="Every line below comes from the latest end-to-end run on the testnet."
        />
        <div className="lp-steps">
          {STEPS.map((s, i) => (
            <Reveal key={s.n} delay={i * 0.06}>
              <div className={`lp-card${s.n === "02" ? " core" : ""}`}>
                <Term lines={s.lines} />
                <span className="lp-num mono">{s.n}</span>
                <h3>{s.title}</h3>
                <p>{s.text}</p>
              </div>
            </Reveal>
          ))}
        </div>
      </div>
    </section>
  );
}

/* S5 */

function Row({ label, title, bullets, link, panel, flip }: { label: string; title: string; bullets: string[]; link: ReactNode; panel: ReactNode; flip?: boolean }) {
  return (
    <div className={`lp-row${flip ? " flip" : ""}`}>
      <Reveal>
        <div className="lp-row-copy">
          <span className="lp-label">{label}</span>
          <h3>{title}</h3>
          <ul>
            {bullets.map((b) => (
              <li key={b}>
                <Check size={16} />
                {b}
              </li>
            ))}
          </ul>
          {link}
        </div>
      </Reveal>
      <Reveal delay={0.06}>{panel}</Reveal>
    </div>
  );
}

function Panel({ title, rows, code }: { title: string; rows: [string, ReactNode][]; code?: string }) {
  return (
    <div className="lp-panel">
      <div className="lp-panel-head">
        <FileLock2 size={15} />
        <span>{title}</span>
      </div>
      <dl>
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      {code ? <pre className="lp-code">{code}</pre> : null}
    </div>
  );
}

export function ProductRows() {
  const seal = step("seal");
  const open = step("open");
  const tamper = step("tamper");
  const houseDeeds = useQuery({ queryKey: ["count", "house"], queryFn: () => deedCount("house") });
  return (
    <section>
      <div className="wrap">
        <Head label="What's inside" title="Two lanes, one deed" sub="Payment runs on the EVM lane, title lives on the Native lane, and the documents never touch the chain in the clear." />
        <div className="lp-rows">
          <Row
            label="EVM lane"
            title="CargoDeedHouse"
            bullets={[
              "Verifies every ML-DSA-87 signature through the pqcVerify precompile",
              "Locks the buyer's fUSD and pays the exporter in the settle transaction",
              "Writes the title into the Native registry through the CrossVM bridge in that same transaction",
            ]}
            link={
              houseDeeds.data ? (
                <Link className="link" to="/explorer?c=house">
                  Open in the explorer <ArrowRight size={14} />
                </Link>
              ) : (
                <span className="muted" style={{ fontSize: 14 }}>
                  Reading the House contract on testnet
                </span>
              )
            }
            panel={
              <Panel
                title="CargoDeedHouse.sol"
                rows={[
                  ["Address", <span className="mono">{short(CONTRACTS.house.address, 8, 6)}</span>],
                  ["Settles in", "fUSD, 6 decimals"],
                  ["Bridge", <span className="mono">0x…0901</span>],
                ]}
                code={`BRIDGE.call(abi.encodeWithSignature(\n  "executeCrossVMCall(uint8,string,bytes)",\n  NATIVE, registry, payload));\nif (!ok) revert BridgeCallFailed(ret);`}
              />
            }
          />
          <Row
            flip
            label="Native lane"
            title="cargodeed-registry"
            bullets={[
              "CosmWasm contract stored by governance proposal #55, after the QoreChain team rebuilt it and matched the checksum",
              "No admin. Only the House contract can write, and a surrendered deed is final",
              "Keeps every bill number forever, so a cloned bill is refused years later",
            ]}
            link={
              <a className="link" href={`${REPO}/tree/main/native`} target="_blank" rel="noreferrer">
                Read the contract <ArrowUpRight size={14} />
              </a>
            }
            panel={
              <Panel
                title="registry query"
                rows={[
                  ["Address", <span className="mono">{short(REGISTRY, 10, 6)}</span>],
                  ["Code id", "868"],
                  ["Admin", "none"],
                ]}
                code={`{ "by_bl": { "bl_number": "${String(seal?.bl ?? "CDGH…")}" } }\n→ holder, status, docs_hash`}
              />
            }
          />
          <Row
            label="Documents"
            title="QoreSeal envelopes"
            bullets={[
              "Invoice, packing list and certificate of origin sealed with hybrid ML-KEM-1024 and X25519",
              "Only the buyer and the exporter can open them, and only their SHA-256 goes on chain",
              "Flip one bit and the envelope no longer opens or matches the deed",
            ]}
            link={
              <Link className="link" to="/verify">
                Verify an envelope <ArrowRight size={14} />
              </Link>
            }
            panel={
              <Panel
                title={`${String(seal?.bl ?? "shipment")}.qoreseal`}
                rows={[
                  ["Envelope", `${Number(seal?.envelopeBytes ?? 0).toLocaleString("en-US")} bytes`],
                  ["Recipients", `${(seal?.recipients as string[] | undefined)?.length ?? 0} QoreChain addresses`],
                  ["Opened by buyer", open?.hashMatchesDeed ? "hash matches the deed" : "pending"],
                  ["One bit flipped", String(tamper?.refused ?? "pending")],
                ]}
              />
            }
          />
        </div>
      </div>
    </section>
  );
}

/* S6 */

export function WhatChanges() {
  const attacks = Object.entries(step("attacks")?.results ?? {});
  const settle = step("settle");
  return (
    <section className="lp-band">
      <div className="wrap lp-split">
        <div>
          <Head
            label="Refused on chain"
            title="A stolen classical key moves nothing"
            sub="Each run tries these attacks against the live contract before settling. The contract refuses every one and says why."
          />
          <Reveal>
            <div className="lp-attacks">
              {attacks.map(([k, reason]) => (
                <div key={k}>
                  <ShieldCheck size={16} />
                  <span>{ATTACK_LABELS[k] ?? k}</span>
                  <span className="mono">{shortReason(reason)}</span>
                </div>
              ))}
            </div>
          </Reveal>
          <Link to="/proof" className="btn btn-ghost" style={{ marginTop: 24 }}>
            See every run <ArrowRight size={16} />
          </Link>
        </div>
        <Reveal delay={0.08}>
          <div className="lp-hub" aria-label="Settlement in one transaction">
            <svg viewBox="0 0 400 400" aria-hidden="true">
              <line x1="200" y1="200" x2="70" y2="70" />
              <line x1="200" y1="200" x2="330" y2="70" />
              <line x1="200" y1="200" x2="70" y2="330" />
              <line x1="200" y1="200" x2="330" y2="330" />
            </svg>
            <div className="hub-node n1">
              <b>Buyer</b>
              <span>fUSD locked</span>
            </div>
            <div className="hub-node n2">
              <b>Exporter</b>
              <span>ML-DSA-87 endorsement</span>
            </div>
            <div className="hub-node n3">
              <b>pqcVerify</b>
              <span>signature checked</span>
            </div>
            <div className="hub-node n4">
              <b>Title</b>
              <span>holder changed</span>
            </div>
            <div className="hub-core">
              <span className="lp-label">One transaction</span>
              <b>Settle</b>
              {settle?.tx ? (
                <TxLink hash={settle.tx} className="mono">
                  {short(settle.tx, 6, 4)}
                </TxLink>
              ) : null}
            </div>
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* S7 */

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

export function Numbers() {
  return (
    <section>
      <div className="wrap">
        <Head label="The problem" title="Title to cargo still runs on paper" sub="And the digital versions being rolled out now are signed with keys that won't survive a quantum computer." />
        <Reveal>
          <div className="lp-facts">
            {FACTS.map((f) => (
              <div key={f.figure}>
                <b>{f.figure}</b>
                <p>{f.text}</p>
                <a className="link" href={f.href} target="_blank" rel="noreferrer">
                  {f.source} <ArrowUpRight size={13} />
                </a>
              </div>
            ))}
          </div>
        </Reveal>
      </div>
    </section>
  );
}

/* S8 */

export function Faq() {
  const [open, setOpen] = useState<number | null>(0);
  const QA = [
    {
      q: "Why QoreChain?",
      a: "It verifies ML-DSA-87 signatures in a precompile, runs an EVM lane and a Native CosmWasm lane joined by a bridge, and signs native transactions with both secp256k1 and ML-DSA-87. CargoDeed needs all three: post-quantum checks, payment on one lane, title on the other.",
    },
    {
      q: "How is this different from today's electronic bill of lading platforms?",
      a: "Those platforms keep the title register themselves and sign with classical keys. CargoDeed keeps the register on a public chain, and no title action goes through without a post-quantum signature from the right party.",
    },
    {
      q: "Is a deed a legal title?",
      a: "Not yet. This is a testnet prototype. Laws such as UNCITRAL's Model Law on Electronic Transferable Records and the UK Electronic Trade Documents Act 2023 recognise electronic title documents that meet reliability tests. CargoDeed follows that model but hasn't been assessed against it.",
    },
    {
      q: "What runs on the testnet today?",
      a: `${RUNS.length} full shipments have run end to end, in QOR and in fUSD, with every attack refused. The latest is cross-VM: the House contract pays the exporter on the EVM lane and moves the title in the Native registry through the CrossVM bridge, in one transaction. The registry was stored by governance proposal #55 and opened to the bridge by #59.`,
    },
    {
      q: "Can I check it myself?",
      a: "Yes. The explorer reads deeds straight from the chain in your browser, the verify page hashes envelopes locally, and the repository has the proof logs, 142 tests and a pnpm verify script that uses QoreChain's own CLI.",
    },
  ];
  return (
    <section>
      <div className="wrap" style={{ maxWidth: 820 }}>
        <Head center label="FAQ" title="Common questions" />
        <div className="lp-faq">
          {QA.map((x, i) => (
            <div key={x.q} className={open === i ? "on" : ""}>
              <button onClick={() => setOpen(open === i ? null : i)} aria-expanded={open === i}>
                {x.q}
                <ChevronDown size={18} />
              </button>
              {open === i ? <p>{x.a}</p> : null}
            </div>
          ))}
        </div>
      </div>
    </section>
  );
}

/* S9 */

export function ClosingCta() {
  return (
    <section className="lp-close">
      <div className="wrap">
        <Reveal>
          <h2>Check every claim on chain</h2>
          <p>
            Open source, Apache-2.0. Contracts, tests, threat model and proof logs are all in the repository. If it earns it,{" "}
            <a href={FEST} target="_blank" rel="noreferrer">
              like CargoDeed on Build Before Q-Day
            </a>
            .
          </p>
          <div className="lp-cta">
            <Link to="/explorer" className="btn btn-primary">
              Explore live deeds <ArrowRight size={16} />
            </Link>
            <CopyCommand />
            <a className="btn btn-ghost" href={FILM} target="_blank" rel="noreferrer">
              Watch the film <ArrowUpRight size={16} />
            </a>
          </div>
        </Reveal>
      </div>
    </section>
  );
}
