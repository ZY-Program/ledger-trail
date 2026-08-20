import { describe, expect, it } from "vitest";
import {
  bankPaymentChannel, buildOrderedMatchGroups, inferStatementOrientation, isBankQueueFlow,
  isEligibleOrderedPlatformFlow, linkedAlipayOriginalIds,
} from "@/domain/reconciliation/ordered-matcher";
import type { OrderedMatchTransaction } from "@/domain/reconciliation/ordered-matcher";
import { orderedBank, orderedInput, orderedRow } from "./fixtures";

describe("ordered daily matching", () => {
  it("pairs signed charges in bank statement row order with explicit allocations", () => {
    const input = orderedInput([
      orderedBank({ id: 102, rowNumber: 2, amountMinor: 3_400 }),
      orderedRow({ id: 2, rowNumber: 2, occurredAt: "2026-02-03T10:00:00", amountMinor: 3_400 }),
      orderedBank(), orderedRow(),
    ]);
    const before = JSON.stringify(input);
    const groups = buildOrderedMatchGroups(input);
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({
      groupKey: "ordered:10:wechat:2026-02-03:CNY", bankAccountId: 10, platformSource: "wechat",
      date: "2026-02-03", currency: "CNY", status: "auto_confirmed", orientation: "ascending",
      platformTransactionIds: [1, 2], bankTransactionIds: [101, 102],
      evidence: { platformChargeCount: 2, platformEvidenceCount: 2, bankRecordCount: 2, matchedChargeCount: 2,
        platformAmounts: [-1_200, -3_400], bankAmounts: [-1_200, -3_400] },
    });
    expect(groups[0].allocations).toEqual([
      { platformTransactionId: 1, bankTransactionId: 101, allocatedMinor: 1_200, platformSequence: 0, bankSequence: 0 },
      { platformTransactionId: 2, bankTransactionId: 102, allocatedMinor: 3_400, platformSequence: 1, bankSequence: 1 },
    ]);
    expect(groups[0].issueCode).toBeUndefined();
    expect(JSON.stringify(input)).toBe(before);
  });

  it("uses descending ICBC statement order when only a single day is present", () => {
    const groups = buildOrderedMatchGroups(orderedInput([
      orderedRow({ paymentMethod: "ICBC(9876)" }),
      orderedRow({ id: 2, occurredAt: "2026-02-03T10:00:00", amountMinor: 3_400, paymentMethod: "ICBC(9876)" }),
      orderedBank({ id: 101, accountId: 11, source: "icbc_debit", importFileId: 4, rowNumber: 2 }),
      orderedBank({ id: 102, accountId: 11, source: "icbc_debit", importFileId: 4, rowNumber: 1, amountMinor: 3_400 }),
    ]));
    expect(groups[0]).toMatchObject({ status: "auto_confirmed", orientation: "descending",
      platformTransactionIds: [2, 1], bankTransactionIds: [102, 101],
      evidence: { platformAmounts: [-3_400, -1_200], bankAmounts: [-3_400, -1_200] } });
    expect(groups[0].allocations.map((allocation) => [allocation.platformTransactionId, allocation.bankTransactionId]))
      .toEqual([[2, 102], [1, 101]]);
  });

  it("combines simultaneous Alipay evidence into one bank charge, retaining each allocation", () => {
    const groups = buildOrderedMatchGroups(orderedInput([
      orderedRow({ source: "alipay", accountId: 21, importFileId: 3, amountMinor: 4_500 }),
      orderedRow({ id: 2, source: "alipay", accountId: 21, importFileId: 3, rowNumber: 2, amountMinor: 5_500 }),
      orderedBank({ description: "支付宝-Synthetic merchant", amountMinor: 10_000 }),
    ]));
    expect(groups[0]).toMatchObject({ status: "auto_confirmed", platformSource: "alipay",
      evidence: { platformChargeCount: 1, platformEvidenceCount: 2, bankRecordCount: 1, matchedChargeCount: 1,
        platformAmounts: [-10_000], bankAmounts: [-10_000] } });
    expect(groups[0].allocations).toEqual([
      { platformTransactionId: 1, bankTransactionId: 101, allocatedMinor: 4_500, platformSequence: 0, bankSequence: 0 },
      { platformTransactionId: 2, bankTransactionId: 101, allocatedMinor: 5_500, platformSequence: 0, bankSequence: 0 },
    ]);
  });

  it("does not merge WeChat purchases simply because their total equals one bank amount", () => {
    const groups = buildOrderedMatchGroups(orderedInput([
      orderedRow({ amountMinor: 4_500 }), orderedRow({ id: 2, amountMinor: 5_500 }), orderedBank({ amountMinor: 10_000 }),
    ]));
    expect(groups[0]).toMatchObject({ status: "pending", issueCode: "sequence_mismatch",
      evidence: { platformChargeCount: 2, platformAmounts: [-4_500, -5_500], bankAmounts: [-10_000] } });
    expect(groups[0].allocations).toEqual([]);
  });

  it("matches a refund as a positive amount rather than a second outgoing charge", () => {
    const groups = buildOrderedMatchGroups(orderedInput([
      orderedRow(), orderedRow({ id: 2, occurredAt: "2026-02-03T10:00:00", flowDirection: "in", status: "refunded" }),
      orderedBank(), orderedBank({ id: 102, rowNumber: 2, flowDirection: "in", statementType: "退款" }),
    ]));
    expect(groups[0]).toMatchObject({ status: "auto_confirmed",
      evidence: { platformAmounts: [-1_200, 1_200], bankAmounts: [-1_200, 1_200] } });
  });

  it("reports order conflict instead of searching by equal amounts elsewhere in the day", () => {
    const groups = buildOrderedMatchGroups(orderedInput([
      orderedRow(), orderedRow({ id: 2, occurredAt: "2026-02-03T10:00:00", amountMinor: 3_400 }),
      orderedBank({ amountMinor: 3_400 }), orderedBank({ id: 102, rowNumber: 2 }),
    ]));
    expect(groups[0]).toMatchObject({ status: "pending", issueCode: "order_conflict",
      failurePlatformSequence: 0, failureBankSequence: 0, evidence: { matchedChargeCount: 0 } });
    expect(groups[0].allocations).toEqual([]);
  });

  it("retains only the matched prefix when the remaining amounts differ", () => {
    const groups = buildOrderedMatchGroups(orderedInput([
      orderedRow(), orderedRow({ id: 2, occurredAt: "2026-02-03T10:00:00", amountMinor: 3_400 }),
      orderedBank(), orderedBank({ id: 102, rowNumber: 2, amountMinor: 9_900 }),
    ]));
    expect(groups[0]).toMatchObject({ status: "pending", issueCode: "sequence_mismatch",
      failurePlatformSequence: 1, failureBankSequence: 1, evidence: { matchedChargeCount: 1 } });
    expect(groups[0].allocations).toEqual([
      { platformTransactionId: 1, bankTransactionId: 101, allocatedMinor: 1_200, platformSequence: 0, bankSequence: 0 },
    ]);
  });

  it("distinguishes a missing bank record from an extra bank record", () => {
    const missing = buildOrderedMatchGroups(orderedInput([
      orderedRow(), orderedRow({ id: 2, occurredAt: "2026-02-03T10:00:00", amountMinor: 3_400 }), orderedBank(),
    ]));
    expect(missing[0]).toMatchObject({ status: "pending", issueCode: "missing_bank_record", failureBankSequence: 1 });
    const extra = buildOrderedMatchGroups(orderedInput([
      orderedRow(), orderedBank(), orderedBank({ id: 102, rowNumber: 2, amountMinor: 3_400 }),
    ]));
    expect(extra[0]).toMatchObject({ status: "pending", issueCode: "bank_only_record", failurePlatformSequence: 1 });
    expect(buildOrderedMatchGroups(orderedInput([orderedBank()]))).toEqual([]);
  });

  it("does not create a platform review outside imported bank date coverage", () => {
    const input = orderedInput([orderedRow(), orderedBank()]);
    input.importFiles = input.importFiles.map((file) => file.accountId === 10 ? { ...file, dateFrom: "2026-02-04" } : file);
    expect(buildOrderedMatchGroups(input)).toEqual([]);
  });

  it.each([
    { currency: "USD" }, { occurredAt: "2026-02-04T09:00:00" }, { amountMinor: 0 },
    { status: "failed" as const }, { statementType: "零钱通", description: "财付通-微信支付-零钱通" },
  ])("does not treat ineligible bank evidence as a matching purchase %j", (override) => {
    const groups = buildOrderedMatchGroups(orderedInput([orderedRow(), orderedBank(override)]));
    expect(groups[0]).toMatchObject({ status: "pending", issueCode: "missing_bank_record", bankTransactionIds: [] });
  });

  it.each(["confirmed", "rejected", "ignored"] as const)("does not reopen platform rows reviewed as %s", (reviewStatus) => {
    expect(buildOrderedMatchGroups(orderedInput([orderedRow({ reviewStatus }), orderedBank()]))).toEqual([]);
  });

  it.each(["CCB(1234), CCB(5678)", "CCB(1234)+零钱"])("requires manual review for ambiguous funding %s", (paymentMethod) => {
    const groups = buildOrderedMatchGroups(orderedInput([orderedRow({ paymentMethod }), orderedBank()]));
    expect(groups).toHaveLength(1);
    expect(groups[0]).toMatchObject({ groupKey: "ambiguous_funding:1", status: "pending",
      issueCode: "ambiguous_funding", platformTransactionIds: [1], bankTransactionIds: [], allocations: [] });
  });

  it("does not choose one of two imported accounts with the same institution and card suffix", () => {
    const input = orderedInput([orderedRow(), orderedBank()]);
    input.accounts = [...input.accounts, { id: 12, source: "ccb_debit", accountHint: "Another synthetic CCB 1234" }];
    expect(buildOrderedMatchGroups(input)[0]).toMatchObject({ groupKey: "ambiguous_bank_account:1",
      status: "pending", issueCode: "ambiguous_bank_account", allocations: [] });
  });

  it("does not invent an order across simultaneous purchases from distinct platform accounts", () => {
    const groups = buildOrderedMatchGroups(orderedInput([
      orderedRow(), orderedRow({ id: 2, accountId: 22 }), orderedBank(), orderedBank({ id: 102, rowNumber: 2 }),
    ]));
    expect(groups[0]).toMatchObject({ status: "pending", issueCode: "order_conflict", failurePlatformSequence: 0 });
  });
});

describe("ordered evidence helpers", () => {
  it("infers orientation from dates within a file and never compares separate file boundaries", () => {
    const ascending = [orderedBank({ occurredAt: "2026-02-02T12:00:00" }), orderedBank({ id: 102, rowNumber: 2 })];
    expect(inferStatementOrientation(ascending, "icbc_debit")).toBe("ascending");
    expect(inferStatementOrientation([...ascending].reverse(), "icbc_debit")).toBe("ascending");
    const descending = [orderedBank(), orderedBank({ id: 102, rowNumber: 2, occurredAt: "2026-02-02T12:00:00" })];
    expect(inferStatementOrientation(descending, "ccb_debit")).toBe("descending");
    const unrelated = [orderedBank({ occurredAt: "2026-02-02T12:00:00" }), orderedBank({ id: 102, importFileId: 4 })];
    expect(inferStatementOrientation(unrelated, "icbc_debit")).toBe("descending");
  });

  it("requires the CCB WeChat payment channel rather than a generic WeChat mention", () => {
    expect(bankPaymentChannel(orderedBank())).toBe("wechat");
    expect(bankPaymentChannel(orderedBank({ description: "微信其他业务" }))).toBeUndefined();
    expect(bankPaymentChannel(orderedBank({ description: "支付宝-Synthetic merchant" }))).toBe("alipay");
    expect(isBankQueueFlow(orderedBank({ flowDirection: "in" }), "wechat")).toBe(false);
    expect(isBankQueueFlow(orderedBank({ flowDirection: "in", statementType: "退货" }), "wechat")).toBe(true);
  });

  it("admits a uniquely linked closed Alipay original and its signed refund", () => {
    const original = orderedRow({ source: "alipay", accountId: 21, importFileId: 3, status: "closed", externalId: "synthetic-order" });
    const refund = orderedRow({ id: 2, source: "alipay", accountId: 21, importFileId: 3, rowNumber: 2,
      occurredAt: "2026-02-03T10:00:00", flowDirection: "in", status: "refunded", externalId: "synthetic-order_refund-1" });
    const linked = linkedAlipayOriginalIds([original, refund]);
    expect([...linked]).toEqual([1]);
    expect(isEligibleOrderedPlatformFlow(original, linked)).toBe(true);
    expect(isEligibleOrderedPlatformFlow(original, new Set())).toBe(false);
    const groups = buildOrderedMatchGroups(orderedInput([original, refund,
      orderedBank({ description: "支付宝-Synthetic merchant" }),
      orderedBank({ id: 102, rowNumber: 2, flowDirection: "in", statementType: "退款", description: "支付宝-Synthetic refund" }),
    ]));
    expect(groups[0]).toMatchObject({ status: "auto_confirmed", platformTransactionIds: [1, 2],
      evidence: { platformAmounts: [-1_200, 1_200], bankAmounts: [-1_200, 1_200] } });
  });

  it("does not link a refund across account, currency, time or ambiguous original evidence", () => {
    const original = orderedRow({ source: "alipay", accountId: 21, externalId: "synthetic-order" });
    const refund = orderedRow({ id: 2, source: "alipay", accountId: 21, occurredAt: "2026-02-03T10:00:00",
      flowDirection: "in", status: "refunded", externalId: "synthetic-order_refund-1" });
    const counterexamples: Partial<OrderedMatchTransaction>[] = [
      { accountId: 22 }, { currency: "USD" }, { occurredAt: "2026-02-03T08:00:00" },
    ];
    for (const override of counterexamples) expect([...linkedAlipayOriginalIds([original, { ...refund, ...override }])]).toEqual([]);
    expect([...linkedAlipayOriginalIds([original, { ...original, id: 3 }, refund])]).toEqual([]);
  });
});
