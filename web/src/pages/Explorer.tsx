import { useQuery } from "@tanstack/react-query";
import { ArrowLeftRight, FileSearch, FileSignature, Inbox, PackageCheck, RotateCcw, Search, Wallet } from "lucide-react";
import { useState, type FormEvent } from "react";
import { useSearchParams } from "react-router-dom";
import { deedCount, findByBill, readDeed, registryLive, type DeedEvent, type DeedView } from "../lib/chain";
import { CONTRACTS, REGISTRY, evmAddress, evmTx, type ContractKey } from "../lib/config";
import { ChainError, CopyText, ExtLink, Party, SealMark, Skeleton, StateMessage, amount, short } from "../components/ui";

const ORDER: ContractKey[] = ["ledger", "house", "ledgerQor"];

const EVENT_META: Record<DeedEvent["kind"], { icon: typeof Wallet; title: string }> = {
  Issued: { icon: FileSignature, title: "Issued by the carrier" },
  Locked: { icon: Wallet, title: "Payment locked by the buyer" },
  Settled: { icon: ArrowLeftRight, title: "Settled: holder paid, title moved" },
  Surrendered: { icon: PackageCheck, title: "Surrendered for the cargo" },
  Refunded: { icon: RotateCcw, title: "Payment refunded to the buyer" },
};

function DeedDetail({ deed }: { deed: DeedView }) {
  const c = CONTRACTS[deed.contract];
  const s = deed.shipment;
  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="card deed">
        <div className="deed-top">
          <span className="deed-title">
            Deed #{deed.id} <span className="muted" style={{ fontWeight: 400, fontSize: 14 }}>on {c.short}</span>
          </span>
          {deed.surrendered ? (
            <span className="tag tag-gray">Surrendered</span>
          ) : deed.offer ? (
            <span className="tag tag-warn">Offer pending</span>
          ) : (
            <span className="tag tag-live">Live title</span>
          )}
        </div>
        <div className="deed-body">
          <div className="field">
            <label>Bill of lading</label>
            <div className="mono">{s?.blNumber}</div>
          </div>
          <div className="field">
            <label>Container</label>
            <div className="mono">{s?.container}</div>
          </div>
          <div className="field" style={{ gridColumn: "1 / -1" }}>
            <label>Goods</label>
            <div>{s?.goods}</div>
          </div>
          <div className="field">
            <label>Quantity</label>
            <div>{s?.quantity}</div>
          </div>
          <div className="field">
            <label>Route</label>
            <div>{s ? `${s.portLoad} to ${s.portDischarge}` : ""}</div>
          </div>
          <div className="field">
            <label>Carrier</label>
            <div>
              <Party address={deed.carrier} />
            </div>
          </div>
          <div className="field">
            <label>Holder</label>
            <div>
              <Party address={deed.holder} />
            </div>
          </div>
          {deed.offer ? (
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label>Open offer</label>
              <div>
                {amount(deed.offer.price, c.currency.decimals, c.currency.symbol)} locked by <Party address={deed.offer.buyer} />, until{" "}
                {new Date(deed.offer.expires * 1000).toUTCString()}
              </div>
            </div>
          ) : null}
          <div className="field" style={{ gridColumn: "1 / -1" }}>
            <label>Sealed documents (SHA-256)</label>
            <div>{s ? <CopyText text={s.docsHash} label={short(s.docsHash, 16, 12)} /> : ""}</div>
          </div>
        </div>
        <div className="deed-foot">
          <SealMark />
          <span>Title kept on the {c.title === "evm" ? "EVM lane" : "Native lane"}</span>
          <span style={{ marginLeft: "auto" }}>
            <ExtLink href={evmAddress(c.address)}>Contract</ExtLink>
          </span>
        </div>
      </div>

      <div className="card card-pad">
        <h3 style={{ marginBottom: 6 }}>History</h3>
        <p className="muted" style={{ margin: "0 0 8px", fontSize: 14 }}>
          Every step below is a transaction on the testnet. Title actions carry an ML-DSA-87 signature checked by pqcVerify.
        </p>
        <div className="timeline">
          {deed.events.map((e) => {
            const meta = EVENT_META[e.kind];
            return (
              <div className="tl" key={`${e.tx}-${e.kind}`}>
                <div className="tl-ico">
                  <meta.icon size={16} />
                </div>
                <div>
                  <div style={{ fontWeight: 550 }}>{meta.title}</div>
                  <div className="muted" style={{ fontSize: 13.5 }}>
                    {e.kind === "Locked" || e.kind === "Settled" || e.kind === "Refunded"
                      ? amount(e.args.price as bigint, c.currency.decimals, c.currency.symbol)
                      : null}
                    {e.kind === "Settled" ? <> to <Party address={e.args.to as string} /></> : null}
                    {e.kind === "Issued" ? <>to <Party address={e.args.holder as string} /></> : null}
                    {e.kind === "Surrendered" ? <>by <Party address={e.args.holder as string} /></> : null}
                    <span> · block {e.block.toString()}</span>
                  </div>
                </div>
                <ExtLink href={evmTx(e.tx)}>tx</ExtLink>
              </div>
            );
          })}
          {deed.events.length === 0 ? <p className="muted">No events found yet.</p> : null}
        </div>
      </div>
    </div>
  );
}

function RecentDeeds({ contract, onPick }: { contract: ContractKey; onPick: (id: number) => void }) {
  const c = CONTRACTS[contract];
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["recent", contract],
    queryFn: async () => {
      const n = await deedCount(contract);
      const ids = Array.from({ length: Math.min(n, 12) }, (_, i) => n - i);
      return (await Promise.all(ids.map((id) => readDeed(contract, id)))).filter((d): d is DeedView => d !== null);
    },
  });
  const registry = useQuery({ queryKey: ["registry-live"], queryFn: registryLive, enabled: contract === "house" });

  if (isLoading)
    return (
      <div className="card">
        <Skeleton lines={5} />
      </div>
    );
  if (isError)
    return (
      <div className="card">
        <ChainError onRetry={() => void refetch()} />
      </div>
    );
  if (!data?.length)
    return (
      <div className="card">
        {contract === "house" && registry.data === false ? (
          <StateMessage icon={<Inbox size={22} color="#6b7280" />} title="No cross-VM deeds yet.">
            They appear here once the Native registry <span className="mono">{short(REGISTRY, 10, 6)}</span> is allowlisted for the bridge by testnet governance.
          </StateMessage>
        ) : (
          <StateMessage icon={<Inbox size={22} color="#6b7280" />} title="No deeds on this contract yet." />
        )}
      </div>
    );

  return (
    <div className="card" style={{ overflowX: "auto" }}>
      <table className="table">
        <thead>
          <tr>
            <th>Deed</th>
            <th>Bill of lading</th>
            <th>Goods</th>
            <th>Holder</th>
            <th>Status</th>
          </tr>
        </thead>
        <tbody>
          {data.map((d) => (
            <tr key={d.id} onClick={() => onPick(d.id)} style={{ cursor: "pointer" }}>
              <td>#{d.id}</td>
              <td className="mono">{d.shipment?.blNumber}</td>
              <td>{d.shipment?.goods}</td>
              <td>
                <Party address={d.holder} />
              </td>
              <td>
                {d.surrendered ? (
                  <span className="tag tag-gray">Surrendered</span>
                ) : d.offer ? (
                  <span className="tag tag-warn">Offer</span>
                ) : (
                  <span className="tag tag-live">Live</span>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      <div className="deed-foot">
        <span>{c.label}</span>
      </div>
    </div>
  );
}

export function Explorer() {
  const [params, setParams] = useSearchParams();
  const contract = (params.get("c") as ContractKey) in CONTRACTS ? (params.get("c") as ContractKey) : "ledger";
  const id = params.get("id") ? Number(params.get("id")) : null;
  const [q, setQ] = useState("");
  const [error, setError] = useState("");

  const deed = useQuery({
    queryKey: ["deed", contract, id],
    queryFn: () => readDeed(contract, id!),
    enabled: id !== null,
  });

  const pick = (c: ContractKey, deedId: number | null) => {
    const next = new URLSearchParams({ c });
    if (deedId !== null) next.set("id", String(deedId));
    setParams(next);
  };

  const search = async (e: FormEvent) => {
    e.preventDefault();
    setError("");
    const v = q.trim();
    if (!v) return;
    if (/^#?\d+$/.test(v)) return pick(contract, Number(v.replace("#", "")));
    try {
      const found = await findByBill(contract, v);
      if (found) pick(contract, found);
      else setError(`No deed with bill of lading ${v.toUpperCase()} on ${CONTRACTS[contract].short}.`);
    } catch {
      setError("The testnet didn't answer the search. Try again in a moment.");
    }
  };

  return (
    <div className="page">
      <div className="wrap">
        <div className="page-head">
          <span className="eyebrow">Deed explorer</span>
          <h1 className="page-title">Every deed, read straight from the chain</h1>
          <p className="lead">Look up a deed by number or bill of lading. Holder, status, sealed documents and each transaction come from the testnet as you load the page.</p>
        </div>

        <div className="toolbar" style={{ marginBottom: 24 }}>
          <div className="seg" role="tablist">
            {ORDER.map((k) => (
              <button key={k} className={k === contract ? "on" : ""} onClick={() => pick(k, null)}>
                {CONTRACTS[k].short}
              </button>
            ))}
          </div>
          <form onSubmit={search} style={{ display: "flex", gap: 10, flex: 1, minWidth: 280 }}>
            <input className="input" style={{ flex: 1 }} value={q} onChange={(e) => setQ(e.target.value)} placeholder="Deed number or bill of lading, e.g. CDGH2611291225420" />
            <button className="btn btn-primary" type="submit">
              <Search size={16} /> Find
            </button>
          </form>
        </div>
        {error ? <p style={{ color: "#b42318", marginTop: -8, fontSize: 14.5 }}>{error}</p> : null}

        {id !== null ? (
          <div style={{ marginBottom: 32 }}>
            {deed.isLoading ? (
              <div className="card">
                <Skeleton lines={7} />
              </div>
            ) : deed.isError ? (
              <div className="card">
                <ChainError onRetry={() => void deed.refetch()} />
              </div>
            ) : deed.data ? (
              <DeedDetail deed={deed.data} />
            ) : (
              <div className="card">
                <StateMessage icon={<FileSearch size={22} color="#6b7280" />} title={`Deed #${id} doesn't exist on ${CONTRACTS[contract].short}.`}>
                  Check the number, or pick another contract above.
                </StateMessage>
              </div>
            )}
          </div>
        ) : null}

        <h3 style={{ margin: "8px 0 14px" }}>Latest deeds</h3>
        <RecentDeeds contract={contract} onPick={(d) => pick(contract, d)} />
      </div>
    </div>
  );
}
