import { afterEach, describe, expect, it } from "vitest";

import {
  cleanupTestLedgers,
  createTestLedger,
  insertAccount,
  insertImportFile,
  insertSourceTransaction,
} from "./support/test-ledger";

import { getStatistics } from "@/application/statistics/read";

afterEach(cleanupTestLedgers);

describe("statistics read model", () => {
  it("keeps ledger activity and reconciliation coverage in separate objects", () => {
    createTestLedger("billing-statistics-shape-");
    const statistics = getStatistics();

    expect(statistics).toHaveProperty("ledger");
    expect(statistics).toHaveProperty("reconciliation");
    expect(statistics).toHaveProperty("availableCurrencies");
    expect(statistics.ledger).toMatchObject({
      currency: "CNY",
      incomeMinor: 0,
      expenseMinor: 0,
      balanceMinor: 0,
      refundMinor: 0,
      transactionCount: 0,
      trendGranularity: "month",
      categories: [],
      trend: [],
      flows: [],
    });
    expect(statistics.reconciliation).toMatchObject({
      currency: "CNY",
      pendingCount: 0,
      pendingReviewGroupCount: 0,
      unmatchedMinor: 0,
      coverage: 0,
      coverageMatchedCount: 0,
      coverageEligibleCount: 0,
    });
  });

  it("deduplicates confirmed bank evidence and summarizes refunds and transfers", () => {
    const { sqlite } = createTestLedger("billing-statistics-activity-");
    const bankId = insertAccount(sqlite, {
      name: "工资卡",
      source: "icbc_debit",
      accountHint: "1234",
    });
    const savingsId = insertAccount(sqlite, {
      name: "储蓄卡",
      source: "ccb_debit",
      accountHint: "5678",
    });
    const wechatId = insertAccount(sqlite, {
      name: "微信零钱",
      source: "wechat",
    });
    const bankFileId = insertImportFile(sqlite, {
      accountId: bankId,
      source: "icbc_debit",
      dateFrom: "2026-06-01",
      dateTo: "2026-06-30",
    });
    const savingsFileId = insertImportFile(sqlite, {
      accountId: savingsId,
      source: "ccb_debit",
      dateFrom: "2026-06-01",
      dateTo: "2026-06-30",
    });
    const wechatFileId = insertImportFile(sqlite, {
      accountId: wechatId,
      source: "wechat",
      dateFrom: "2026-06-01",
      dateTo: "2026-06-30",
    });

    const incomeId = insertSourceTransaction(sqlite, {
      importFileId: bankFileId,
      accountId: bankId,
      source: "icbc_debit",
      flowDirection: "in",
      amountMinor: 10_000,
      occurredAt: "2026-06-18T08:00:00",
    });
    const platformExpenseId = insertSourceTransaction(sqlite, {
      importFileId: wechatFileId,
      accountId: wechatId,
      source: "wechat",
      flowDirection: "out",
      amountMinor: 5_000,
      occurredAt: "2026-06-18T09:00:00",
      paymentMethod: "工商银行储蓄卡(1234)",
    });
    const bankExpenseId = insertSourceTransaction(sqlite, {
      importFileId: bankFileId,
      accountId: bankId,
      source: "icbc_debit",
      flowDirection: "out",
      amountMinor: 5_000,
      occurredAt: "2026-06-18T09:00:00",
    });
    const refundId = insertSourceTransaction(sqlite, {
      importFileId: wechatFileId,
      accountId: wechatId,
      source: "wechat",
      flowDirection: "in",
      status: "refunded",
      amountMinor: 1_000,
      occurredAt: "2026-06-18T10:00:00",
    });
    const transferOutId = insertSourceTransaction(sqlite, {
      importFileId: bankFileId,
      accountId: bankId,
      source: "icbc_debit",
      flowDirection: "out",
      statementType: "转账",
      amountMinor: 2_000,
      occurredAt: "2026-06-18T11:00:00",
    });
    const transferInId = insertSourceTransaction(sqlite, {
      importFileId: savingsFileId,
      accountId: savingsId,
      source: "ccb_debit",
      flowDirection: "in",
      statementType: "转账",
      amountMinor: 2_000,
      occurredAt: "2026-06-18T11:00:00",
    });

    const updateCategory = sqlite.prepare("UPDATE source_transactions SET flow_display = ? WHERE id = ?");
    updateCategory.run("income", incomeId);
    updateCategory.run("expense", platformExpenseId);
    updateCategory.run("expense", bankExpenseId);
    updateCategory.run("income", refundId);
    updateCategory.run("transfer", transferOutId);
    updateCategory.run("transfer", transferInId);

    const groupId = Number(
      sqlite
        .prepare(
          "INSERT INTO ordered_reconciliation_groups " +
          "(group_key, occurred_date, currency, status, evidence_json, review_kind) " +
          "VALUES ('statistics-bank-payment', '2026-06-18', 'CNY', 'auto_confirmed', '{}', 'ordered')",
        )
        .run().lastInsertRowid,
    );
    sqlite
      .prepare(
        "INSERT INTO ordered_reconciliation_members " +
        "(group_id, source_transaction_id, role, sequence) VALUES (?, ?, 'platform', 0)",
      )
      .run(groupId, platformExpenseId);
    sqlite
      .prepare(
        "INSERT INTO ordered_reconciliation_members " +
        "(group_id, source_transaction_id, role, sequence) VALUES (?, ?, 'bank', 0)",
      )
      .run(groupId, bankExpenseId);
    sqlite
      .prepare(
        "INSERT INTO ordered_reconciliation_allocations " +
        "(group_id, platform_transaction_id, bank_transaction_id, allocated_minor, platform_sequence, bank_sequence) " +
        "VALUES (?, ?, ?, 5000, 0, 0)",
      )
      .run(groupId, platformExpenseId, bankExpenseId);

    const statistics = getStatistics({
      currency: "CNY",
      from: "2026-06-01",
      to: "2026-06-30",
    });

    expect(statistics.ledger).toMatchObject({
      incomeMinor: 10_000,
      expenseMinor: 4_000,
      refundMinor: 1_000,
      balanceMinor: 6_000,
      transactionCount: 4,
      trendGranularity: "day",
    });
    expect(statistics.ledger.trend).toEqual([
      { period: "2026-06-18", incomeMinor: 10_000, expenseMinor: 4_000 },
    ]);
    expect(statistics.ledger.categories).toEqual(expect.arrayContaining([
      { name: "收入", amountMinor: 10_000, count: 1 },
      { name: "支出", amountMinor: 5_000, count: 1 },
      { name: "退款", amountMinor: 1_000, count: 1 },
      { name: "转账", amountMinor: 2_000, count: 1 },
    ]));
    expect(statistics.ledger.flows).toEqual(expect.arrayContaining([
      { source: "外部收入", target: "工资卡", valueMinor: 10_000, count: 1 },
      { source: "工资卡", target: "消费支出", valueMinor: 5_000, count: 1 },
      { source: "消费退款", target: "微信零钱", valueMinor: 1_000, count: 1 },
      { source: "工资卡", target: "储蓄卡", valueMinor: 2_000, count: 1 },
    ]));
    expect(statistics.reconciliation).toMatchObject({
      coverage: 1,
      coverageMatchedCount: 1,
      coverageEligibleCount: 1,
    });
    expect(statistics.availableCurrencies).toEqual(["CNY"]);
  });

  it("rejects an inverted custom date range", () => {
    createTestLedger("billing-statistics-range-");
    expect(() => getStatistics({
      from: "2026-06-30",
      to: "2026-06-01",
    })).toThrow("统计开始日期不能晚于结束日期");
  });
});
