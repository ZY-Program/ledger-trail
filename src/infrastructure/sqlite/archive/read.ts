import type { DatabaseSync } from "node:sqlite";
import type { ArchiveSnapshot, ArchiveTable } from "@/infrastructure/archive/codec";

export function readArchiveTables(db: DatabaseSync, tables: readonly ArchiveTable[]): ArchiveSnapshot {
  return Object.fromEntries(tables.map(table => [table, db.prepare(`SELECT * FROM ${table} ORDER BY id`).all()]));
}
