import { readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import type { DatabaseSync } from "node:sqlite";
import { NextRequest } from "next/server";
import { afterEach, expect, it } from "vitest";
import { commitImport, previewImport, recoverImport } from "@/application/imports/import";
import { runReconciliation } from "@/application/reconciliation/run";
import { listReviews } from "@/application/reviews/decide";
import { getStatistics } from "@/application/statistics/read";
import { POST as commitRequest } from "@/app/api/imports/commit/route";
import { POST as rerunRequest } from "@/app/api/reconciliation/run/route";
import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";

afterEach(cleanupTestLedgers);

function platformStatement(id: string, amount: string) {
  return { name: `synthetic-${id}.csv`, data: Buffer.from([
    "支付宝交易记录明细", "支付宝账号：synthetic-ordered-money",
    "交易时间,交易分类,收/支,金额,交易状态,交易订单号,收/付款方式",
    `2026-02-03 10:20:30,消费,支出,${amount},支付成功,synthetic-${id},建设银行储蓄卡(1234)`,
  ].join("\r\n")) };
}

function bankStatement() {
  return { name: "synthetic-bank.csv", data: Buffer.from([
    "中国建设银行个人活期账户全部交易明细", "卡号/账号：1234",
    "摘要,交易日期,交易金额,对方账号与户名,账户余额,交易地点/附言",
    "消费,20260203,-90071992547409.91,支付宝,0.00,支付宝",
  ].join("\r\n")) };
}

function businessState(sqlite: DatabaseSync) {
  return ["accounts", "import_batches", "import_files", "raw_rows", "source_transactions", "source_transaction_evidence",
    "ordered_reconciliation_groups", "ordered_reconciliation_members", "ordered_reconciliation_allocations", "audit_logs"]
    .map(table => sqlite.prepare(`SELECT * FROM ${table} ORDER BY rowid`).all());
}

it("M02 rolls back cross-file Alipay overflow, returns 422, and recovers after corrected evidence", async () => {
  const { sqlite, databasePath, directory } = createTestLedger("billing-ordered-money-");
  const options = { databasePath, dataDirectory: directory };
  const initial = await previewImport([platformStatement("first", "45035996273704.96"), bankStatement()], options);
  expect(initial.canCommit).toBe(true);
  commitImport(initial.previewId, options);
  const before = businessState(sqlite);
  const initialReviews = listReviews("all", "ordered");
  expect(initialReviews).toHaveLength(1);
  expect(initialReviews[0].status).toBe("pending");

  // Each file has a safe total, but the shared timestamp creates an unsafe charge.
  const second = platformStatement("second", "45035996273704.97");
  const overflow = await previewImport([second], options);
  expect(overflow.canCommit).toBe(true);
  expect(overflow.files[0].totals).toEqual({ CNY: { incomeMinor: 0, expenseMinor: 4_503_599_627_370_497 } });
  expect(() => commitImport(overflow.previewId, options)).toThrow(/安全的整数分/);
  expect(businessState(sqlite)).toEqual(before);
  expect(recoverImport(overflow.previewId, databasePath)).toEqual({ state: "pending", preview: overflow });
  expect(listReviews("all", "ordered")).toEqual(initialReviews);

  const response = await commitRequest(new NextRequest("http://127.0.0.1:3000/api/imports/commit", {
    method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ previewId: overflow.previewId }),
  }));
  expect(response.status).toBe(422);
  expect(await response.json()).toEqual({ error: {
    code: "MONEY_OUT_OF_RANGE", message: "金额及汇总必须可表示为安全的整数分，请缩小金额范围后重试",
  } });
  expect(businessState(sqlite)).toEqual(before);
  expect(recoverImport(overflow.previewId, databasePath).state).toBe("pending");

  // Filesystem publication is immutable and intentionally survives transaction rollback.
  const originals = readdirSync(path.join(directory, "imports"));
  expect(originals).toHaveLength(3);
  expect(originals.filter(name => readFileSync(path.join(directory, "imports", name)).equals(second.data))).toHaveLength(1);

  const corrected = await previewImport([platformStatement("second", "45035996273704.95")], options);
  const result = commitImport(corrected.previewId, options);
  expect(result).toMatchObject({ insertedRows: 1, updatedRows: 0 });
  expect(commitImport(corrected.previewId, options)).toEqual(result);
  expect(listReviews("all", "ordered")).toHaveLength(1);
  expect(listReviews("all", "ordered")[0]).toMatchObject({ status: "auto_confirmed", ordered: {
    allocations: [expect.objectContaining({ allocatedMinor: 4_503_599_627_370_496 }), expect.objectContaining({ allocatedMinor: 4_503_599_627_370_495 })],
  } });
  expect(getStatistics().ledger).toMatchObject({ expenseMinor: 9_007_199_254_740_991, transactionCount: 2 });
  expect(getStatistics().reconciliation).toMatchObject({ coverage: 1, coverageMatchedCount: 2, coverageEligibleCount: 2 });
  const after = { reviews: listReviews("all", "ordered"), statistics: getStatistics() };
  runReconciliation(databasePath);
  expect({ reviews: listReviews("all", "ordered"), statistics: getStatistics() }).toEqual(after);
});

it("M02 rejects overflow during explicit rerun with existing evidence and no partial review changes", async () => {
  const { sqlite, databasePath, directory } = createTestLedger("billing-ordered-money-rerun-");
  const options = { databasePath, dataDirectory: directory };
  const preview = await previewImport([
    platformStatement("first", "45035996273704.96"), platformStatement("second", "45035996273704.95"), bankStatement(),
  ], options);
  commitImport(preview.previewId, options);
  // Simulate a historical ledger that predates the aggregate guard. Both row amounts remain safe.
  sqlite.prepare("UPDATE source_transactions SET amount_minor = ? WHERE external_id = 'synthetic-second'").run(4_503_599_627_370_497);
  const before = businessState(sqlite);
  expect(() => runReconciliation(databasePath)).toThrow(/安全的整数分/);
  expect(businessState(sqlite)).toEqual(before);
  const response = rerunRequest(new Request("http://127.0.0.1:3000/api/reconciliation/run", { method: "POST" }));
  expect(response.status).toBe(422);
  expect(await response.json()).toMatchObject({ error: { code: "MONEY_OUT_OF_RANGE" } });
  expect(businessState(sqlite)).toEqual(before);
});
