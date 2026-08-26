import { createHash, randomUUID } from "node:crypto";
import { linkSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";

export function hashBytes(bytes: Uint8Array): string {
  return createHash("sha256").update(bytes).digest("hex");
}

export interface OriginalEvidence { name: string; hash: string; bytes: Buffer }

/** Publish only a complete, immutable content object; never overwrite/remove already published evidence. */
export function publishOriginal(root: string, file: OriginalEvidence): string {
  if (!/^[a-f0-9]{64}$/.test(file.hash) || hashBytes(file.bytes) !== file.hash) {
    throw new Error("原始账单内容与预览不一致");
  }
  const directory = path.join(root, "imports");
  const extension = path.extname(file.name).toLowerCase().replace(/[^.a-z0-9]/g, "") || ".bin";
  const target = path.join(directory, `${file.hash}${extension}`);
  mkdirSync(directory, { recursive: true });
  const temp = path.join(directory, `.${randomUUID()}.tmp`);
  try {
    writeFileSync(temp, file.bytes, { flag: "wx", flush: true, mode: 0o600 });
    try { linkSync(temp, target); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      if (hashBytes(readFileSync(target)) !== file.hash) throw new Error("已归档原文件与校验和不一致");
    }
  } finally { rmSync(temp, { force: true }); }
  return target;
}
