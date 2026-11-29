/**
 * status.ts - the account, its balance, its PQC key and our latest proposals.
 *
 *   pnpm status
 */
import { fetchPqcStatus } from "@qorechain/sdk";
import { account, net, restGet } from "./chain.js";

async function main(): Promise<void> {
  const n = net();
  const acc = await account();
  console.log(`network:  ${n.name} (${n.chainId})`);
  console.log(`account:  ${acc.cosmos}  /  ${acc.evm}`);
  const bal = await restGet<{ balances: { denom: string; amount: string }[] }>(
    `/cosmos/bank/v1beta1/balances/${acc.cosmos}`,
  ).catch(() => ({ balances: [] }));
  console.log(`balance:  ${bal.balances.map((b) => `${b.amount} ${b.denom}`).join(", ") || "0"}`);
  const pqc = await fetchPqcStatus({ rest: n.rest, address: acc.cosmos }).catch(() => ({ registered: false }));
  console.log(`PQC key:  ${pqc.registered ? "registered" : "not registered (cd ../evm && pnpm window register)"}`);
  const props = await restGet<{ proposals: { id: string; status: string; title: string; proposer: string; voting_end_time: string }[] }>(
    "/cosmos/gov/v1/proposals?pagination.reverse=true&pagination.limit=20",
  );
  for (const p of props.proposals.filter((p) => p.proposer === acc.cosmos)) {
    console.log(`proposal: #${p.id} ${p.status.replace("PROPOSAL_STATUS_", "")}, ends ${p.voting_end_time}: ${p.title}`);
  }
}

main().catch((err: unknown) => {
  console.error(err instanceof Error ? err.message : err);
  process.exitCode = 1;
});
