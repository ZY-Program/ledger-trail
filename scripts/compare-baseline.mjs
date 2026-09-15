import assert from "node:assert/strict";
import { isDeepStrictEqual } from "node:util";
import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import JSZip from "jszip";
import { startServer } from "./lib/server.mjs";
import { extractRelease } from "./lib/extract.mjs";
import { captureReads } from "./lib/parity-paths.mjs";

if (process.argv.length !== 6) throw new Error("Usage: node scripts/compare-baseline.mjs <baseline.json> <candidate-copy.db> <original-build> <original-copy.db>");
const [file, database, original, oldDatabase] = process.argv.slice(2).map(x => path.resolve(x));
if ([file, database, oldDatabase].some(value => path.dirname(value) !== process.env.BILLING_COMPAT_SANDBOX)) throw new Error("Use scripts/compatibility.mjs to create disposable snapshots");
assert.notEqual(database, oldDatabase, "Never compare against one shared writable database");
const baseline = JSON.parse(readFileSync(file, "utf8"));
const release = await extractRelease();
let candidate;
let legacy;

function compare(expected, actual, phase) {
  assert.deepEqual(Object.keys(actual), Object.keys(expected), `${phase}: path coverage`);
  for (const key of Object.keys(expected)) {
    if (!isDeepStrictEqual(expected[key], actual[key])) throw new Error(`${phase}: observable mismatch at ${key}; inspect private snapshots, do not publish transaction data`);
  }
}

function semantic(data) {
  const result = structuredClone(data);
  // Before recomputation comparison is exact. Afterwards only execution timestamps may differ.
  const archive = result["/api/export?format=json"];
  for (const [table, rows] of Object.entries(archive.tables)) for (const row of rows) {
    if (table === "ordered_reconciliation_groups") { delete row.updated_at; delete row.decided_at; }
    if (["audit_logs", "ordered_reconciliation_members", "ordered_reconciliation_allocations"].includes(table)) delete row.created_at;
  }
  return result;
}

try {
  candidate = await startServer({ cwd: release.cwd, database, directory: path.dirname(database), log: file + ".candidate.log", standalone: true });
  const actual = await captureReads(candidate.baseURL);
  compare(baseline, actual, "before recomputation");
  const zipped = await fetch(candidate.baseURL + "/api/export?format=csv");
  assert.equal(zipped.status, 200);
  const oldCsv = await JSZip.loadAsync(readFileSync(file + ".zip"), { checkCRC32: true });
  const newCsv = await JSZip.loadAsync(await zipped.arrayBuffer(), { checkCRC32: true });
  assert.deepEqual(Object.keys(newCsv.files), Object.keys(oldCsv.files), "CSV file list");
  for (const key of Object.keys(oldCsv.files)) {
    if (!(await oldCsv.files[key].async("nodebuffer")).equals(await newCsv.files[key].async("nodebuffer"))) throw new Error(`CSV bytes mismatch in ${key}`);
  }
  legacy = await startServer({ cwd: original, database: oldDatabase, directory: path.dirname(oldDatabase), log: file + ".legacy-rerun.log" });
  const rerun = async (baseURL) => {
    const response = await fetch(baseURL + "/api/reconciliation/run", { method: "POST" });
    assert.equal(response.status, 200, "reconciliation status");
    return response.json();
  };
  const expectedRun = await rerun(legacy.baseURL);
  const actualRun = await rerun(candidate.baseURL);
  assert.deepEqual(actualRun, expectedRun, "recomputation result");
  const expectedAfter = await captureReads(legacy.baseURL);
  const actualAfter = await captureReads(candidate.baseURL);
  compare(semantic(expectedAfter), semantic(actualAfter), "after recomputation");
  await rerun(legacy.baseURL);
  await rerun(candidate.baseURL);
  const repeated = await captureReads(candidate.baseURL);
  compare(semantic(await captureReads(legacy.baseURL)), semantic(repeated), "second recomputation");
  const viewOnly = ({ ["/api/export?format=json"]: archive, ...rest }) => rest;
  compare(viewOnly(actualAfter), viewOnly(repeated), "repeat observable read models");
  const result = { compatibility: "pass", observations: Object.keys(actual).length, csvFiles: Object.keys(newCsv.files).length,
    sourceRows: actual["/api/export?format=json"].tables.source_transactions.length, logicalRows: actual.allTransactions.length,
    statisticsRows: actual["/api/statistics"].ledger.transactionCount, before: "exact", after: "business values exact; recomputation timestamps excluded", repeat: "read models stable; export matches legacy recomputation", releaseDigest: release.digest };
  writeFileSync(file + ".compatibility-result.json", JSON.stringify(result, null, 2) + "\n");
  console.log(JSON.stringify(result));
} finally {
  try { await candidate?.stop(); } finally { try { await legacy?.stop(); } finally { release.clean(); } }
}
