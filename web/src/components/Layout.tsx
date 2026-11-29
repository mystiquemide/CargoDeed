import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { NETWORK, REPO } from "../lib/config";

const LINKS = [
  { to: "/explorer", label: "Explorer" },
  { to: "/verify", label: "Verify documents" },
  { to: "/proof", label: "Proof" },
];

export function Layout() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
  }, [pathname]);

  return (
    <>
      <header className="nav">
        <div className="wrap nav-in">
          <Link to="/" className="brand" aria-label="CargoDeed home">
            <img src="/logo.svg" alt="" />
            CargoDeed
          </Link>
          <nav className={`nav-links${open ? " open" : ""}`}>
            {LINKS.map((l) => (
              <NavLink key={l.to} to={l.to}>
                {l.label}
              </NavLink>
            ))}
            <a href={REPO} target="_blank" rel="noreferrer">
              GitHub
            </a>
          </nav>
          <div className="nav-right">
            <span className="net-pill">
              <span className="dot" />
              {NETWORK.chainId}
            </span>
            <button className="menu-btn" onClick={() => setOpen((o) => !o)} aria-label="Menu">
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>
      <main>
        <Outlet />
      </main>
      <footer>
        <div className="wrap foot">
          <div style={{ display: "grid", gap: 10, maxWidth: 360 }}>
            <Link to="/" className="brand" style={{ color: "#14130f" }}>
              <img src="/logo.svg" alt="" />
              CargoDeed
            </Link>
            <span>Post-quantum bills of lading on QoreChain. Every title action is signed with ML-DSA-87 and checked on chain.</span>
          </div>
          <div className="foot-links">
            <div>
              <b>Product</b>
              <Link to="/explorer">Deed explorer</Link>
              <Link to="/verify">Verify documents</Link>
              <Link to="/proof">Proof on testnet</Link>
            </div>
            <div>
              <b>Build</b>
              <a href={REPO} target="_blank" rel="noreferrer">
                Source code
              </a>
              <a href={`${REPO}/blob/main/docs/THREAT_MODEL.md`} target="_blank" rel="noreferrer">
                Threat model
              </a>
              <a href={`${REPO}/blob/main/AI_USAGE.md`} target="_blank" rel="noreferrer">
                How it was built
              </a>
            </div>
            <div>
              <b>QoreChain</b>
              <a href="https://www.qorechain.io" target="_blank" rel="noreferrer">
                qorechain.io
              </a>
              <a href="https://docs.qorechain.io" target="_blank" rel="noreferrer">
                Documentation
              </a>
              <a href={`${NETWORK.explorer}/?network=testnet`} target="_blank" rel="noreferrer">
                Explorer
              </a>
            </div>
          </div>
        </div>
        <div className="wrap" style={{ marginTop: 32 }}>
          Apache-2.0. Runs on the {NETWORK.chainId} testnet; test tokens have no value.
        </div>
      </footer>
    </>
  );
}
