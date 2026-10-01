import { afterEach, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { reviewQueue } from "@/application/reviews/queue";
import { previewImport, commitImport } from "@/application/imports/import";
import { GET } from "@/app/api/reviews/route";
import type { ReviewItem } from "@/domain/ledger/contracts";
import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";

afterEach(cleanupTestLedgers);

const item = (amounts: number[]): ReviewItem => ({
  id: 1, status: "pending", reviewKind: "ordered",
  ordered: { bankAccount: "合成银行", date: "2026-02-03", currency: "CNY", completeProposal: false,
    platform: amounts.map((amountMinor, index) => ({ id: index + 1, amountMinor, flowDirection: index ? "in" : "out" } as ReviewItem["ordered"]["platform"][number])),
    bank: [], allocations: [],
    summary: { platformChargeCount: 1, platformEvidenceCount: 2, bankRecordCount: 0, matchedChargeCount: 0, platformAmounts: [-1000, 200], bankAmounts: [] } }
});

it("Q02 supplies gross evidence totals without changing the signed matching summary", () => {
  const original = item([1000, 200]);
  const result = reviewQueue([original]);
  expect(result[0].amountMinor).toBe(1200);
  expect(result[0].ordered.summary.platformAmounts).toEqual([-1000, 200]);
  expect(original).not.toHaveProperty("amountMinor");
});

it("Q02 uses the selected platform amount for a pair instead of summing candidate evidence", () => {
  const original = item([1000, 200]);
  original.reviewKind = "flow_pair";
  original.flowPair = { amountMinor: 10000 } as NonNullable<ReviewItem["flowPair"]>;
  expect(reviewQueue([original])[0].amountMinor).toBe(10000);
});

it("Q02 refuses a rounded review total", () => {
  expect(() => reviewQueue([item([4503599627370496, 4503599627370497])])).toThrow(/安全|金额/);
});

it("Q02 preserves the largest safe queue total and an empty group's zero", () => {
  expect(reviewQueue([item([4503599627370496, 4503599627370495]), item([])]).map(row => row.amountMinor))
    .toEqual([9007199254740991, 0]);
});

it("Q02 validates pair amounts as integer cents", () => {
  const original = item([]);
  original.flowPair = { amountMinor: Number.NaN } as NonNullable<ReviewItem["flowPair"]>;
  expect(() => reviewQueue([original])).toThrow(/安全|金额/);
});

it("Q02 serves the queue amount after real import while preserving the default API contract", async () => {
  createTestLedger("billing-review-queue-");
  const data = Buffer.from([
    "支付宝交易记录明细", "支付宝账号：synthetic-queue",
    "交易时间,交易分类,收/支,金额,交易状态,交易订单号,收/付款方式",
    "2026-02-03 10:20:30,消费,支出,10.00,支付成功,synthetic-queue-one,建设银行储蓄卡(1234)",
  ].join("\r\n"));
  const bank = Buffer.from([
    "中国建设银行个人活期账户全部交易明细", "卡号/账号：1234",
    "摘要,交易日期,交易金额,对方账号与户名,账户余额,交易地点/附言",
    "消费,20260203,-10.00,支付宝,20.00,支付宝",
  ].join("\r\n"));
  const preview = await previewImport([
    { name: "synthetic-queue.csv", data }, { name: "synthetic-bank.csv", data: bank },
  ]);
  expect(preview.canCommit).toBe(true);
  commitImport(preview.previewId);
  const get = (query: string) => GET(new NextRequest(`http://127.0.0.1:3000/api/reviews?${query}`));
  const original = await get("status=all").json();
  const response = get("status=all&view=queue");
  expect(response.status).toBe(200);
  const queue = await response.json();
  expect(queue.items).toHaveLength(1);
  expect(queue.items[0].amountMinor).toBe(1000);
  const { amountMinor: _amount, ...unchanged } = queue.items[0];
  expect(unchanged).toEqual(original.items[0]);
  expect(original.items[0]).not.toHaveProperty("amountMinor");
  expect(get("view=unknown").status).toBe(400);
});
