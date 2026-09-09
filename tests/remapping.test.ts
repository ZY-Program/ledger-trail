import { afterEach, expect, it } from "vitest";
import { commitImport, previewImport } from "@/application/imports/import";
import { decideReviewGroup } from "@/application/reviews/decide";
import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";

const alipay = (id: number, suffix = "") => ({ name: `a${id}.csv`, data: Buffer.from([
  "支付宝交易记录明细", `支付宝账号：${id}`,
  "交易时间,交易分类,收/支,金额,交易状态,交易订单号,收/付款方式",
  `2026-02-03 10:20:30,消费,支出,1.00,支付成功,${id},建设银行储蓄卡(1234)`,
].join("\r\n") + suffix) });
const ccb = { name: "ccb.csv", data: Buffer.from([
  "中国建设银行个人活期账户全部交易明细", "卡号/账号：1234",
  "摘要,交易日期,交易金额,对方账号与户名,账户余额,交易地点/附言",
  "消费,20260203,-1.00,支付宝,3.00,支付宝", "消费,20260203,-1.00,支付宝,2.00,支付宝",
].join("\r\n")) };

afterEach(cleanupTestLedgers);

it("invalidates stale manual grouping when an overlapping export maps an unchanged row to another account", async () => {
  const { databasePath, directory, sqlite } = createTestLedger();
  const options = { databasePath, dataDirectory: directory };
  const preview = await previewImport([alipay(111), alipay(222), ccb], options);
  const first = commitImport(preview.previewId, options);
  const group = sqlite.prepare("SELECT id,status,issue_code FROM ordered_reconciliation_groups").get()!;
  const id = Number(group.id);
  expect(group).toMatchObject({ status: "pending", issue_code: "order_conflict" });
  expect(decideReviewGroup(id, "confirm", { databasePath }).review.status).toBe("confirmed");
  const next = await previewImport([alipay(222, "\r\n")], options);
  const result = commitImport(next.previewId, { ...options, accountMappings: { [next.files[0].token]: first.files[0].accountId! } });
  expect(result.updatedRows).toBe(1);
  const updated = sqlite.prepare("SELECT * FROM ordered_reconciliation_groups WHERE id = ?").get(id)!;
  expect(updated).toMatchObject({ status: "pending", decision_source: "engine", issue_code: "source_changed" });
  expect(JSON.parse(String(updated.evidence_json)).platformAmounts).toEqual([-200]);
  expect(sqlite.prepare("SELECT count(*) AS n FROM ordered_reconciliation_allocations WHERE group_id = ?").get(id)).toEqual({ n: 0 });
  expect(sqlite.prepare("SELECT action FROM audit_logs WHERE entity_id = ? AND action = 'evidence_changed'").get(id)).toBeDefined();
});
