import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

export function NotFound() {
  return (
    <div className="page">
      <div className="wrap" style={{ display: "grid", gap: 16, justifyItems: "start", minHeight: "50vh", alignContent: "center" }}>
        <span className="eyebrow">Not found</span>
        <h1 className="page-title">There's no page here</h1>
        <p className="lead">The address may be mistyped, or the page has moved.</p>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Link to="/" className="btn btn-primary">
            Back to CargoDeed <ArrowRight size={17} />
          </Link>
          <Link to="/explorer" className="btn btn-ghost">
            Open the explorer
          </Link>
        </div>
      </div>
    </div>
  );
}
