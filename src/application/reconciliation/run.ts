import type { DatabaseSync } from "node:sqlite";
import { buildOrderedMatchGroups } from "@/domain/reconciliation/ordered-matcher";
import { transaction } from "@/infrastructure/sqlite";
import { synchronizeFlowDisplays } from "@/infrastructure/sqlite/reconciliation/display-store";
import { loadOrderedMatchInput, persistOrderedDrafts } from "@/infrastructure/sqlite/reconciliation/ordered-store";
import { runFlowPairReconciliation } from "./flow-pairs";

export function runReconciliationInTransaction(sqlite: DatabaseSync) {
  const ordered = persistOrderedDrafts(sqlite, buildOrderedMatchGroups(loadOrderedMatchInput(sqlite)));
  synchronizeFlowDisplays(sqlite);
  const flow = runFlowPairReconciliation(sqlite);
  return { ...ordered, matchedPlatformBankPairs: flow.matchedPlatformBankPairs, matchedInvestmentRecords: flow.matchedInvestmentRecords };
}

export function runReconciliation(databasePath?: string) {
  return transaction(runReconciliationInTransaction, { path: databasePath });
}
