import { ArrowRight } from "lucide-react";
import { Link } from "react-router-dom";

export function NotFound() {
  return (
    <div className="page">
      <div className="wrap" style={{ display: "grid", gap: 16, justifyItems: "start", minHeight: "50vh", alignContent: "center" }}>
        <span className="eyebrow">Not found</span>
        <h1 style={{ fontSize: 40 }}>There's no page here.</h1>
        <p className="lead">The address may be mistyped, or the page has moved.</p>
        <Link to="/" className="btn btn-primary">
          Back to CargoDeed <ArrowRight size={17} />
        </Link>
      </div>
    </div>
  );
}
