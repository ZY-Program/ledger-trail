import assert from "node:assert/strict";
import path from "node:path";
import { existsSync } from "node:fs";
import { chromium } from "@playwright/test";
import JSZip from "jszip";
import { startServer } from "./lib/server.mjs";
import { extractRelease, inspectLog } from "./lib/extract.mjs";
import { verifyReleaseScenarios } from "./lib/release-scenarios.mjs";

const { cwd, sandbox, clean, members, digest } = await extractRelease();
const directory = path.join(sandbox, "synthetic");
const database = path.join(directory, "ledger.db");
const log = path.join(sandbox, "release.log");
let server;
let browser;
const launch = () => startServer({ cwd, directory, database, log, standalone: true, environment: { LEDGER_ALLOW_RESET: "1" } });
const synthetic = [
  "微信支付账单明细",
  "微信昵称：[验收用户]",
  "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注",
  "2026-02-03 10:20:30,商户消费,合成咖啡店,美式咖啡,支出,12.34,零钱,支付成功,wx-e2e-1,/,/",
].join("\r\n");
const pages = [["/", "资金全貌"], ["/import", "导入账单"], ["/reviews", "待复核"], ["/transactions", "流水"], ["/statistics", "收支与资金流向"], ["/settings", "账户与流水类别"]];

try {
  server = await launch();
  const req = (route, init = {}) => fetch(server.baseURL + route, init);
  const post = (route, body) => req(route, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
  const json = async (response, status = 200) => {
    assert.equal(response.status, status, `${response.url}: expected ${status}, actual ${response.status}`);
    return response.json();
  };
  assert.equal((await json(await req("/api/statistics"))).ledger.transactionCount, 0);
  const invalid = await json(await post("/api/imports/commit", { previewId: "no" }), 400);
  assert.equal(invalid.error.code, "VALIDATION_ERROR");
  const reset = await json(await post("/api/development/reset", { confirmation: "CLEAR_LEDGER" }), 403);
  assert.equal(reset.error.code, "RESET_DISABLED");
  const account = (await json(await post("/api/accounts", { name: "验收账户", kind: "asset" }), 201)).item;
  const patch = await json(await req("/api/accounts", { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ id: account.id, name: "验收账户改名" }) }));
  assert.equal(patch.item.name, "验收账户改名");
  assert.equal((await req(`/api/accounts?id=${account.id}`, { method: "DELETE" })).status, 204);
  const form = new FormData();
  form.append("files", new Blob([synthetic], { type: "text/csv" }), "acceptance.csv");
  const preview = await json(await req("/api/imports/preview", { method: "POST", body: form }));
  assert.equal(preview.canCommit, true);
  assert.equal(preview.files[0].sample[0].amountMinor, 1234);
  assert.equal((await json(await req("/api/statistics"))).ledger.transactionCount, 0);
  await server.stop();
  server = await launch();
  assert.equal((await json(await req(`/api/imports/preview?id=${preview.previewId}`))).state, "pending");
  const input = { previewId: preview.previewId };
  const first = await json(await post("/api/imports/commit", input), 201);
  assert.equal(first.insertedRows, 1);
  await server.stop();
  server = await launch();
  assert.deepEqual(await json(await post("/api/imports/commit", input), 201), first);
  assert.equal((await json(await req(`/api/imports/${first.batchId}`))).validRows, 1);
  await json(await post("/api/reconciliation/run", {}));
  const stats = await json(await req("/api/statistics"));
  assert.equal(stats.ledger.expenseMinor, 1234);
  assert.equal(stats.ledger.balanceMinor, -1234);
  assert.equal(stats.ledger.transactionCount, 1);
  const archive = await json(await req("/api/export?format=json"));
  assert.equal(archive.version, 3);
  assert.equal(archive.tables.raw_rows.length, 1);
  assert.equal(archive.tables.source_transactions.length, 1);
  assert.ok(!("import_workflows" in archive.tables));
  const response = await req("/api/export?format=csv");
  assert.equal(response.status, 200);
  const csv = await JSZip.loadAsync(await response.arrayBuffer(), { checkCRC32: true });
  assert.equal(Object.keys(csv.files).length, 7);
  assert.match(await csv.file("source_transactions.csv").async("string"), /合成咖啡店/);

  browser = await chromium.launch({ headless: true });
  const page = await browser.newPage({ baseURL: server.baseURL, viewport: { width: 1280, height: 820 } });
  const faults = [];
  page.on("pageerror", error => faults.push(error.message));
  page.on("response", r => { if (r.status() >= 400 && r.url().startsWith(server.baseURL) && !r.url().endsWith("favicon.ico")) faults.push(`${r.status()} ${new URL(r.url()).pathname}`); });
  for (const [route, heading] of pages) {
    const response = await page.goto(route, { waitUntil: "networkidle" });
    assert.equal(response.status(), 200, route);
    await page.getByRole("heading", { level: 1, name: heading, exact: true }).waitFor({ timeout: 10_000 });
    assert.equal(await page.locator(".side-nav a[aria-current=page]").count(), 1, `active route: ${route}`);
  }
  await page.goto("/import", { waitUntil: "networkidle" });
  await page.locator("input[type=file]").first().setInputFiles({ name: "ui.csv", mimeType: "text/csv", buffer: Buffer.from(synthetic.replace("wx-e2e-1", "wx-e2e-2").replace("12.34", "1.66")) });
  const uiRequest = page.waitForResponse(r => r.url().endsWith("/api/imports/preview") && r.request().method() === "POST");
  await page.getByRole("button", { name: "生成导入预览" }).click();
  const uiResponse = await uiRequest;
  if (!uiResponse.ok()) throw new Error(`Browser preview: ${uiResponse.status()} ${await uiResponse.text()}`);
  await page.getByRole("heading", { name: "导入预览", exact: true }).waitFor();
  await page.reload({ waitUntil: "networkidle" });
  await page.getByRole("button", { name: "确认并导入" }).click({ timeout: 10_000 });
  await page.getByRole("heading", { name: /账单已保存/ }).waitFor({ timeout: 10_000 });
  await page.goto("/transactions", { waitUntil: "networkidle" });
  await page.getByText("合成咖啡店").first().waitFor();
  assert.equal((await json(await req("/api/statistics"))).ledger.expenseMinor, 1400);
  assert.deepEqual(faults, []);
  assert.ok(existsSync(database));
  const continuousWriteScenarios = await verifyReleaseScenarios({ cwd, sandbox, browser });
  console.log(JSON.stringify({ verified: "extracted release", digest, members, pages: pages.length, restarts: 2, syntheticTransactions: 2, continuousWriteScenarios, jsonVersion: archive.version, csvFiles: Object.keys(csv.files).length }));
} catch (error) { inspectLog(log); throw error; }
finally { try { await browser?.close(); } finally { await server?.stop(); clean(); } }
