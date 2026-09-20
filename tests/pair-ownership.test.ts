import { afterEach, expect, it } from "vitest";
import { updateAccount } from "@/application/accounts/accounts";
import { commitImport, previewImport } from "@/application/imports/import";
import { runReconciliation } from "@/application/reconciliation/run";
import { decideReviewGroup, listReviews } from "@/application/reviews/decide";
import { getStatistics } from "@/application/statistics/read";
import { listTransactions } from "@/application/transactions/list";
import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";

afterEach(cleanupTestLedgers);

const withdrawal = (id: string, amount: string) => [
  "微信支付账单明细", "微信昵称：[配对测试]",
  "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注",
  `2026-02-03 10:20:30,零钱提现,银行,提现到银行卡,不计收支,${amount},建设银行储蓄卡(1234),支付成功,${id},/,/`,
].join("\r\n");

const deposits = (...amounts: string[]) => [
  "中国建设银行个人活期账户全部交易明细", "卡号/账号：1234",
  "摘要,交易日期,交易金额,对方账号与户名,账户余额,交易地点/附言",
  ...amounts.map(value => `提现,20260203,${value},微信,300.00,提现`),
].join("\r\n");

async function importStatements(...statements: string[]) {
  const preview = await previewImport(statements.map((statement, i) => ({
    name: `synthetic-${i}.csv`, data: Buffer.from(statement),
  })));
  expect(preview.canCommit).toBe(true);
  return commitImport(preview.previewId);
}

it.each(["confirmed", "auto_confirmed"])("R04: keeps both sides of a %s withdrawal when its card is archived", async status => {
  createTestLedger();
  const imported = await importStatements(withdrawal("one", "100.00"), deposits("100.00"));
  const bankAccountId = imported.files[1].accountId!;
  const [group] = listReviews("all", "flow_pair");
  expect(group.status).toBe("auto_confirmed");
  if (status === "confirmed") decideReviewGroup(group.id, "confirm");
  expect(getStatistics().ledger.expenseMinor).toBe(0);

  for (const isArchived of [true, true, false]) {
    updateAccount({ id: bankAccountId, isArchived });
    const result = runReconciliation();
    expect(getStatistics().ledger).toMatchObject({ expenseMinor: 0, incomeMinor: 0, transactionCount: 1 });
    expect(result.matchedPlatformBankPairs).toBe(1);
    expect(listTransactions()).toMatchObject({
      total: 1, pairedCount: 1,
      items: [{ flowDisplay: "withdrawal", bankCounterpart: { flowDisplay: "withdrawal" } }],
    });
    expect(listReviews("all", "flow_pair")).toMatchObject([{
      id: group.id, status, ordered: { allocations: group.ordered.allocations },
    }]);
  }
});
