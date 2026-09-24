import { afterEach, expect, it } from "vitest";
import { getStatistics } from "@/application/statistics/read";
import { GET } from "@/app/api/statistics/route";
import { NextRequest } from "next/server";
import { cleanupTestLedgers, createTestLedger, insertAccount, insertImportFile, insertSourceTransaction } from "./support/test-ledger";

afterEach(cleanupTestLedgers);

function addExpenses(amounts: number[], currency = "CNY") {
  const { sqlite } = createTestLedger("billing-statistics-money-");
  const accountId = insertAccount(sqlite, { name: "合成精度账户", source: "wechat" });
  const importFileId = insertImportFile(sqlite, { accountId, source: "wechat" });
  for (const [index, amountMinor] of amounts.entries()) {
    const id = insertSourceTransaction(sqlite, {
      accountId, importFileId, source: "wechat", rowNumber: index + 1, amountMinor, currency,
      paymentMethod: "零钱", statementType: "商户消费",
    });
    sqlite.prepare("UPDATE source_transactions SET flow_display = 'expense' WHERE id = ?").run(id);
  }
  return sqlite;
}

it("M02 rejects the independent 9007199254740993-cent total without changing valid ledger rows", () => {
  const sqlite = addExpenses([4_503_599_627_370_496, 4_503_599_627_370_497]);
  expect(() => getStatistics()).toThrow(/安全的整数分/);
  expect(sqlite.prepare("SELECT amount_minor FROM source_transactions ORDER BY id").all()).toEqual([
    { amount_minor: 4_503_599_627_370_496 }, { amount_minor: 4_503_599_627_370_497 },
  ]);
});

it("M02 preserves the largest safe total, its category, trend, flow and signed balance", () => {
  addExpenses([4_503_599_627_370_496, 4_503_599_627_370_495]);
  expect(getStatistics().ledger).toMatchObject({
    incomeMinor: 0, expenseMinor: 9_007_199_254_740_991, balanceMinor: -9_007_199_254_740_991,
    categories: [{ name: "支出", amountMinor: 9_007_199_254_740_991, count: 2 }],
    trend: [{ period: "2026-06", incomeMinor: 0, expenseMinor: 9_007_199_254_740_991 }],
    flows: [{ source: "合成精度账户", target: "消费支出", valueMinor: 9_007_199_254_740_991, count: 2 }],
  });
});

it("M02 validates only the requested currency and date window", () => {
  addExpenses([4_503_599_627_370_496, 4_503_599_627_370_497], "USD");
  expect(getStatistics({ currency: "CNY" }).ledger.expenseMinor).toBe(0);
  expect(getStatistics({ currency: "USD", from: "2027-01-01" }).ledger.expenseMinor).toBe(0);
});

it("M02 returns an actionable 422 API error instead of serializing rounded statistics", async () => {
  addExpenses([4_503_599_627_370_496, 4_503_599_627_370_497]);
  const response = GET(new NextRequest("http://127.0.0.1:3000/api/statistics"));
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({ error: {
    code: "MONEY_OUT_OF_RANGE", message: "金额及汇总必须可表示为安全的整数分，请缩小金额范围后重试",
  } });
});
