import { afterEach, describe, expect, it } from "vitest";

import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";

import { commitImport, previewImport } from "@/application/imports/import";

function statement(amount: string, suffix = ""): Buffer {
  const rows = [
    ["\u5fae\u4fe1\u652f\u4ed8\u8d26\u5355\u660e\u7ec6"],
    ["\u5fae\u4fe1\u6635\u79f0\uff1a[\u533f\u540d\u5bfc\u5165\u7528\u6237]"],
    ["\u4ea4\u6613\u65f6\u95f4", "\u4ea4\u6613\u7c7b\u578b", "\u4ea4\u6613\u5bf9\u65b9", "\u5546\u54c1", "\u6536/\u652f", "\u91d1\u989d(\u5143)", "\u652f\u4ed8\u65b9\u5f0f", "\u5f53\u524d\u72b6\u6001", "\u4ea4\u6613\u5355\u53f7", "\u5546\u6237\u5355\u53f7", "\u5907\u6ce8"],
    ["2026-02-03 10:20:30", "\u5546\u6237\u6d88\u8d39", "\u533f\u540d\u5546\u6237", "\u533f\u540d\u5546\u54c1", "\u652f\u51fa", amount, "\u5efa\u8bbe\u94f6\u884c\u50a8\u84c4\u5361(1234)", "\u652f\u4ed8\u6210\u529f", "wx-evidence-1", "merchant-evidence-1", "\u539f\u59cb\u5907\u6ce8"],
  ];
  const csv = rows
    .map((row) => row.map((cell) => '"' + cell.replaceAll('"', '""') + '"').join(","))
    .join(String.fromCharCode(13, 10));
  return Buffer.from(csv + suffix, "utf8");
}

afterEach(() => {
  cleanupTestLedgers();
});

describe("overlapping import evidence", () => {
  it("preserves manual decisions for equivalent evidence and invalidates them for semantic changes", async () => {
    const { databasePath, directory, sqlite } = createTestLedger("billing-evidence-change-");
    const first = await previewImport([{ name: "first.csv", data: statement("18.80") }], { databasePath });
    commitImport(first.previewId, { databasePath, dataDirectory: directory });

    const transactionId = Number((sqlite.prepare("SELECT id FROM source_transactions WHERE source = 'wechat'").get() as { id: number }).id);
    const reviewId = Number(sqlite.prepare(
      "INSERT INTO ordered_reconciliation_groups " +
      "(group_key, occurred_date, currency, status, decision_source, evidence_json) " +
      "VALUES ('manual-evidence-review', '2026-02-03', 'CNY', 'confirmed', 'user', '{}')",
    ).run().lastInsertRowid);
    sqlite.prepare(
      "INSERT INTO ordered_reconciliation_members (group_id, source_transaction_id, role, sequence) VALUES (?, ?, 'platform', 0)",
    ).run(reviewId, transactionId);

    const equivalent = await previewImport([{ name: "same-export.csv", data: statement("18.80", String.fromCharCode(13, 10)) }], { databasePath });
    commitImport(equivalent.previewId, { databasePath, dataDirectory: directory });
    expect(sqlite.prepare(
      "SELECT status, decision_source AS decisionSource, issue_code AS issueCode FROM ordered_reconciliation_groups WHERE id = ?",
    ).get(reviewId)).toEqual({ status: "confirmed", decisionSource: "user", issueCode: null });

    const changed = await previewImport([{ name: "corrected.csv", data: statement("19.80") }], { databasePath });
    commitImport(changed.previewId, { databasePath, dataDirectory: directory });
    expect(sqlite.prepare(
      "SELECT status, decision_source AS decisionSource, issue_code AS issueCode FROM ordered_reconciliation_groups WHERE id = ?",
    ).get(reviewId)).not.toEqual({ status: "confirmed", decisionSource: "user", issueCode: null });
    // Reconciliation can remove the now obsolete engine draft, but cannot retain the manual decision.
    expect(sqlite.prepare("SELECT action FROM audit_logs WHERE entity_id = ? AND action = 'evidence_changed'").all(reviewId)).toEqual([{ action: "evidence_changed" }]);
    expect(sqlite.prepare("SELECT amount_minor FROM source_transactions WHERE id = ?").get(transactionId)).toEqual({ amount_minor: 1980 });
    expect(sqlite.prepare("SELECT count(*) AS n FROM source_transaction_evidence WHERE source_transaction_id = ?").get(transactionId)).toEqual({ n: 3 });
    expect(sqlite.prepare("SELECT count(*) AS n FROM raw_rows").get()).toEqual({ n: 3 });
  });
});
