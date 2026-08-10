import { getNativeDb } from "@/infrastructure/sqlite/client";

export function readLedgerOpening(databasePath?: string): { accounts: number; transactions: number } {
  const sqlite = getNativeDb({ path: databasePath });
  const row = sqlite.prepare(`SELECT (SELECT COUNT(*) FROM accounts) AS accounts,
    (SELECT COUNT(*) FROM source_transactions) AS transactions`).get();
  return { accounts: Number(row?.accounts), transactions: Number(row?.transactions) };
}
