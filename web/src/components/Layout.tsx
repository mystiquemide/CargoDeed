import { Menu, X } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, NavLink, Outlet, useLocation } from "react-router-dom";
import { REPO } from "../lib/config";

const LINKS = [
  { to: "/explorer", label: "Explorer" },
  { to: "/verify", label: "Verify documents" },
  { to: "/proof", label: "Proof" },
];
const DOCS = `${REPO}#readme`;

const TITLES: Record<string, string> = {
  "/": "CargoDeed: the bill of lading a quantum computer can't forge",
  "/explorer": "Deed explorer · CargoDeed",
  "/verify": "Verify documents · CargoDeed",
  "/proof": "Proof on testnet · CargoDeed",
};

export function Layout() {
  const [open, setOpen] = useState(false);
  const { pathname } = useLocation();
  useEffect(() => {
    setOpen(false);
    window.scrollTo(0, 0);
    document.title = TITLES[pathname.replace(/\/$/, "") || "/"] ?? "Page not found · CargoDeed";
  }, [pathname]);

  return (
    <>
      <a href="#main" className="skip-link">
        Skip to content
      </a>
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
            <a href={DOCS} target="_blank" rel="noreferrer">
              README
            </a>
          </nav>
          <div className="nav-right">
            <a className="gh-badge" href={REPO} target="_blank" rel="noreferrer">
              <svg width="16" height="16" viewBox="0 0 16 16" fill="currentColor" aria-hidden="true">
                <path d="M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z" />
              </svg>
              GitHub
            </a>
            <Link to="/explorer" className="btn btn-primary nav-cta" style={{ padding: "8px 14px", fontSize: 14 }}>
              Open explorer
            </Link>
            <button className="menu-btn" onClick={() => setOpen((o) => !o)} aria-label={open ? "Close menu" : "Open menu"} aria-expanded={open}>
              {open ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>
      </header>
      <main id="main" tabIndex={-1}>
        <Outlet />
      </main>
    </>
  );
}
