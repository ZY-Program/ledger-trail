import { afterEach, expect, it } from "vitest";
import { decideReviewGroup, listReviews } from "@/application/reviews/decide";
import { runReconciliation } from "@/application/reconciliation/run";
import { cleanupTestLedgers, createTestLedger, insertAccount, insertImportFile, insertSourceTransaction } from "./support/test-ledger";

afterEach(cleanupTestLedgers);

it("rejects partial confirmation without mutation and preserves a manual rejection on rerun", () => {
  const { sqlite, databasePath } = createTestLedger();
  const accountId = insertAccount(sqlite, { name: "合成微信账户", source: "wechat" });
  const importFileId = insertImportFile(sqlite, { accountId, source: "wechat" });
  const platformId = insertSourceTransaction(sqlite, { accountId, importFileId, source: "wechat", amountMinor: 1234 });
  const id = Number(sqlite.prepare(`INSERT INTO ordered_reconciliation_groups
    (group_key, occurred_date, currency, status, decision_source, evidence_json)
    VALUES ('synthetic-incomplete','2026-02-03','CNY','pending','engine','{}')`).run().lastInsertRowid);
  sqlite.prepare("INSERT INTO ordered_reconciliation_members(group_id,source_transaction_id,role,sequence) VALUES (?, ?, 'platform', 0)").run(id, platformId);
  expect(listReviews()).toMatchObject([{ id, status: "pending", ordered: { completeProposal: false } }]);
  expect(() => decideReviewGroup(id, "confirm", { databasePath })).toThrow(/不能直接确认/);
  expect(sqlite.prepare("SELECT count(*) AS n FROM audit_logs").get()).toEqual({ n: 0 });
  expect(decideReviewGroup(id, "reject", { databasePath })).toEqual({ review: { id, status: "rejected" } });
  runReconciliation(databasePath);
  expect(listReviews("rejected")).toMatchObject([{ id, status: "rejected" }]);
  expect(sqlite.prepare("SELECT action FROM audit_logs WHERE entity_id = ?").all(id)).toEqual([{ action: "reject" }]);
  expect(() => decideReviewGroup(id, "ignore", { databasePath })).toThrow(/已经人工处理/);
});
