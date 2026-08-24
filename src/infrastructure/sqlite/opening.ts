import type { DatabaseSync } from "node:sqlite";

export function readOpening(sqlite: DatabaseSync): { accounts: number; transactions: number } {
  const row = sqlite.prepare(`SELECT (SELECT COUNT(*) FROM accounts) AS accounts,
    (SELECT COUNT(*) FROM source_transactions) AS transactions`).get();
  return { accounts: Number(row?.accounts), transactions: Number(row?.transactions) };
}
