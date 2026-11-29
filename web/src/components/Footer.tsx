import { Link } from "react-router-dom";
import { NETWORK, REPO } from "../lib/config";

/** Shown on the landing page only. */
export function Footer() {
  return (
  <footer>
    <div className="wrap foot">
      <div style={{ display: "grid", gap: 10, maxWidth: 360 }}>
        <Link to="/" className="brand">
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
  );
}
