// Traction report for the Terminal 3 grant: calls to the Veil contract,
// unique caller DIDs, and calls per function, from the activity log your
// developer session can read. Writes usage-report.json and usage-report.md.
//
//   npm run usage
import { writeFile } from "node:fs/promises";
import { getContractVersion, getNodeUrl } from "@terminal3/t3n-sdk";
import { developer } from "./t3.mjs";

const { t3n, tenantId } = await developer();
const contract = `z:${tenantId}:veil`;

const entries = [];
let before;
for (let page = 0; page < 200; page++) {
  const r = await t3n.getActivityLog({ limit: 500, ...(before != null ? { before_seq: before } : {}) });
  entries.push(...r.entries);
  if (r.next_seq == null) break;
  before = r.next_seq;
}

const veil = entries.filter((e) => e.contract === contract || e.contract?.endsWith(":veil"));
const callers = new Set(veil.map((e) => e.actor));
const byFn = {};
const byDay = {};
for (const e of veil) {
  byFn[e.function] = (byFn[e.function] ?? 0) + 1;
  const day = new Date(e.timestamp_ms).toISOString().slice(0, 10);
  byDay[day] ??= { calls: 0, callers: new Set() };
  byDay[day].calls++;
  byDay[day].callers.add(e.actor);
}

let stats = null;
try {
  stats = await t3n.executeAndDecode({ contract_id: contract, contract_version: await getContractVersion(getNodeUrl(), contract), function_name: "stats", input: {} });
} catch {}

const report = {
  generated_at: new Date().toISOString(),
  contract,
  total_calls: veil.length,
  unique_caller_dids: callers.size,
  profiles: stats?.profiles ?? null,
  calls_by_function: byFn,
  by_day: Object.fromEntries(Object.entries(byDay).map(([d, v]) => [d, { calls: v.calls, unique_callers: v.callers.size }])),
};
await writeFile("usage-report.json", JSON.stringify(report, null, 2));
const md = [
  `# Veil traction report`,
  ``,
  `Generated ${report.generated_at} for \`${contract}\`.`,
  ``,
  `| Metric | Value |`,
  `|---|---|`,
  `| Contract calls | ${report.total_calls} |`,
  `| Unique caller DIDs | ${report.unique_caller_dids} |`,
  `| Profiles | ${report.profiles ?? "n/a"} |`,
  ``,
  `| Function | Calls |`,
  `|---|---|`,
  ...Object.entries(byFn).sort((a, b) => b[1] - a[1]).map(([f, n]) => `| ${f} | ${n} |`),
  ``,
  `| Day | Calls | Unique callers |`,
  `|---|---|---|`,
  ...Object.entries(report.by_day).sort().map(([d, v]) => `| ${d} | ${v.calls} | ${v.unique_callers} |`),
].join("\n");
await writeFile("usage-report.md", md + "\n");
console.log(md);
if (!veil.length) {
  console.log("\nNo Veil calls are visible to the developer session. If members' calls only appear in");
  console.log("their own logs, use the Terminal 3 dashboard numbers as the traction proof instead.");
}
