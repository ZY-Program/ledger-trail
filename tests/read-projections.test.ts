import { expect, it } from "vitest";
import { projectTransactions } from "@/domain/ledger/transaction-projection";
import { projectStatistics, type StatisticsInput, type StatisticsTransaction } from "@/domain/ledger/statistics-projection";
import type { TransactionView } from "@/domain/ledger/contracts";

const tx = (id: number, source: TransactionView["source"], description: string): TransactionView => ({
  id, source, occurredAt: "2026-02-03T12:00:00", account: "合成账户", flowDirection: "out", flowDisplay: "expense",
  statementType: "消费", counterparty: "商户", description, amountMinor: 1234, currency: "CNY", status: "settled", reviewStatus: "auto_confirmed",
});

it("folds only confirmed allocations but still filters by the bank counterpart fields", () => {
  const rows = [tx(1, "wechat", "咖啡"), tx(2, "ccb_debit", "银行独有描述")];
  const pairs = [{ platformId: 1, bankId: 2 }];
  expect(projectTransactions(rows, pairs)).toMatchObject({ total: 1, pairedCount: 1, items: [{ id: 1, bankCounterpart: { id: 2 } }] });
  expect(projectTransactions(rows, pairs, { source: "ccb_debit", query: "独有" }).total).toBe(1);
  expect(projectTransactions(rows, pairs, { flowDisplay: "income" }).total).toBe(0);
  expect(projectTransactions(rows, [], {}).total).toBe(2);
});

it("independently accounts for gross expense, refund, income and a paired bank without double counting", () => {
  const base: StatisticsTransaction = {
    id: 1, importFileId: 1, rowNumber: 1, accountId: 1, accountName: "合成钱包", source: "wechat",
    occurredAt: "2026-02-03T12:00:00", flowDirection: "out", flowDisplay: "expense", statementType: "消费",
    counterparty: "商户", description: "咖啡", amountMinor: 1200, currency: "CNY", status: "settled", reviewStatus: "unmatched", possibleDuplicate: 0,
  };
  const input: StatisticsInput = {
    allRows: [base, { ...base, id: 2, source: "ccb_debit", accountId: 2, accountName: "合成银行" },
      { ...base, id: 3, flowDisplay: "income", flowDirection: "in", amountMinor: 5000 },
      { ...base, id: 4, status: "refunded", flowDirection: "in", amountMinor: 200 }],
    allocations: [{ platformId: 1, bankId: 2, bankAccountName: "合成银行", reviewKind: "ordered" }],
    coverageRows: [], pendingReviewGroupCount: 0, availableCurrencies: ["CNY"],
  };
  expect(projectStatistics(input, { currency: "CNY" }).ledger).toMatchObject({ incomeMinor: 5000, expenseMinor: 1000, refundMinor: 200, balanceMinor: 4000, transactionCount: 3 });
  expect(projectStatistics(input, { currency: "CNY", from: "2027-01-01" }).ledger).toMatchObject({ incomeMinor: 0, expenseMinor: 0, transactionCount: 0 });
});
