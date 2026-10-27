import assert from "node:assert/strict";
import path from "node:path";
import { startServer } from "./server.mjs";

const wechatHeader = "交易时间,交易类型,交易对方,商品,收/支,金额(元),支付方式,当前状态,交易单号,商户单号,备注";
const bankHeader = "摘要,交易日期,交易金额,对方账号与户名,账户余额,交易地点/附言";
const bankStatement = rows => [
  "中国建设银行个人活期账户全部交易明细", "卡号/账号：1234", bankHeader, ...rows,
].join("\r\n");
const purchase = index => [
  "支付宝交易记录明细", "支付宝账号：synthetic-release",
  "交易时间,交易分类,收/支,金额,交易状态,交易订单号,收/付款方式",
  `2026-02-03 10:20:0${index},消费,支出,${index}.00,支付成功,release-order-${index},建设银行储蓄卡(1234)`,
].join("\r\n");
const debit = (index, copies = 1) => bankStatement(Array.from({ length: copies }, (_, row) =>
  `消费,20260203,-${index}.00,支付宝,${20 - index - row}.00,支付宝`));
const withdrawal = (id, amount) => [
  "微信支付账单明细", "微信昵称：[发布验收]", wechatHeader,
  `2026-02-03 10:20:30,零钱提现,银行,提现到银行卡,不计收支,${amount},建设银行储蓄卡(1234),支付成功,${id},/,/`,
].join("\r\n");
const deposits = (...amounts) => bankStatement(amounts.map(amount =>
  `提现,20260203,${amount},微信,300.00,提现`));

function client(request) {
  const json = async (route, init = {}, status = 200) => {
    const response = await request(route, init);
    const body = await response.json();
    assert.equal(response.status, status, `${route}: ${JSON.stringify(body)}`);
    return body;
  };
  const post = (route, body, status = 200) => json(route, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  }, status);
  return {
    json, post,
    reviews: async (kind, status = "all") => (await json(`/api/reviews?kind=${kind}&status=${status}`)).items,
    import: async (...statements) => {
      const form = new FormData();
      statements.forEach((text, index) => form.append("files", new Blob([text], { type: "text/csv" }), `synthetic-${index}.csv`));
      const preview = await json("/api/imports/preview", { method: "POST", body: form });
      assert.equal(preview.canCommit, true, "synthetic statement can be committed");
      return post("/api/imports/commit", { previewId: preview.previewId }, 201);
    },
    confirm: (group, candidateBankTransactionId) => post(`/api/reviews/${group.id}/decision`, {
      action: "confirm", reviewKind: group.reviewKind,
      ...(candidateBankTransactionId === undefined ? {} : { candidateBankTransactionId }),
    }),
  };
}

export const releaseScenarios = [
  {
    id: "M02",
    async run(request) {
      const api = client(request);
      const expense = (id, amount) => [
        "微信支付账单明细", "微信昵称：[发布验收]", wechatHeader,
        `2026-02-03 10:20:30,商户消费,合成商户,合成商品,支出,${amount},零钱,支付成功,${id},/,/`,
      ].join("\r\n");
      await api.import(expense("large-first", "45035996273704.96"));
      assert.equal((await api.json("/api/statistics")).ledger.expenseMinor, 4503599627370496);
      await api.import(expense("large-second", "45035996273704.97"));
      // 4,503,599,627,370,496 + 4,503,599,627,370,497 = 9,007,199,254,740,993 cents.
      const overflow = await api.json("/api/statistics", {}, 422);
      assert.equal(overflow.error.code, "MONEY_OUT_OF_RANGE");
      const rows = await api.json("/api/transactions");
      assert.deepEqual(rows.items.map(row => row.amountMinor).sort((a, b) => a - b),
        [4503599627370496, 4503599627370497]);
    },
  },
  {
    id: "D01",
    async run(request) {
      const { default: ExcelJS } = await import("exceljs");
      const workbook = new ExcelJS.Workbook();
      workbook.addWorksheet("合成信用卡账单").addRows([
        ["明细查询文件下载"], ["卡号：4000000000004412"],
        ["交易日期", "记账日期", "摘要", "交易场所", "记账币种", "交易币种", "记账金额(收入)",
          "记账金额(支出)", "交易金额(收入)", "交易金额(支出)", "对方户名"],
        ["20240203", "20240204", "消费", "合成场所", "美元", "人民币", "-",
          { formula: "10+1.2", result: 11.2 }, "-", "78.34", "合成商户"],
      ]);
      workbook.addWorksheet("忽略的工作表").addRow(["非账单"]);
      const form = new FormData();
      form.append("files", new Blob([await workbook.xlsx.writeBuffer()], {
        type: "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      }), "synthetic-visa.xlsx");
      const api = client(request);
      const preview = await api.json("/api/imports/preview", { method: "POST", body: form });
      assert.equal(preview.canCommit, true);
      assert.equal(preview.files[0].source, "icbc_credit_visa");
      assert.equal(preview.files[0].sample[0].amountMinor, 1120);
      await api.post("/api/imports/commit", { previewId: preview.previewId }, 201);
      const { ledger } = await api.json("/api/statistics?currency=USD");
      assert.equal(ledger.expenseMinor, 1120);
      assert.equal(ledger.transactionCount, 1);
    },
  },
  {
    id: "U01",
    async run(request) {
      const api = client(request);
      const platform = [
        "微信支付账单明细", "微信昵称：[发布验收]", wechatHeader,
        "2026-02-03 10:20:30,零钱提现,银行,提现到银行卡,不计收支,100.00,建设银行储蓄卡(1234),支付成功,release-out,/,/",
        "2026-02-03 10:21:30,零钱充值,银行,充值,不计收支,12.00,建设银行储蓄卡(1234),支付成功,release-in,/,/",
        "2026-02-03 10:22:30,转入零钱通-来自银行卡,银行,零钱通,不计收支,34.00,建设银行储蓄卡(1234),支付成功,release-save,/,/",
      ].join("\r\n");
      await api.import(platform, bankStatement([
        "提现,20260203,99.90,微信,300.00,提现", "提现,20260203,100.00,微信,400.00,提现",
        "充值,20260203,-12.00,微信,388.00,充值", "充值,20260203,-12.00,微信支付,376.00,第二次充值",
        "消费,20260203,-34.00,微信,342.00,零钱通", "消费,20260203,-34.00,微信支付,308.00,零钱通第二次转入",
      ]));
      const queue = await api.json("/api/reviews?view=queue&status=pending&kind=all");
      const pairs = queue.items.filter(item => item.flowPair);
      assert.deepEqual(pairs.map(item => item.flowPair.flowKind).sort(), ["investment_in", "recharge", "withdrawal"]);
      for (const [kind, cents] of [["withdrawal", 10000], ["recharge", 1200], ["investment_in", 3400]]) {
        const item = pairs.find(row => row.flowPair.flowKind === kind);
        assert.equal(item.amountMinor, cents);
        assert.equal(item.flowPair.candidates.length, 2);
        assert.equal(item.flowPair.issueCode, "ambiguous_candidates");
        assert.match(item.flowPair.issueMessage, /2 条.*选择/);
      }
    },
    async checkPage(page) {
      const list = page.getByRole("complementary", { name: "复核记录列表" });
      for (const [amount, message] of [["100.00", "银行到账"], ["12.00", "银行扣款"], ["34.00", "银行流水"]]) {
        await list.getByRole("button").filter({ hasText: amount }).click({ timeout: 10000 });
        await page.getByText(new RegExp("2 条" + message + ".*选择")).first().waitFor({ timeout: 10000 });
        assert.doesNotMatch(await page.locator("body").innerText(), /[?？]{2}/);
      }
    },
  },
  {
    id: "R03",
    async run(request) {
      const api = client(request);
      await api.import(purchase(1), debit(1));
      const initial = await api.reviews("ordered");
      assert.equal(initial.length, 1);
      await api.confirm(initial[0]);
      const [confirmed] = await api.reviews("ordered");
      await api.import(purchase(2), debit(2));
      for (let pass = 0; pass < 3; pass += 1) {
        const groups = await api.reviews("ordered");
        assert.equal(groups.length, 2, "new evidence has a separate ordered group");
        assert.deepEqual(groups.find(group => group.id === confirmed.id), confirmed, "manual decision remains traceable");
        const stats = await api.json("/api/statistics");
        // Independent arithmetic from the two synthetic purchases of 1 and 2 yuan.
        assert.equal(stats.ledger.transactionCount, 2);
        assert.equal(stats.ledger.expenseMinor, 300);
        assert.equal(stats.reconciliation.coverage, 1);
        assert.equal(stats.reconciliation.coverageMatchedCount, 2);
        assert.equal(stats.reconciliation.coverageEligibleCount, 2);
        assert.deepEqual(await api.reviews("ordered", "pending"), []);
        await api.post("/api/reconciliation/run", {});
      }
    },
  },
  {
    id: "R03-ambiguous",
    async run(request) {
      const api = client(request);
      await api.import(purchase(1), debit(1));
      await api.confirm((await api.reviews("ordered"))[0]);
      const [confirmed] = await api.reviews("ordered");
      await api.import(purchase(2), debit(2, 2));
      for (let pass = 0; pass < 2; pass += 1) {
        const pending = await api.reviews("ordered", "pending");
        assert.equal(pending.length, 1, "additional ambiguous evidence requires review");
        assert.deepEqual(pending[0].ordered.platform.map(row => row.amountMinor), [200]);
        assert.deepEqual(pending[0].ordered.bank.map(row => row.amountMinor), [200, 200]);
        assert.ok(pending[0].ordered.allocations.every(allocation =>
          allocation.platformTransactionId !== confirmed.ordered.platform[0].id &&
          allocation.bankTransactionId !== confirmed.ordered.bank[0].id));
        assert.deepEqual((await api.reviews("ordered")).find(group => group.id === confirmed.id), confirmed);
        await api.post("/api/reconciliation/run", {});
      }
    },
  },
  {
    id: "R04-ordered",
    async run(request) {
      const api = client(request);
      const imported = await api.import(purchase(1), debit(1));
      const id = imported.fileResults[1].accountId;
      const [matched] = await api.reviews("ordered");
      assert.equal(matched.status, "auto_confirmed");
      assert.equal(matched.ordered.allocations.length, 1);
      for (const isArchived of [true, true, false]) {
        await api.json("/api/accounts", {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id, isArchived }),
        });
        await api.post("/api/reconciliation/run", {});
        const stats = await api.json("/api/statistics");
        assert.equal(stats.ledger.expenseMinor, 100, "the bank debit is evidence for the same purchase");
        assert.equal(stats.ledger.transactionCount, 1);
        assert.equal(stats.reconciliation.coverage, 1);
        const groups = await api.reviews("ordered");
        assert.equal(groups.length, 1);
        assert.equal(groups[0].status, "auto_confirmed");
        assert.deepEqual(groups[0].ordered.allocations, matched.ordered.allocations);
      }
    },
  },
  {
    id: "R04",
    async run(request) {
      const api = client(request);
      const imported = await api.import(withdrawal("release-archive", "100.00"), deposits("100.00"));
      const bankAccountId = imported.fileResults[1].accountId;
      assert.ok(Number.isSafeInteger(bankAccountId));
      await api.confirm((await api.reviews("flow_pair"))[0]);
      const [confirmed] = await api.reviews("flow_pair");
      for (const isArchived of [true, true, false]) {
        await api.json("/api/accounts", {
          method: "PATCH", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: bankAccountId, isArchived }),
        });
        await api.post("/api/reconciliation/run", {});
        const stats = await api.json("/api/statistics");
        assert.equal(stats.ledger.expenseMinor, 0, "withdrawal remains an internal movement after archival");
        assert.equal(stats.ledger.incomeMinor, 0);
        assert.equal(stats.ledger.transactionCount, 1);
        const transactions = await api.json("/api/transactions");
        assert.equal(transactions.total, 1);
        assert.equal(transactions.pairedCount, 1);
        assert.equal(transactions.items[0].flowDisplay, "withdrawal");
        assert.equal(transactions.items[0].bankCounterpart.flowDisplay, "withdrawal");
        assert.deepEqual((await api.reviews("flow_pair")).find(group => group.id === confirmed.id), confirmed);
      }
    },
  },
  {
    id: "R05",
    async run(request) {
      const api = client(request);
      await api.import(withdrawal("release-original", "100.00"), deposits("99.90", "100.00"));
      const [original] = await api.reviews("flow_pair", "pending");
      assert.ok(original, "two candidate deposits require review");
      const selected = original.flowPair.candidates.find(candidate => candidate.amountMinor === 9990);
      assert.ok(selected, "the 99.90 yuan deposit is available for explicit selection");
      await api.confirm(original, selected.id);
      const confirmed = (await api.reviews("flow_pair")).find(group => group.id === original.id);
      await api.import(withdrawal("release-later", "99.90"));
      for (let pass = 0; pass < 3; pass += 1) {
        const groups = await api.reviews("flow_pair");
        assert.equal(groups.length, 2);
        assert.deepEqual(groups.find(group => group.id === confirmed.id), confirmed, "the original claim remains unchanged");
        const later = groups.find(group => group.id !== confirmed.id);
        assert.equal(later.status, "pending");
        assert.equal(later.flowPair.issueCode, "shared_candidate");
        assert.deepEqual(later.ordered.allocations, []);
        const conflict = await api.post(`/api/reviews/${later.id}/decision`, {
          action: "confirm", reviewKind: "flow_pair", candidateBankTransactionId: selected.id,
        }, 409);
        assert.equal(conflict.error.code, "FLOW_PAIR_CANDIDATE_USED");
        const after = await api.reviews("flow_pair");
        assert.deepEqual(after, groups, "rejected reuse has no mutation");
        assert.equal(after.filter(group => group.status === "confirmed").length, 1);
        await api.post("/api/reconciliation/run", {});
      }
    },
  },
];

export async function verifyReleaseScenarios({ cwd, sandbox, browser }) {
  const verified = [];
  for (const scenario of releaseScenarios) {
    const directory = path.join(sandbox, `synthetic-${scenario.id}`);
    const server = await startServer({ cwd, directory, database: path.join(directory, "ledger.db"),
      log: path.join(sandbox, `synthetic-${scenario.id}.log`), standalone: true });
    try {
      await scenario.run((route, init) => fetch(server.baseURL + route, init));
      if (scenario.checkPage) {
        const page = await browser.newPage({ baseURL: server.baseURL });
        try {
          await page.goto("/reviews");
          await scenario.checkPage(page);
        } finally { await page.close(); }
      }
      verified.push(scenario.id);
    } catch (error) {
      throw new Error(`Extracted release scenario ${scenario.id} failed`, { cause: error });
    } finally { await server.stop(); }
  }
  return verified;
}
