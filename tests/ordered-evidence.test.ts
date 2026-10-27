import { afterEach, describe, expect, it } from "vitest";
import { updateAccount } from "@/application/accounts/accounts";
import { commitImport, previewImport } from "@/application/imports/import";
import { runReconciliation } from "@/application/reconciliation/run";
import { decideReviewGroup, listReviews } from "@/application/reviews/decide";
import { getStatistics } from "@/application/statistics/read";
import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";

function platformStatement(index: number) {
  return { name: `platform-${index}.csv`, data: Buffer.from([
    "支付宝交易记录明细", "支付宝账号：synthetic-ordered",
    "交易时间,交易分类,收/支,金额,交易状态,交易订单号,收/付款方式",
    `2026-02-03 10:20:${String(index).padStart(2, "0")},消费,支出,${index}.00,支付成功,synthetic-order-${index},建设银行储蓄卡(1234)`,
  ].join("\r\n")) };
}

function bankStatement(index: number, copies = 1) {
  return { name: `bank-${index}.csv`, data: Buffer.from([
    "中国建设银行个人活期账户全部交易明细", "卡号/账号：1234",
    "摘要,交易日期,交易金额,对方账号与户名,账户余额,交易地点/附言",
    ...Array.from({ length: copies }, (_, row) => `消费,20260203,-${index}.00,支付宝,${20 - index - row}.00,支付宝`),
  ].join("\r\n")) };
}

function setup() {
  const ledger = createTestLedger("billing-ordered-evidence-");
  const options = { databasePath: ledger.databasePath, dataDirectory: ledger.directory };
  const importPair = async (index: number, bankCopies = 1) => {
    const preview = await previewImport([platformStatement(index), bankStatement(index, bankCopies)], options);
    return commitImport(preview.previewId, options);
  };
  return { ...ledger, options, importPair };
}

afterEach(cleanupTestLedgers);

describe("R03 ordered evidence after a manual decision", () => {
  it.each(["confirm", "reject", "ignore"] as const)("keeps %s traceable and matches a later same-day purchase", async (action) => {
    const { sqlite, databasePath, importPair } = setup();
    await importPair(1);
    const initial = listReviews("all", "ordered");
    expect(initial).toHaveLength(1);
    expect(initial[0].status).toBe("auto_confirmed");
    decideReviewGroup(initial[0].id, action, { databasePath });
    const decided = listReviews("all", "ordered")[0];
    const decisionAudit = sqlite.prepare("SELECT * FROM audit_logs WHERE entity_id = ? AND action = ?")
      .get(decided.id, action);

    await importPair(2);
    const reviews = listReviews("all", "ordered");
    expect(reviews).toHaveLength(2);
    expect(reviews.find((review) => review.id === decided.id)).toEqual(decided);
    const later = reviews.find((review) => review.id !== decided.id)!;
    expect(later.status).toBe("auto_confirmed");
    expect(later.ordered.platform.map((row) => row.amountMinor)).toEqual([200]);
    expect(later.ordered.bank.map((row) => row.amountMinor)).toEqual([200]);
    expect(later.ordered.allocations).toEqual([expect.objectContaining({ allocatedMinor: 200 })]);
    expect(listReviews("pending", "ordered")).toEqual([]);
    if (action === "confirm") {
      // Independent expectation from the two purchases of 1 and 2 yuan.
      expect(getStatistics().ledger).toMatchObject({ transactionCount: 2, expenseMinor: 300 });
      expect(getStatistics().reconciliation).toMatchObject({ coverage: 1, coverageMatchedCount: 2, coverageEligibleCount: 2 });
    }

    runReconciliation(databasePath);
    runReconciliation(databasePath);
    expect(listReviews("all", "ordered")).toEqual(reviews);
    expect(sqlite.prepare("SELECT * FROM audit_logs WHERE entity_id = ? AND action = ?").get(decided.id, action)).toEqual(decisionAudit);
  });

  it("retains ambiguous additional evidence as pending without reusing the confirmed purchase", async () => {
    const { databasePath, importPair } = setup();
    await importPair(1);
    const first = listReviews("all", "ordered")[0];
    decideReviewGroup(first.id, "confirm", { databasePath });
    const decided = listReviews("all", "ordered")[0];

    await importPair(2, 2);
    const pending = listReviews("pending", "ordered");
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ status: "pending", ordered: { issueCode: "bank_only_record" } });
    expect(pending[0].ordered.platform.map((row) => row.amountMinor)).toEqual([200]);
    expect(pending[0].ordered.bank.map((row) => row.amountMinor)).toEqual([200, 200]);
    expect(pending[0].ordered.allocations.every((allocation) =>
      allocation.platformTransactionId !== decided.ordered.platform[0].id &&
      allocation.bankTransactionId !== decided.ordered.bank[0].id)).toBe(true);
    runReconciliation(databasePath);
    expect(listReviews("pending", "ordered")).toEqual(pending);
    expect(listReviews("all", "ordered").find((review) => review.id === first.id)).toEqual(decided);
  });

  it("supports another import after the additional group also receives a manual decision", async () => {
    const { databasePath, importPair } = setup();
    await importPair(1);
    decideReviewGroup(listReviews("all", "ordered")[0].id, "confirm", { databasePath });
    await importPair(2);
    const second = listReviews("all", "ordered").find((review) => review.status === "auto_confirmed")!;
    expect(second).toBeDefined();
    decideReviewGroup(second.id, "confirm", { databasePath });
    const decided = listReviews("all", "ordered");

    await importPair(3);
    expect(listReviews("all", "ordered")).toHaveLength(3);
    expect(getStatistics().ledger).toMatchObject({ transactionCount: 3, expenseMinor: 600 });
    expect(getStatistics().reconciliation).toMatchObject({ coverage: 1, coverageMatchedCount: 3, coverageEligibleCount: 3 });
    runReconciliation(databasePath);
    for (const review of decided) expect(listReviews("all", "ordered")).toContainEqual(review);
    expect(listReviews("all", "ordered")).toHaveLength(3);
  });

  it("reuses a pending additional group when its bank evidence arrives later", async () => {
    const { databasePath, options, importPair } = setup();
    await importPair(1);
    decideReviewGroup(listReviews("all", "ordered")[0].id, "confirm", { databasePath });
    const platform = await previewImport([platformStatement(2)], options);
    commitImport(platform.previewId, options);
    const pending = listReviews("pending", "ordered");
    expect(pending).toHaveLength(1);
    expect(pending[0].ordered.issueCode).toBe("missing_bank_record");
    const bank = await previewImport([bankStatement(2)], options);
    commitImport(bank.previewId, options);
    const later = listReviews("all", "ordered").find((review) => review.id === pending[0].id)!;
    expect(later.status).toBe("auto_confirmed");
    expect(later.ordered.allocations).toHaveLength(1);
    expect(getStatistics().ledger).toMatchObject({ transactionCount: 2, expenseMinor: 300 });
    runReconciliation(databasePath);
    expect(listReviews("all", "ordered")).toHaveLength(2);
    expect(listReviews("pending", "ordered")).toEqual([]);
  });

  it("invalidates changed evidence in an additional manual group while preserving the first decision", async () => {
    const { sqlite, databasePath, options, importPair } = setup();
    await importPair(1);
    const firstId = listReviews("all", "ordered")[0].id;
    decideReviewGroup(firstId, "confirm", { databasePath });
    const first = listReviews("all", "ordered")[0];
    await importPair(2);
    const second = listReviews("all", "ordered").find((review) => review.id !== firstId)!;
    decideReviewGroup(second.id, "confirm", { databasePath });
    const corrected = platformStatement(2);
    corrected.data = Buffer.from(corrected.data.toString("utf8").replace(",2.00,支付成功", ",4.00,支付成功"));
    const changed = await previewImport([corrected], options);
    commitImport(changed.previewId, options);

    const pending = listReviews("pending", "ordered");
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ id: second.id, ordered: { issueCode: "source_changed", allocations: [] } });
    expect(pending[0].ordered.platform.map((row) => row.amountMinor)).toEqual([400]);
    expect(sqlite.prepare("SELECT action FROM audit_logs WHERE entity_id = ? AND action = 'evidence_changed'").all(second.id))
      .toEqual([{ action: "evidence_changed" }]);
    runReconciliation(databasePath);
    expect(listReviews("pending", "ordered")).toEqual(pending);
    expect(listReviews("all", "ordered").find((review) => review.id === firstId)).toEqual(first);
  });

  it("rechecks the first group after a correction while preserving a later manual decision", async () => {
    const { databasePath, options, importPair } = setup();
    await importPair(1);
    const firstId = listReviews("all", "ordered")[0].id;
    decideReviewGroup(firstId, "confirm", { databasePath });
    await importPair(2);
    const secondId = listReviews("all", "ordered").find((review) => review.id !== firstId)!.id;
    decideReviewGroup(secondId, "confirm", { databasePath });
    const second = listReviews("all", "ordered").find((review) => review.id === secondId)!;
    const corrected = platformStatement(1);
    corrected.data = Buffer.from(corrected.data.toString("utf8").replace(",1.00,支付成功", ",4.00,支付成功"));
    const changed = await previewImport([corrected], options);
    commitImport(changed.previewId, options);

    const pending = listReviews("pending", "ordered");
    expect(pending).toHaveLength(1);
    expect(pending[0]).toMatchObject({ id: firstId, ordered: { issueCode: "source_changed", allocations: [] } });
    expect(pending[0].ordered.platform.map((row) => row.amountMinor)).toEqual([400]);
    expect(pending[0].ordered.bank.map((row) => row.amountMinor)).toEqual([100]);
    runReconciliation(databasePath);
    expect(listReviews("pending", "ordered")).toEqual(pending);
    expect(listReviews("all", "ordered").find((review) => review.id === secondId)).toEqual(second);
  });
});

it("R04 preserves the confirmed purchase and later automatic group when its bank is archived", async () => {
  const { databasePath, importPair } = setup();
  const first = await importPair(1);
  const id = first.files[1].accountId!;
  const [initial] = listReviews("all", "ordered");
  decideReviewGroup(initial.id, "confirm", { databasePath });
  await importPair(2);
  for (const isArchived of [true, true, false]) {
    updateAccount({ id, isArchived });
    runReconciliation();
    const groups = listReviews("all", "ordered");
    expect(groups.map(group => group.status).sort()).toEqual(["auto_confirmed", "confirmed"]);
    expect(groups.find(group => group.id === initial.id)?.status).toBe("confirmed");
    expect(getStatistics()).toMatchObject({
      ledger: { transactionCount: 2, expenseMinor: 300 },
      reconciliation: { coverage: 1, coverageEligibleCount: 2, coverageMatchedCount: 2 },
    });
  }
});
