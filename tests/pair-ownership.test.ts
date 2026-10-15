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

it("R05: reserves a manually selected deposit when a later withdrawal can only use that deposit", async () => {
  createTestLedger();
  await importStatements(withdrawal("original", "100.00"), deposits("99.90", "100.00"));
  const [original] = listReviews("pending", "flow_pair");
  const selected = original.flowPair!.candidates.find(candidate => candidate.amountMinor === 9_990)!;
  expect(decideReviewGroup(original.id, "confirm", { candidateBankTransactionId: selected.id })).toMatchObject({
    review: { status: "confirmed" },
  });

  await importStatements(withdrawal("later", "99.90"));
  for (let rerun = 0; rerun < 3; rerun += 1) {
    const groups = listReviews("all", "flow_pair");
    expect(groups).toHaveLength(2);
    expect(groups.find(group => group.id === original.id)).toMatchObject({
      status: "confirmed", flowPair: { selectedBankTransactionId: selected.id },
      ordered: { allocations: [{
        platformTransactionId: original.flowPair!.platform.id,
        bankTransactionId: selected.id, allocatedMinor: 10_000, platformSequence: 0, bankSequence: 0,
      }] },
    });
    const later = groups.find(group => group.id !== original.id)!;
    expect(later).toMatchObject({ status: "pending", flowPair: { issueCode: "shared_candidate" }, ordered: { allocations: [] } });
    expect(() => decideReviewGroup(later.id, "confirm", { candidateBankTransactionId: selected.id })).toThrow(/已被另一条配对记录占用/);
    expect(listReviews("all", "flow_pair").filter(group => group.status === "confirmed")).toHaveLength(1);
    runReconciliation();
  }
});

it("R05: releases a manual claim after the original platform evidence changes", async () => {
  createTestLedger();
  await importStatements(withdrawal("original", "100.00"), deposits("99.90", "100.00"));
  const [original] = listReviews("pending", "flow_pair");
  const selected = original.flowPair!.candidates.find(candidate => candidate.amountMinor === 9_990)!;
  decideReviewGroup(original.id, "confirm", { candidateBankTransactionId: selected.id });
  await importStatements(withdrawal("later", "99.90"));
  expect(listReviews("pending", "flow_pair")).toMatchObject([{ flowPair: { issueCode: "shared_candidate" } }]);

  await importStatements(withdrawal("original", "100.01"));
  for (let rerun = 0; rerun < 2; rerun += 1) {
    const groups = listReviews("all", "flow_pair");
    expect(groups.find(group => group.id === original.id)).toMatchObject({ status: "pending", flowPair: { issueCode: "source_changed" } });
    expect(groups.find(group => group.id !== original.id)).toMatchObject({
      status: "auto_confirmed", flowPair: { selectedBankTransactionId: selected.id },
    });
    runReconciliation();
  }
});

it("R02: retains an invalidated manual review without stale candidates when evidence no longer matches", async () => {
  createTestLedger();
  await importStatements(withdrawal("original", "100.00"), deposits("100.00"));
  const [original] = listReviews("all", "flow_pair");
  const bankId = original.flowPair!.selectedBankTransactionId!;
  decideReviewGroup(original.id, "confirm");

  await importStatements(withdrawal("original", "200.00"));
  for (let rerun = 0; rerun < 2; rerun += 1) {
    expect(listReviews("all", "flow_pair")).toMatchObject([{
      id: original.id, status: "pending",
      flowPair: { issueCode: "source_changed", amountMinor: 20_000, candidates: [] },
      ordered: { allocations: [], bank: [], summary: {
        platformChargeCount: 1, platformEvidenceCount: 1, platformAmounts: [20_000],
        bankRecordCount: 0, matchedChargeCount: 0, bankAmounts: [],
      } },
    }]);
    expect(() => decideReviewGroup(original.id, "confirm", { candidateBankTransactionId: bankId })).toThrow(/选择一条银行卡候选流水/);
    runReconciliation();
  }

  await importStatements(deposits("200.00"));
  const [refreshed] = listReviews("pending", "flow_pair");
  expect(refreshed).toMatchObject({ id: original.id, flowPair: { issueCode: "source_changed", issueMessage: "来源流水已更新，请重新复核。", candidates: [{ amountMinor: 20_000 }] } });
  decideReviewGroup(refreshed.id, "confirm", { candidateBankTransactionId: refreshed.flowPair!.candidates[0].id });
  expect(getStatistics().ledger).toMatchObject({ expenseMinor: 0, incomeMinor: 10_000 });
});
