import { useQuery } from "@tanstack/react-query";
import {
  ArrowLeftRight,
  ArrowUpRight,
  CircleAlert,
  CircleCheck,
  FileSearch,
  FileSignature,
  Inbox,
  Loader2,
  PackageCheck,
  RotateCcw,
  Search,
  ShieldCheck,
  Wallet,
} from "lucide-react";
import { useRef, useState, type FormEvent } from "react";
import type { Address } from "viem";
import { Link, useSearchParams } from "react-router-dom";
import {
  deedCount,
  findByBill,
  readDeed,
  type DeedEvent,
  type DeedView,
} from "../lib/chain";
import type { ForgeResult } from "../lib/forge";
import type { SigCheck } from "../lib/pqcCheck";
import type { AccountReport } from "../lib/qorex";
import {
  CONTRACTS,
  REGISTRY,
  evmAddress,
  type ContractKey,
} from "../lib/config";
import {
  ChainError,
  CopyText,
  ExtLink,
  Party,
  SealMark,
  Skeleton,
  StateMessage,
  TxLink,
  amount,
  short,
} from "../components/ui";

const ORDER: ContractKey[] = ["ledger", "house", "ledgerQor"];

const EVENT_META: Record<
  DeedEvent["kind"],
  { icon: typeof Wallet; title: string }
> = {
  Issued: { icon: FileSignature, title: "Issued by the carrier" },
  Locked: { icon: Wallet, title: "Payment locked by the buyer" },
  Settled: { icon: ArrowLeftRight, title: "Settled: holder paid, title moved" },
  Surrendered: { icon: PackageCheck, title: "Surrendered for the cargo" },
  Refunded: { icon: RotateCcw, title: "Payment refunded to the buyer" },
};

type QorexState =
  | { state: "idle" }
  | { state: "working" }
  | { state: "missing" }
  | { state: "outdated" }
  | { state: "declined" }
  | { state: "error"; message: string }
  | { state: "done"; report: AccountReport };

function QorexCheck() {
  const [s, setS] = useState<QorexState>({ state: "idle" });
  const connect = async () => {
    setS({ state: "working" });
    const lib = await import("../lib/qorex");
    const available = lib.qorexAvailability();
    if (available !== "ready") return setS({ state: available });
    try {
      setS({ state: "done", report: await lib.connectAndRead() });
    } catch (err) {
      const { isQorexRejection } = await import("@qorechain/wallet-adapter");
      if (isQorexRejection(err) || /reject|denied|declin/i.test(String(err)))
        setS({ state: "declined" });
      else
        setS({
          state: "error",
          message: err instanceof Error ? err.message : String(err),
        });
    }
  };
  return (
    <div className="card card-pad qx">
      <div className="qx-head">
        <div>
          <h3>Is your account post-quantum ready?</h3>
          <p className="muted">
            Connect the QoreX wallet to read your account's ML-DSA-87 key and
            any deeds you hold or issued. Read only: nothing is signed or sent.
          </p>
        </div>
        <button
          className="btn btn-ghost"
          onClick={() => void connect()}
          disabled={s.state === "working"}
        >
          {s.state === "working" ? (
            <Loader2 className="spin" size={16} />
          ) : (
            <Wallet size={16} />
          )}{" "}
          {s.state === "done" ? "Check again" : "Connect QoreX"}
        </button>
      </div>
      <div aria-live="polite">
        {s.state === "missing" ? (
          <p className="qx-note">
            QoreX isn't installed in this browser. Install the QoreX extension,
            or open this page in the QoreX app.
          </p>
        ) : null}
        {s.state === "outdated" ? (
          <p className="qx-note">
            This QoreX build is too old to connect. Update the QoreX extension
            (0.3.5 or later) or the app (1.1.5 or later).
          </p>
        ) : null}
        {s.state === "declined" ? (
          <p className="qx-note">
            The connection was declined in QoreX. Nothing was shared.
          </p>
        ) : null}
        {s.state === "error" ? (
          <p className="qx-note bad">
            QoreX couldn't connect: {s.message}. Make sure QoreX is on the
            qorechain-diana testnet.
          </p>
        ) : null}
        {s.state === "done" ? (
          <div className="qx-report">
            <div className="qx-row">
              <span className="muted">Account</span>
              <CopyText
                text={s.report.address}
                label={short(s.report.address, 10, 6)}
              />
            </div>
            <div className="qx-row">
              <span className="muted">ML-DSA-87 key</span>
              {s.report.keyRegistered && s.report.keyProven ? (
                <span className="sig-check ok" style={{ marginTop: 0 }}>
                  <CircleCheck size={14} /> Registered on chain, possession
                  proven ({s.report.keyBytes.toLocaleString("en-US")} bytes)
                </span>
              ) : s.report.keyRegistered ? (
                <span className="sig-check warn" style={{ marginTop: 0 }}>
                  <CircleAlert size={14} /> Registered, possession not proven
                  yet
                </span>
              ) : (
                <span className="sig-check warn" style={{ marginTop: 0 }}>
                  <CircleAlert size={14} /> Not on chain yet. QoreX registers it
                  with your account's first transaction.
                </span>
              )}
            </div>
            <div className="qx-row">
              <span className="muted">Deeds</span>
              {s.report.deeds.length ? (
                <span className="qx-deeds">
                  {s.report.deeds.map((d) => (
                    <Link
                      key={`${d.key}-${d.id}`}
                      className="link"
                      to={`/explorer?c=${d.key}&id=${d.id}`}
                    >
                      #{d.id} on {CONTRACTS[d.key].short}, {d.role}
                      {d.surrendered ? ", surrendered" : ""}
                    </Link>
                  ))}
                </span>
              ) : (
                <span>
                  None yet. A carrier issues a deed to an account like this one.
                </span>
              )}
            </div>
          </div>
        ) : null}
      </div>
    </div>
  );
}

const SIGNED: DeedEvent["kind"][] = ["Issued", "Settled", "Surrendered"];

type CheckState =
  | { state: "running" }
  | { state: "done"; result: SigCheck }
  | { state: "error" };

function SigResult({ check }: { check?: CheckState }) {
  if (!check) return null;
  if (check.state === "running")
    return (
      <div className="sig-check">
        <Loader2 className="spin" size={14} /> Checking the ML-DSA-87 signature
      </div>
    );
  if (check.state === "error")
    return (
      <div className="sig-check warn">
        <CircleAlert size={14} /> The testnet didn't answer, so this signature
        wasn't checked
      </div>
    );
  const r = check.result;
  return r.ok ? (
    <div className="sig-check ok">
      <CircleCheck size={14} /> ML-DSA-87 signature verified in your browser:{" "}
      {r.keyBytes.toLocaleString("en-US")}-byte key,{" "}
      {r.sigBytes.toLocaleString("en-US")}-byte signature over {r.messageBytes}{" "}
      bytes
    </div>
  ) : (
    <div className="sig-check bad">
      <CircleAlert size={14} /> This signature did not verify
    </div>
  );
}

type ForgeState =
  | { state: "idle" }
  | { state: "running" }
  | { state: "error" }
  | { state: "done"; result: ForgeResult };

/** An attacker with a fresh ML-DSA-87 key tries to issue a bill in this deed's carrier's name. */
function ForgeTry({
  contract,
  carrier,
}: {
  contract: ContractKey;
  carrier: Address;
}) {
  const [s, setS] = useState<ForgeState>({ state: "idle" });
  const run = async () => {
    setS({ state: "running" });
    try {
      const { forgeIssue } = await import("../lib/forge");
      setS({ state: "done", result: await forgeIssue(contract, carrier) });
    } catch {
      setS({ state: "error" });
    }
  };
  return (
    <div className="card card-pad">
      <h3 style={{ marginBottom: 6 }}>Try to forge a bill</h3>
      <p className="muted" style={{ margin: "0 0 12px", fontSize: 14 }}>
        Your browser makes a new ML-DSA-87 key, signs a fake bill of lading in
        this carrier&apos;s name, and asks the live contract to issue it.
        It&apos;s a read-only call: no wallet, no transaction.
      </p>
      <button
        className="btn btn-ghost"
        onClick={() => void run()}
        disabled={s.state === "running"}
      >
        <FileSignature size={16} /> Forge a bill as the carrier
      </button>
      <div aria-live="polite">
        {s.state === "running" ? (
          <div className="sig-check">
            <Loader2 className="spin" size={14} /> Signing a fake bill and
            sending it to the contract
          </div>
        ) : s.state === "error" ? (
          <div className="sig-check warn">
            <CircleAlert size={14} /> The testnet didn't answer. Try again.
          </div>
        ) : s.state === "done" && s.result.refusedWith ? (
          <div className="sig-check ok">
            <CircleCheck size={14} />
            <span>
              Refused with <span className="mono">{s.result.refusedWith}</span>.
              Bill {s.result.bill} carried a{" "}
              {s.result.sigBytes.toLocaleString("en-US")}-byte ML-DSA-87
              signature
              {s.result.validUnderOwnKey
                ? ", valid under the forger's own key,"
                : ""}{" "}
              but the contract checks it against the carrier&apos;s key on
              chain.
            </span>
          </div>
        ) : s.state === "done" ? (
          <div className="sig-check bad">
            <CircleAlert size={14} /> The contract accepted the forged bill.
            This should never happen.
          </div>
        ) : null}
      </div>
    </div>
  );
}

function DeedDetail({ deed }: { deed: DeedView }) {
  const c = CONTRACTS[deed.contract];
  const [checks, setChecks] = useState<Record<string, CheckState>>({});
  const signed = deed.events.filter((e) => SIGNED.includes(e.kind));
  const running = Object.values(checks).some((x) => x.state === "running");
  const checkAll = async () => {
    const { checkSignature } = await import("../lib/pqcCheck");
    for (const e of signed) {
      setChecks((m) => ({ ...m, [e.tx]: { state: "running" } }));
      try {
        const result = await checkSignature(deed.contract, e.tx);
        setChecks((m) => ({ ...m, [e.tx]: { state: "done", result } }));
      } catch {
        setChecks((m) => ({ ...m, [e.tx]: { state: "error" } }));
      }
    }
  };
  const s = deed.shipment;
  return (
    <div className="grid-2" style={{ alignItems: "start" }}>
      <div className="stack">
        <div className="card deed">
          <div className="deed-top">
            <span className="deed-title">
              Deed #{deed.id}{" "}
              <span className="muted" style={{ fontWeight: 400, fontSize: 14 }}>
                on {c.short}
              </span>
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
                  {amount(
                    deed.offer.price,
                    c.currency.decimals,
                    c.currency.symbol,
                  )}{" "}
                  locked by <Party address={deed.offer.buyer} />, until{" "}
                  {new Date(deed.offer.expires * 1000).toUTCString()}
                </div>
              </div>
            ) : null}
            <div className="field" style={{ gridColumn: "1 / -1" }}>
              <label>Sealed documents (SHA-256)</label>
              <div>
                {s ? (
                  <CopyText
                    text={s.docsHash}
                    label={short(s.docsHash, 16, 12)}
                  />
                ) : (
                  ""
                )}
              </div>
            </div>
          </div>
          <div className="deed-foot">
            <SealMark />
            <span>
              Title kept on the {c.title === "evm" ? "EVM lane" : "Native lane"}
            </span>
            <span style={{ marginLeft: "auto" }}>
              <ExtLink href={evmAddress(c.address)}>Contract</ExtLink>
            </span>
          </div>
        </div>
        <ForgeTry contract={deed.contract} carrier={deed.carrier} />
      </div>

      <div className="card card-pad">
        <h3 style={{ marginBottom: 6 }}>History</h3>
        <p className="muted" style={{ margin: "0 0 8px", fontSize: 14 }}>
          Every step below is a transaction on the testnet. Title actions carry
          an ML-DSA-87 signature checked by pqcVerify.
        </p>
        {signed.length ? (
          <div className="sig-bar">
            <button
              className="btn btn-ghost"
              onClick={() => void checkAll()}
              disabled={running}
            >
              <ShieldCheck size={16} /> Check the signatures in your browser
            </button>
            <span className="muted">
              Uses QoreChain's <span className="mono">@qorechain/pqc</span>: the
              signature from the transaction, the message the contract signed,
              the signer's key from the chain.
            </span>
          </div>
        ) : null}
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
                    {e.kind === "Locked" ||
                    e.kind === "Settled" ||
                    e.kind === "Refunded"
                      ? amount(
                          e.args.price as bigint,
                          c.currency.decimals,
                          c.currency.symbol,
                        )
                      : null}
                    {e.kind === "Settled" ? (
                      <>
                        {" "}
                        to <Party address={e.args.to as string} />
                      </>
                    ) : null}
                    {e.kind === "Issued" ? (
                      <>
                        to <Party address={e.args.holder as string} />
                      </>
                    ) : null}
                    {e.kind === "Surrendered" ? (
                      <>
                        by <Party address={e.args.holder as string} />
                      </>
                    ) : null}
                    <span> · block {e.block.toString()}</span>
                  </div>
                  <div aria-live="polite">
                    <SigResult check={checks[e.tx]} />
                  </div>
                </div>
                <TxLink hash={e.tx}>
                  tx <ArrowUpRight size={14} />
                </TxLink>
              </div>
            );
          })}
          {deed.events.length === 0 ? (
            <p className="muted">No events found yet.</p>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function RecentDeeds({
  contract,
  onPick,
}: {
  contract: ContractKey;
  onPick: (id: number) => void;
}) {
  const c = CONTRACTS[contract];
  const { data, isLoading, isError, refetch } = useQuery({
    queryKey: ["recent", contract],
    queryFn: async () => {
      const n = await deedCount(contract);
      const ids = Array.from({ length: Math.min(n, 12) }, (_, i) => n - i);
      return (
        await Promise.all(ids.map((id) => readDeed(contract, id, false)))
      ).filter((d): d is DeedView => d !== null);
    },
  });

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
        {contract === "house" ? (
          <StateMessage
            icon={<Inbox size={22} color="#6b7280" />}
            title="No cross-VM deeds yet"
          >
            The House contract writes title to the Native registry{" "}
            <span className="mono">{short(REGISTRY, 10, 6)}</span> through the
            CrossVM bridge. Run{" "}
            <span className="mono">CARGODEED_MODE=house pnpm deed e2e</span> to
            issue one.
          </StateMessage>
        ) : (
          <StateMessage
            icon={<Inbox size={22} color="#6b7280" />}
            title="No deeds on this contract yet"
          >
            A deed appears here when a carrier issues one. Run{" "}
            <span className="mono">pnpm deed e2e</span> to issue a test
            shipment.
          </StateMessage>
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
            <tr
              key={d.id}
              onClick={() => onPick(d.id)}
              style={{ cursor: "pointer" }}
            >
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
                  <span className="tag tag-warn">Offer pending</span>
                ) : (
                  <span className="tag tag-live">Live title</span>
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
  const contract =
    (params.get("c") as ContractKey) in CONTRACTS
      ? (params.get("c") as ContractKey)
      : "ledger";
  const id = params.get("id") ? Number(params.get("id")) : null;
  const [q, setQ] = useState("");
  const findBtn = useRef<HTMLButtonElement>(null);
  const [notice, setNotice] = useState<{
    kind: "status" | "alert";
    text: string;
  } | null>(null);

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
    setNotice(null);
    const v = q.trim();
    if (!v)
      return setNotice({
        kind: "status",
        text: "Enter a deed number or a bill of lading.",
      });
    if (/^#?\d+$/.test(v)) return pick(contract, Number(v.replace("#", "")));
    try {
      const found = await findByBill(contract, v);
      if (found) pick(contract, found);
      else
        setNotice({
          kind: "status",
          text: `No deed with bill of lading ${v.toUpperCase()} on ${CONTRACTS[contract].short}. Check the number, or switch contract above.`,
        });
    } catch {
      setNotice({
        kind: "alert",
        text: "The testnet didn't answer the search. Try again in a moment.",
      });
      findBtn.current?.focus();
    }
  };

  return (
    <div className="page">
      <div className="wrap">
        <div className="page-head">
          <span className="eyebrow">Deed explorer</span>
          <h1 className="page-title">
            Every deed, read straight from the chain
          </h1>
          <p className="lead">
            Look up a deed by number or bill of lading. Holder, status, sealed
            documents and each transaction come from the testnet as you load the
            page.
          </p>
        </div>

        <div className="toolbar" style={{ marginBottom: 24 }}>
          <div className="seg" role="tablist" aria-label="Contract">
            {ORDER.map((k) => (
              <button
                key={k}
                role="tab"
                aria-selected={k === contract}
                className={k === contract ? "on" : ""}
                onClick={() => pick(k, null)}
              >
                {CONTRACTS[k].short}
              </button>
            ))}
          </div>
          <form
            onSubmit={search}
            style={{ display: "flex", gap: 10, flex: 1, minWidth: 280 }}
          >
            <label htmlFor="deed-search" className="sr-only">
              Search deeds
            </label>
            <input
              id="deed-search"
              className="input"
              style={{ flex: 1 }}
              value={q}
              onChange={(e) => setQ(e.target.value)}
              placeholder="Deed number or bill of lading, e.g. CDGH2611291225420"
            />
            <button ref={findBtn} className="btn btn-primary" type="submit">
              <Search size={16} /> Find deed
            </button>
          </form>
        </div>
        <p
          role={notice?.kind ?? "status"}
          className={`notice${notice?.kind === "alert" ? " alert" : ""}`}
        >
          {notice?.text}
        </p>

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
                <StateMessage
                  icon={<FileSearch size={22} color="#6b7280" />}
                  title={`No deed #${id} on ${CONTRACTS[contract].short}`}
                >
                  Check the number or switch contract. The latest deeds are
                  listed below.
                </StateMessage>
              </div>
            )}
          </div>
        ) : null}

        <QorexCheck />

        <h3 style={{ margin: "8px 0 14px" }}>Latest deeds</h3>
        <RecentDeeds contract={contract} onPick={(d) => pick(contract, d)} />
      </div>
    </div>
  );
}
