import { existsSync } from "node:fs";
import path from "node:path";
import { afterEach, expect, it } from "vitest";
import { commitImport, previewImport } from "@/application/imports/import";
import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";
import { syntheticWechat } from "./fixtures/wechat";

afterEach(cleanupTestLedgers);

function statement(first: string, second: string) {
  const lines = syntheticWechat.split("\r\n");
  const row = lines[3];
  return Buffer.from([...lines.slice(0, 3), row.replace("12.34", first),
    row.replace("12.34", second).replace("wx-recovery-1", "wx-recovery-2")].join("\r\n"));
}

it("M02 blocks an unsafe statement total before original publication or business writes", async () => {
  const { sqlite, databasePath, directory } = createTestLedger("billing-import-money-");
  const preview = await previewImport([{ name: "synthetic-money.csv", data: statement("45035996273704.96", "45035996273704.97") }], { databasePath });
  expect(preview.canCommit).toBe(false);
  expect(preview.files[0]).toMatchObject({ totals: {}, issues: [{ severity: "error", message: expect.stringMatching(/安全的整数分/) }] });
  expect(() => commitImport(preview.previewId, { databasePath, dataDirectory: directory })).toThrow(/阻断性错误/);
  expect(sqlite.prepare("SELECT count(*) AS n FROM source_transactions").get()).toEqual({ n: 0 });
  expect(existsSync(path.join(directory, "imports"))).toBe(false);
});

it("M02 preserves a safe statement total at the integer-cent boundary", async () => {
  const { databasePath } = createTestLedger("billing-import-money-safe-");
  const preview = await previewImport([{ name: "synthetic-safe.csv", data: statement("45035996273704.96", "45035996273704.95") }], { databasePath });
  expect(preview.canCommit).toBe(true);
  expect(preview.files[0].totals).toEqual({ CNY: { incomeMinor: 0, expenseMinor: 9_007_199_254_740_991 } });
});
