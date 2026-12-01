import { Link } from "react-router-dom";
import { FEST, FILM, NETWORK, REPO } from "../lib/config";

const ext = { target: "_blank", rel: "noreferrer" };

/** Shown on the landing page only. */
export function Footer() {
  return (
    <footer>
      <div className="wrap foot">
        <div className="foot-brand">
          <Link to="/" className="brand">
            <img src="/logo.svg" alt="" />
            CargoDeed
          </Link>
          <p>Post-quantum bills of lading on QoreChain. Every title action is signed with ML-DSA-87 and checked on chain.</p>
        </div>
        <nav className="foot-links" aria-label="Footer">
          <div>
            <b>Product</b>
            <Link to="/explorer">Deed explorer</Link>
            <Link to="/verify">Verify documents</Link>
            <Link to="/proof">Proof on testnet</Link>
            <a href={FILM} {...ext}>
              Demo film
            </a>
          </div>
          <div>
            <b>Build</b>
            <a href={REPO} {...ext}>
              Source code
            </a>
            <a href={`${REPO}/blob/main/docs/THREAT_MODEL.md`} {...ext}>
              Threat model
            </a>
            <a href={`${REPO}/blob/main/AI_USAGE.md`} {...ext}>
              How it was built
            </a>
            <a href={FEST} {...ext}>
              Build Before Q-Day entry
            </a>
          </div>
          <div>
            <b>QoreChain</b>
            <a href="https://www.qorechain.io" {...ext}>
              qorechain.io
            </a>
            <a href="https://docs.qorechain.io" {...ext}>
              Documentation
            </a>
            <a href={`${NETWORK.explorer}/?network=testnet`} {...ext}>
              Block explorer
            </a>
          </div>
        </nav>
      </div>
      <div className="wrap foot-bottom">
        <span>Apache-2.0</span>
        <span>Runs on the {NETWORK.chainId} testnet. Test tokens have no value.</span>
      </div>
    </footer>
  );
}
