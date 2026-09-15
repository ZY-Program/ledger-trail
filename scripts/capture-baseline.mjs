import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { startServer } from "./lib/server.mjs";
import { captureReads } from "./lib/parity-paths.mjs";

const [original, database, destination] = process.argv.slice(2).map(x => path.resolve(x));
if (!original || !database || !destination) throw new Error("Usage: node scripts/capture-baseline.mjs <original build directory> <snapshot database> <private output>");
if ([database, destination].some(value => path.dirname(value) !== process.env.BILLING_COMPAT_SANDBOX)) throw new Error("Use scripts/compatibility.mjs to create disposable snapshots");
mkdirSync(path.dirname(destination), { recursive: true });
const server = await startServer({ cwd: original, database, directory: path.dirname(database), log: destination + ".server.log" });
try {
  const data = await captureReads(server.baseURL);
  const csv = await fetch(server.baseURL + "/api/export?format=csv");
  if (!csv.ok) throw new Error("CSV baseline export failed");
  writeFileSync(destination + ".zip", Buffer.from(await csv.arrayBuffer()));
  writeFileSync(destination, JSON.stringify(data));
  const stats = data["/api/statistics"];
  console.log(JSON.stringify({ baseline: "saved privately", observations: Object.keys(data).length, transactionCount: stats.ledger.transactionCount, logicalTransactions: data.allTransactions.length }));
} finally { await server.stop(); }
