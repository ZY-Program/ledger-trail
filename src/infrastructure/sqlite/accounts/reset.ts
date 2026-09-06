import type { DatabaseSync } from "node:sqlite";

const CLEAR_ORDER = [
  "import_workflows", "audit_logs", "postings", "event_transactions", "economic_events",
  "ordered_reconciliation_allocations", "ordered_reconciliation_members", "ordered_reconciliation_groups",
  "source_transaction_evidence", "source_transactions", "raw_rows", "import_files", "import_batches", "accounts",
] as const;

export function clearLedgerRows(sqlite: DatabaseSync) {
  const count = (table: string) => Number(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get()?.n);
  const removedTransactions = count("source_transactions");
  const removedMatches = count("ordered_reconciliation_groups");
  const clearedPreviews = count("import_workflows");
  for (const table of CLEAR_ORDER) sqlite.exec(`DELETE FROM ${table}`);
  sqlite.exec("DELETE FROM sqlite_sequence");
  sqlite.exec("INSERT INTO accounts (name, kind, institution, currency, is_default) VALUES ('现金', 'asset', 'cash', 'CNY', 1)");
  return { removedTransactions, removedMatches, clearedPreviews, restoredAccounts: 1, retainedEvidence: true };
}
