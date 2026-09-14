import { createHash } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import JSZip from "jszip";

const digest = bytes => createHash("sha256").update(bytes).digest("hex");

export async function extractRelease(zipPath = fileURLToPath(new URL("../../dist/Billing.zip", import.meta.url))) {
  const bytes = readFileSync(zipPath);
  const expected = readFileSync(`${zipPath}.sha256`, "utf8").split(/\s+/)[0];
  assert.equal(digest(bytes), expected, "distribution digest");
  const zip = await JSZip.loadAsync(bytes, { checkCRC32: true });
  const sandbox = mkdtempSync(path.join(tmpdir(), "billing-release-"));
  const cwd = path.join(sandbox, "Billing");
  const clean = () => rmSync(sandbox, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  try {
    const manifest = JSON.parse(await zip.file("Billing/release-manifest.json").async("string"));
    const included = new Set(Object.keys(manifest));
    for (const item of Object.values(zip.files)) {
      if (item.dir) continue;
      const name = item.name.slice("Billing/".length);
      const target = path.resolve(cwd, name);
      assert.ok(item.name.startsWith("Billing/") && target.startsWith(cwd + path.sep) && !path.isAbsolute(name), "unexpected ZIP member");
      const data = await item.async("nodebuffer");
      if (name !== "release-manifest.json") {
        assert.ok(included.delete(name), "unexpected extra member");
        assert.equal(digest(data), manifest[name], `member digest: ${name}`);
      }
      mkdirSync(path.dirname(target), { recursive: true });
      writeFileSync(target, data);
    }
    assert.equal(included.size, 0, "missing release files");
    for (const name of ["server.js", "start.mjs", "start.cmd", "drizzle", ".next/static", "node_modules"]) assert.ok(existsSync(path.join(cwd, name)), `missing ${name}`);
    for (const name of ["data", ".local", ".git", ".worktrees"]) assert.ok(!existsSync(path.join(cwd, name)), `unexpected ${name}`);
    return { cwd, sandbox, clean, members: Object.keys(manifest).length, digest: expected };
  } catch (error) { clean(); throw error; }
}

export function inspectLog(log) {
  if (!existsSync(log)) return;
  // The service may log database details; never echo its contents with a real financial snapshot.
  if (process.env.BILLING_SHOW_SYNTHETIC_LOG === "1") console.error(readFileSync(log, "utf8").slice(-3000));
}
