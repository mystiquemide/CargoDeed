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
    </>
  );
}
