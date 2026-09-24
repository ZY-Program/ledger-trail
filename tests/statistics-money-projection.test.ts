import { expect, it } from "vitest";
import { projectStatistics, type StatisticsInput, type StatisticsTransaction } from "@/domain/ledger/statistics-projection";
import { orderedRow } from "./reconciliation/fixtures";

function input(rows: Partial<StatisticsTransaction>[], coverage = false): StatisticsInput {
  const allRows: StatisticsTransaction[] = rows.map((row, index) => ({
    ...orderedRow({ id: index + 1 }), accountName: "合成金额账户", possibleDuplicate: 0, flowDisplay: "expense", ...row,
  }));
  return {
    allRows: coverage ? [] : allRows, coverageRows: coverage ? allRows.map(row => ({ ...row, matched: 0 })) : [],
    allocations: [], availableCurrencies: ["CNY"], pendingReviewGroupCount: 0,
  };
}

it.each([
  ["income", { flowDisplay: "income" as const, flowDirection: "in" as const }],
  ["refund", { status: "refunded" as const, flowDirection: "in" as const }],
  ["category", { flowDisplay: "withdrawal" as const }],
])("M02 rejects an unsafe %s aggregate", (_name, row) => {
  expect(() => projectStatistics(input([
    { ...row, amountMinor: 4_503_599_627_370_496 }, { ...row, amountMinor: 4_503_599_627_370_497 },
  ]), { currency: "CNY" })).toThrow(/安全的整数分/);
});

it("M02 rejects a net balance outside the safe range even when each category is safe", () => {
  expect(() => projectStatistics(input([
    { flowDisplay: "income", flowDirection: "in", amountMinor: 9_007_199_254_740_991 },
    { status: "refunded", flowDirection: "in", amountMinor: 1 },
  ]), { currency: "CNY" })).toThrow(/安全的整数分/);
});

it("M02 rejects an unsafe flow total spanning different categories", () => {
  expect(() => projectStatistics(input([
    { flowDisplay: "income", flowDirection: "in", amountMinor: 4_503_599_627_370_496, accountName: "消费支出" },
    { flowDisplay: "expense", flowDirection: "out", accountName: "外部收入", amountMinor: 4_503_599_627_370_497 },
  ]), { currency: "CNY" })).toThrow(/安全的整数分/);
});

it("M02 rejects an unsafe unmatched coverage total independently of ledger activity", () => {
  expect(() => projectStatistics(input([
    { amountMinor: 4_503_599_627_370_496 }, { amountMinor: 4_503_599_627_370_497 },
  ], true), { currency: "CNY" })).toThrow(/安全的整数分/);
});
