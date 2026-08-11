import type { DatabaseSync } from "node:sqlite";

/** Complete before returning: no async work can escape the SQLite transaction. */
export function withTransaction<T>(sqlite: DatabaseSync, mode: "read" | "write", work: (db: DatabaseSync) => T): T {
  sqlite.exec(mode === "write" ? "BEGIN IMMEDIATE" : "BEGIN");
  try {
    const result = work(sqlite);
    if (typeof (result as { then?: unknown } | null)?.then === "function") {
      throw new TypeError("SQLite transaction callbacks must be synchronous");
    }
    sqlite.exec("COMMIT");
    return result;
  } catch (error) {
    // SQLite may have already rolled back (e.g. on an I/O failure); keep the original error.
    try { sqlite.exec("ROLLBACK"); } catch { /* No active transaction. */ }
    throw error;
  }
}
