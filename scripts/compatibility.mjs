import { existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import path from "node:path";
import { backup, DatabaseSync } from "node:sqlite";
import { spawnSync } from "node:child_process";

const [oldBuild, originalLedger] = process.argv.slice(2).map(value => path.resolve(value));
if (!oldBuild || !originalLedger || !existsSync(path.join(oldBuild, ".next", "BUILD_ID")) || !existsSync(originalLedger)) {
  throw new Error("Usage: npm run test:compat -- <isolated original production build> <existing ledger.db>");
}
const root = fileURLToPath(new URL("../", import.meta.url));
const temp = mkdtempSync(path.join(tmpdir(), "billing-private-compat-"));
const oldCopy = path.join(temp, "legacy.db");
const newCopy = path.join(temp, "candidate.db");
const baseline = path.join(temp, "responses.json");
const snapshot = async (from, to) => {
  const db = new DatabaseSync(from, { readOnly: true });
  try { await backup(db, to); } finally { db.close(); }
};
const run = (script, args) => {
  const result = spawnSync(process.execPath, [path.join(root, "scripts", script), ...args], {
    cwd: root, stdio: "inherit", env: { ...process.env, BILLING_COMPAT_SANDBOX: temp },
  });
  if (result.error || result.status !== 0) throw result.error ?? new Error(`Compatibility step failed: ${script}`);
};

try {
  await snapshot(originalLedger, oldCopy);
  await snapshot(oldCopy, newCopy);
  run("capture-baseline.mjs", [oldBuild, oldCopy, baseline]);
  run("compare-baseline.mjs", [baseline, newCopy, oldBuild, oldCopy]);
} finally {
  // The original source and ledger are never children of this newly allocated directory.
  rmSync(temp, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
}
