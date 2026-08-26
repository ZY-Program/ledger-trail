import type { DatabaseSync } from "node:sqlite";
import type { CachedImportPreview, CachedPreviewFile, ImportCommitOutcome } from "./types";

const PREVIEW_TTL = 30 * 60_000;
const RECEIPT_TTL = 24 * 60 * 60_000;
const PREVIEW_LIMIT = 30;

type EncodedFile = Omit<CachedPreviewFile, "bytes"> & { bytes: string };
type EncodedPreview = Omit<CachedImportPreview, "files"> & { files: EncodedFile[] };
type PreviewState = { state: "pending"; preview: EncodedPreview } | { state: "committed"; result: ImportCommitOutcome; mappingKey: string };

export function savePreview(db: DatabaseSync, preview: CachedImportPreview): void {
  const now = Date.now();
  db.prepare("DELETE FROM import_workflows WHERE expires_at <= ?").run(now);
  const data: EncodedPreview = { ...preview, files: preview.files.map(f => ({ ...f, bytes: f.bytes.toString("base64") })) };
  db.prepare("INSERT INTO import_workflows (id, state, created_at, expires_at, payload) VALUES (?, 'pending', ?, ?, ?)")
    .run(preview.id, preview.createdAt, now + PREVIEW_TTL, JSON.stringify(data));
  db.prepare(`DELETE FROM import_workflows WHERE id IN (
    SELECT id FROM import_workflows WHERE state = 'pending' ORDER BY created_at DESC, rowid DESC LIMIT -1 OFFSET ?
  )`).run(PREVIEW_LIMIT);
}

export function loadImportState(db: DatabaseSync, id: string, now = Date.now()): PreviewState | undefined {
  const row = db.prepare("SELECT state, payload, mapping_key AS mappingKey FROM import_workflows WHERE id = ? AND expires_at > ?")
    .get(id, now) as { state: "pending" | "committed"; payload: string; mappingKey: string } | undefined;
  if (!row) return undefined;
  return row.state === "pending"
    ? { state: "pending", preview: JSON.parse(row.payload) as EncodedPreview }
    : { state: "committed", result: JSON.parse(row.payload) as ImportCommitOutcome, mappingKey: row.mappingKey };
}

export function decodePreview(preview: EncodedPreview): CachedImportPreview {
  return { ...preview, files: preview.files.map(f => ({ ...f, bytes: Buffer.from(f.bytes, "base64") })) };
}

export function recordReceipt(db: DatabaseSync, id: string, result: ImportCommitOutcome, mappingKey: string): void {
  db.prepare("UPDATE import_workflows SET state = 'committed', payload = ?, mapping_key = ?, expires_at = ? WHERE id = ?")
    .run(JSON.stringify(result), mappingKey, Date.now() + RECEIPT_TTL, id);
}
