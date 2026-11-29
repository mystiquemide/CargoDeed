import { CircleAlert, CircleCheck, FileUp, Loader2, ShieldCheck } from "lucide-react";
import { useRef, useState, type DragEvent } from "react";
import { Link } from "react-router-dom";
import { envelopeBytes, findByDocsHash, sha256Hex } from "../lib/chain";
import { CONTRACTS, REPO, type ContractKey } from "../lib/config";
import { ChainError, short } from "../components/ui";

type State =
  | { kind: "idle" }
  | { kind: "working"; name: string }
  | { kind: "match"; name: string; hash: string; size: number; hits: { key: ContractKey; id: number; bill: string }[] }
  | { kind: "nomatch"; name: string; hash: string; size: number }
  | { kind: "invalid"; name: string }
  | { kind: "offline"; name: string; file: File };

export function Verify() {
  const [state, setState] = useState<State>({ kind: "idle" });
  const [over, setOver] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  const check = async (file: File) => {
    setState({ kind: "working", name: file.name });
    let bytes: Uint8Array<ArrayBuffer>;
    let hash: string;
    try {
      bytes = envelopeBytes(await file.text());
      if (bytes.length < 64) throw new Error("too short");
      hash = await sha256Hex(bytes);
    } catch {
      setState({ kind: "invalid", name: file.name });
      return;
    }
    try {
      const hits = await findByDocsHash(hash);
      setState(hits.length ? { kind: "match", name: file.name, hash, size: bytes.length, hits } : { kind: "nomatch", name: file.name, hash, size: bytes.length });
    } catch {
      setState({ kind: "offline", name: file.name, file });
    }
  };

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setOver(false);
    const f = e.dataTransfer.files[0];
    if (f) void check(f);
  };

  return (
    <div className="page">
      <div className="wrap" style={{ maxWidth: 880 }}>
        <div className="page-head">
          <span className="eyebrow">Verify documents</span>
          <h1 className="page-title">Are these the documents behind the deed?</h1>
          <p className="lead">
            Drop a sealed CargoDeed envelope. Your browser computes its SHA-256 and looks for a deed that carries it. The file never leaves your machine, and the envelope stays
            encrypted: only its recipients can open it.
          </p>
        </div>

        <div
          className={`drop${over ? " over" : ""}`}
          onClick={() => input.current?.click()}
          onDragOver={(e) => {
            e.preventDefault();
            setOver(true);
          }}
          onDragLeave={() => setOver(false)}
          onDrop={onDrop}
          role="button"
          tabIndex={0}
        >
          <div className="icon-box" style={{ width: 48, height: 48 }}>
            <FileUp size={22} />
          </div>
          <b style={{ fontWeight: 600 }}>Drop a .qoreseal file, or click to choose one</b>
          <span className="muted" style={{ fontSize: 14 }}>
            Sealed envelopes from real shipments are in the{" "}
            <a className="link" href={`${REPO}/tree/main/demo/documents`} target="_blank" rel="noreferrer" onClick={(e) => e.stopPropagation()}>
              repository
            </a>
            .
          </span>
          <input ref={input} type="file" accept=".qoreseal,text/plain" hidden onChange={(e) => e.target.files?.[0] && void check(e.target.files[0])} />
        </div>

        <div style={{ marginTop: 20 }}>
          {state.kind === "working" ? (
            <div className="card result" role="status">
              <Loader2 className="spin" size={20} />
              <span>Hashing {state.name} and searching the deeds on chain.</span>
            </div>
          ) : null}
          {state.kind === "match" ? (
            <div className="card result" role="status" style={{ borderColor: "#bbf7d0" }}>
              <CircleCheck size={22} color="#15803d" style={{ flexShrink: 0 }} />
              <div style={{ display: "grid", gap: 6 }}>
                <b style={{ fontWeight: 600 }}>These are the documents behind the deed</b>
                <span className="muted" style={{ fontSize: 14 }}>
                  {state.name}, {state.size.toLocaleString("en-US")} bytes, SHA-256 <span className="mono">{short(state.hash, 12, 10)}</span>
                </span>
                {state.hits.map((h) => (
                  <Link key={`${h.key}-${h.id}`} className="link" to={`/explorer?c=${h.key}&id=${h.id}`}>
                    Deed #{h.id}, bill {h.bill}, on {CONTRACTS[h.key].short}
                  </Link>
                ))}
              </div>
            </div>
          ) : null}
          {state.kind === "nomatch" ? (
            <div className="card result" role="status" style={{ borderColor: "#fecdca" }}>
              <CircleAlert size={22} color="#b42318" style={{ flexShrink: 0 }} />
              <div style={{ display: "grid", gap: 6 }}>
                <b style={{ fontWeight: 600 }}>No deed carries these documents</b>
                <span className="muted" style={{ fontSize: 14 }}>
                  SHA-256 <span className="mono">{short(state.hash, 12, 10)}</span>. If even one bit changed after the deed was issued, the hash no longer matches and the
                  envelope no longer decrypts. Ask the sender for the original envelope, or check you picked the right deed's file.
                </span>
              </div>
            </div>
          ) : null}
          {state.kind === "offline" ? (
            <div className="card">
              <ChainError onRetry={() => void check(state.file)} />
            </div>
          ) : null}
          {state.kind === "invalid" ? (
            <div className="card result" role="alert">
              <CircleAlert size={22} color="#a16207" style={{ flexShrink: 0 }} />
              <div style={{ display: "grid", gap: 6 }}>
                <b style={{ fontWeight: 600 }}>{state.name} isn't a CargoDeed envelope</b>
                <span className="muted" style={{ fontSize: 14 }}>
                  Envelopes are .qoreseal text files that start with <span className="mono">qoreseal:</span>. Choose another file, or use a sample from the{" "}
                  <a className="link" href={`${REPO}/tree/main/demo/documents`} target="_blank" rel="noreferrer">
                    repository
                  </a>
                  .
                </span>
              </div>
            </div>
          ) : null}
        </div>

        <div className="grid-3" style={{ marginTop: 40 }}>
          {[
            { t: "Sealed to the buyer", d: "Hybrid ML-KEM-1024 and X25519, so a copy recorded today stays unreadable after Q-Day." },
            { t: "Bound to the deed", d: "The deed stores the envelope's SHA-256, signed into the carrier's ML-DSA-87 issue signature." },
            { t: "Checked in your browser", d: "Hashing uses the Web Crypto API. Nothing is uploaded; only deed records are read from the chain." },
          ].map((x) => (
            <div className="card card-pad" key={x.t} style={{ display: "grid", gap: 8 }}>
              <ShieldCheck size={18} color="#14b8a6" />
              <b style={{ fontWeight: 600 }}>{x.t}</b>
              <span className="muted" style={{ fontSize: 14.5 }}>
                {x.d}
              </span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
