import { ARCHIVE_TABLES, CSV_TABLES, encodeJsonArchive, encodeCsvArchive } from "@/infrastructure/archive/codec";
import { readSnapshot } from "@/infrastructure/sqlite";
import { readArchiveTables } from "@/infrastructure/sqlite/archive/read";
import { ServiceError } from "@/application/errors";

export async function exportLedger(format: string, exportedAt = new Date().toISOString()) {
  const date = exportedAt.slice(0, 10);
  if (format === "json") {
    const snapshot = readSnapshot(db => readArchiveTables(db, ARCHIVE_TABLES));
    return { body: encodeJsonArchive(snapshot, exportedAt), name: `billing-analyzer-${date}.json`, type: "application/json; charset=utf-8" };
  }
  if (format === "csv") {
    const snapshot = readSnapshot(db => readArchiveTables(db, CSV_TABLES));
    const zip = await encodeCsvArchive(snapshot);
    return { body: Uint8Array.from(zip).buffer, name: `billing-analyzer-${date}.zip`, type: "application/zip" };
  }
  throw new ServiceError("EXPORT_FORMAT_INVALID", "仅支持 json 或 csv 导出格式");
}
