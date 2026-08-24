import type { DatabaseSync } from "node:sqlite";

import { matchBankTransfers } from "@/domain/reconciliation/bank-transfer-matcher";
import { matchInvestmentFlows } from "@/domain/reconciliation/investment-flow-matcher";
import { matchPlatformBankFlows } from "@/domain/reconciliation/platform-bank-flow-matcher";

import {
  loadFlowPairMatchInput,
  persistBankTransferPairs,
  persistPairReviewDrafts,
} from "@/infrastructure/sqlite/reconciliation/pair-store";

export function runFlowPairReconciliation(sqlite: DatabaseSync): {
  matchedPlatformBankPairs: number;
  matchedInvestmentRecords: number;
  matchedTransferPairs: number;
} {
  const input = loadFlowPairMatchInput(sqlite);
  const platformDrafts = matchPlatformBankFlows(input);
  const investmentDrafts = matchInvestmentFlows(input);
  const transferPairs = matchBankTransfers(input.rows);

  return {
    matchedPlatformBankPairs: persistPairReviewDrafts(sqlite, platformDrafts, "flow_pair"),
    matchedInvestmentRecords: persistPairReviewDrafts(sqlite, investmentDrafts, "investment_pair"),
    matchedTransferPairs: persistBankTransferPairs(sqlite, transferPairs),
  };
}
