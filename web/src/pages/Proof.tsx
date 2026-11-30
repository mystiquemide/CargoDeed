import { CircleCheck, ExternalLink, ShieldCheck } from "lucide-react";
import { useState } from "react";
import { CONTRACTS, REPO, evmAddress } from "../lib/config";
import { ATTACK_LABELS, RUNS, shortReason, type ProofStep } from "../lib/proofs";
import { SealMark, TxLink, short } from "../components/ui";

const STEP_LABEL: Record<string, string> = {
  seal: "Documents sealed to the buyer and exporter (ML-KEM-1024)",
  issue: "Carrier's ML-DSA-87 signature verified, deed issued",
  convert: "fUSD converted from bank coins to ERC-20 (MsgConvertCoin)",
  approve: "Buyer approves the payment",
  lock: "Buyer locks the price",
  attacks: "Attacks simulated against the live contract",
  settle: "Exporter's ML-DSA-87 endorsement verified: paid and title moved in one transaction",
  payout: "Exporter receives the price",
  open: "Buyer opens the documents, hash matches the deed",
  tamper: "One flipped bit: envelope refused",
  "non-recipient": "Carrier is not a recipient: refused",
  atomicity: "Native refusal undoes the whole transaction",
  surrender: "Buyer's ML-DSA-87 signature verified, deed surrendered",
  "surrendered-resale": "Selling a surrendered deed: refused",
};

const contractName = (address: string) => Object.values(CONTRACTS).find((c) => c.address.toLowerCase() === address.toLowerCase())?.short ?? short(address, 6, 4);

function detail(s: ProofStep): string {
  if (s.step === "seal") return `${s.envelopeBytes as number} bytes`;
  if (s.step === "convert") return `${Number(s.amount) / 1e6} fUSD`;
  if (s.step === "payout") return `+${Number(s.amount) / (s.currency === "fUSD" ? 1e6 : 1e18)} ${s.currency as string}`;
  if (s.step === "open") return s.hashMatchesDeed ? "match" : "mismatch";
  if (s.step === "tamper" || s.step === "non-recipient") return String(s.refused);
  if (s.step === "surrendered-resale") return String(s.result);
  if (s.gasUsed) return `${s.gasUsed.toLocaleString("en-US")} gas`;
  return "";
}

export function Proof() {
  const [i, setI] = useState(0);
  const run = RUNS[i];
  const attacks = run?.steps.find((s) => s.step === "attacks")?.results ?? {};
  const refused = Object.values(attacks).filter((r) => r !== "ok").length;

  return (
    <div className="page">
      <div className="wrap">
        <div className="page-head">
          <span className="eyebrow">Proof on testnet</span>
          <h1 className="page-title">Full shipments, run end to end on chain</h1>
          <p className="lead">
            Each run issues a deed, seals the documents, locks the payment, tries every attack, settles, checks the documents and surrenders the deed. The log of each run is
            committed to the{" "}
            <a className="link" href={`${REPO}/tree/main/demo/proof`} target="_blank" rel="noreferrer">
              repository
            </a>
            .
          </p>
        </div>

        <div className="seg" role="tablist" aria-label="Run" style={{ marginBottom: 24, flexWrap: "wrap" }}>
          {RUNS.map((r, k) => (
            <button key={r.file} role="tab" aria-selected={k === i} className={k === i ? "on" : ""} onClick={() => setI(k)}>
              Run {RUNS.length - k}, {r.currency}{r.mode === "house" ? ", cross-VM" : ""}
            </button>
          ))}
        </div>

        {run ? (
          <div className="grid-2" style={{ alignItems: "start" }}>
            <div className="card">
              <div className="deed-top">
                <span style={{ display: "flex", alignItems: "center", gap: 12 }}>
                  <b style={{ fontWeight: 600 }}>Steps</b>
                  <SealMark />
                </span>
                <a className="link" href={evmAddress(run.contract)} target="_blank" rel="noreferrer">
                  {contractName(run.contract)} <ExternalLink size={13} />
                </a>
              </div>
              <div style={{ padding: "4px 22px" }}>
                {run.steps
                  .filter((s) => s.step !== "attacks")
                  .map((s, k) => (
                    <div className="tl" key={`${s.step}-${k}`}>
                      <div className="tl-ico">
                        <CircleCheck size={16} />
                      </div>
                      <div>
                        <div style={{ fontWeight: 550, fontSize: 15 }}>{STEP_LABEL[s.step] ?? s.step}</div>
                        <div className="muted mono" style={{ fontSize: 12.5 }}>
                          {detail(s)}
                        </div>
                      </div>
                      {s.step === "payout" ? (
                        <span className="muted" style={{ fontSize: 13 }}>
                          in settle
                        </span>
                      ) : s.tx ? (
                        <TxLink hash={s.tx}>
                          tx <ExternalLink size={13} />
                        </TxLink>
                      ) : (
                        <span className="muted" style={{ fontSize: 13 }}>
                          local
                        </span>
                      )}
                    </div>
                  ))}
              </div>
            </div>

            <div style={{ display: "grid", gap: 20 }}>
              <div className="card card-pad" style={{ display: "flex", gap: 16, alignItems: "center" }}>
                <div className="icon-box" style={{ width: 48, height: 48 }}>
                  <ShieldCheck size={22} />
                </div>
                <div>
                  <b className="proof-count">
                    {refused} of {Object.keys(attacks).length}
                  </b>
                  <div className="muted" style={{ fontSize: 14 }}>
                    attacks refused by the live contract, each with its reason
                  </div>
                </div>
              </div>
              <div className="refusals">
                {Object.entries(attacks).map(([k, reason]) => (
                  <div className="refusal" key={k}>
                    <ShieldCheck size={18} />
                    <span>{ATTACK_LABELS[k] ?? k}</span>
                    <span className="mono muted">{shortReason(reason)}</span>
                  </div>
                ))}
              </div>
              <p className="muted" style={{ fontSize: 13.5, margin: 0 }}>
                Attacks are eth_calls against the live contract: the same code path as a transaction, without paying gas to be refused. QoreChain's explorer opens on Mainnet by default: switch it to Testnet at the top to see the transactions.
              </p>
            </div>
          </div>
        ) : (
          <div className="card state">
            <b>No runs recorded yet</b>
            <span>
              Run <span className="mono">pnpm deed e2e</span> to record one.
            </span>
          </div>
        )}
      </div>
    </div>
  );
}
