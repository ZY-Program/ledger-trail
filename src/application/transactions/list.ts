import { projectTransactions, type TransactionListFilters } from "@/domain/ledger/transaction-projection";
import { readSnapshot } from "@/infrastructure/sqlite";
import { readTransactionInputs } from "@/infrastructure/sqlite/transactions/read";

export function listTransactions(filters: TransactionListFilters = {}) {
  return readSnapshot(db => { const { rows, allocations } = readTransactionInputs(db); return projectTransactions(rows, allocations, filters); });
}
