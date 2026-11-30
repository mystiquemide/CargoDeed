export interface ProofStep {
  step: string;
  at: string;
  tx?: string;
  gasUsed?: number;
  from?: string;
  bl?: string;
  results?: Record<string, string>;
  [key: string]: unknown;
}

export interface ProofRun {
  file: string;
  mode: string;
  contract: string;
  chain: string;
  steps: ProofStep[];
  startedAt: string;
  currency: "fUSD" | "QOR";
}

const files = import.meta.glob<{ default: Omit<ProofRun, "file" | "startedAt" | "currency"> }>("../../../demo/proof/*.json", { eager: true });

export const RUNS: ProofRun[] = Object.entries(files)
  .map(([path, mod]) => {
    const run = mod.default;
    const fusd = run.steps.some((s) => s.step === "approve" || s.step === "convert");
    return { ...run, file: path.split("/").pop()!, startedAt: run.steps[0]?.at ?? "", currency: fusd ? ("fUSD" as const) : ("QOR" as const) };
  })
  .sort((a, b) => (a.startedAt < b.startedAt ? 1 : -1));

/** Bridge refusals carry the Native contract's whole error; show who refused instead. */
export const shortReason = (reason: string) => (reason.startsWith("BridgeCallFailed") ? "Native registry refused" : reason);

export const ATTACK_LABELS: Record<string, string> = {
  classicalEndorse: "Endorse with the holder's classical secp256k1 key only",
  forgedEndorse: "Endorse with an attacker's own ML-DSA-87 key",
  buyerEndorse: "The buyer endorses the deed to themself",
  surrenderDuringOffer: "Surrender while the buyer's payment is locked",
  refundEarly: "Pull the payment back before the offer expires",
  clonedBill: "Re-issue a bill of lading that already exists",
  containerLive: "Issue a second live deed for the same container",
  jsonInjection: "Inject JSON through the goods description",
  exporterIssues: "Issue a deed in the carrier's name",
  nativeRefusal: "A write the Native registry refuses",
};
