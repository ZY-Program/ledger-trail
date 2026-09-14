import { createWriteStream, existsSync, readdirSync, rmSync, mkdirSync, cpSync, readFileSync, writeFileSync, lstatSync } from "node:fs";
import { createHash } from "node:crypto";
import { pipeline } from "node:stream/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";
import JSZip from "jszip";

const root = fileURLToPath(new URL("../", import.meta.url));
const out = path.join(root, "dist");
const stage = path.join(out, "Billing");
const standalone = path.join(root, ".next", "standalone");
const zipPath = path.join(out, "Billing.zip");
if (!existsSync(path.join(standalone, "server.js"))) throw new Error("Run the production build before packaging");
if (existsSync(out) && lstatSync(out).isSymbolicLink()) throw new Error("Refusing to package through a symlink");
if (existsSync(stage)) {
  if (lstatSync(stage).isSymbolicLink() || !existsSync(path.join(stage, "BILLING-RELEASE")) || existsSync(path.join(stage, "data"))) {
    throw new Error("Release directory is not disposable. Move it aside before packaging; never delete a ledger.");
  }
  rmSync(stage, { recursive: true });
}
mkdirSync(stage, { recursive: true });
writeFileSync(path.join(stage, "BILLING-RELEASE"), "Billing local standalone release\n");
cpSync(standalone, stage, { recursive: true, dereference: true });
cpSync(path.join(root, ".next", "static"), path.join(stage, ".next", "static"), { recursive: true });
cpSync(path.join(root, "drizzle"), path.join(stage, "drizzle"), { recursive: true });
cpSync(path.join(root, "public"), path.join(stage, "public"), { recursive: true });
for (const file of ["start.cmd", "start.mjs", "USAGE.md"]) {
  cpSync(path.join(root, "scripts", "release", file), path.join(stage, file));
}

const zip = new JSZip();
const hashes = {};
function include(directory) {
  for (const entry of readdirSync(directory, { withFileTypes: true })) {
    const absolute = path.join(directory, entry.name);
    const relative = path.relative(stage, absolute).split(path.sep).join("/");
    if (["data", ".local", ".worktrees", ".git"].includes(relative.split("/")[0]) || /(^|\/)\.env(?:\.|$)|\.(?:db|sqlite|log)(?:-wal|-shm)?$/i.test(relative)) {
      throw new Error(`Unexpected private file in release: ${relative}`);
    }
    if (entry.isSymbolicLink()) throw new Error(`Unexpected symlink in release: ${relative}`);
    if (entry.isDirectory()) { include(absolute); continue; }
    const bytes = readFileSync(absolute);
    hashes[relative] = createHash("sha256").update(bytes).digest("hex");
    zip.file(`Billing/${relative}`, bytes);
  }
}
include(stage);
const manifest = JSON.stringify(hashes, null, 2) + "\n";
writeFileSync(path.join(stage, "release-manifest.json"), manifest);
zip.file("Billing/release-manifest.json", manifest);
await pipeline(zip.generateNodeStream({ streamFiles: true, compression: "DEFLATE", compressionOptions: { level: 4 } }), createWriteStream(zipPath));
const digest = createHash("sha256").update(readFileSync(zipPath)).digest("hex");
writeFileSync(`${zipPath}.sha256`, `${digest}  Billing.zip\n`);
console.log(`Packaged ${Object.keys(hashes).length} files; SHA-256 ${digest}`);
