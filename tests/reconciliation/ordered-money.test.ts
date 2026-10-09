import { expect, it } from "vitest";
import { buildOrderedMatchGroups } from "@/domain/reconciliation/ordered-matcher";
import { orderedBank, orderedInput, orderedRow } from "./fixtures";

function simultaneousAlipay(secondMinor: number) {
  return orderedInput([
    orderedRow({ source: "alipay", accountId: 21, importFileId: 3, amountMinor: 4_503_599_627_370_496 }),
    orderedRow({ id: 2, source: "alipay", accountId: 21, importFileId: 3, rowNumber: 2, amountMinor: secondMinor }),
    orderedBank({ description: "支付宝-Synthetic merchant", amountMinor: 9_007_199_254_740_991 }),
  ]);
}

it("M02 rejects a simultaneous Alipay charge of exactly 9007199254740993 cents without mutating evidence", () => {
  const input = simultaneousAlipay(4_503_599_627_370_497);
  const before = structuredClone(input);
  // BigInt independently establishes the exact sum, beyond the supported Number range.
  expect(4_503_599_627_370_496n + 4_503_599_627_370_497n).toBe(9_007_199_254_740_993n);
  expect(() => buildOrderedMatchGroups(input)).toThrow(/安全的整数分/);
  expect(input).toEqual(before);
});

it("M02 keeps the adjacent safe Alipay charge and both exact allocations", () => {
  const [group] = buildOrderedMatchGroups(simultaneousAlipay(4_503_599_627_370_495));
  expect(group).toMatchObject({
    status: "auto_confirmed", evidence: {
      platformChargeCount: 1, platformEvidenceCount: 2,
      platformAmounts: [-9_007_199_254_740_991], bankAmounts: [-9_007_199_254_740_991],
    },
    allocations: [
      { platformTransactionId: 1, bankTransactionId: 101, allocatedMinor: 4_503_599_627_370_496, platformSequence: 0, bankSequence: 0 },
      { platformTransactionId: 2, bankTransactionId: 101, allocatedMinor: 4_503_599_627_370_495, platformSequence: 0, bankSequence: 0 },
    ],
  });
});

it("M02 rejects an unsafe simultaneous refund charge as well as an outgoing charge", () => {
  const input = simultaneousAlipay(4_503_599_627_370_497);
  input.transactions = input.transactions.map(row => ({ ...row, flowDirection: "in", status: "refunded" }));
  expect(() => buildOrderedMatchGroups(input)).toThrow(/安全的整数分/);
});

it.each([
  { occurredAt: "2026-02-03T10:00:00" },
  { accountId: 22 },
  { currency: "USD" },
  { flowDirection: "in" as const, status: "refunded" as const },
])("M02 does not aggregate independent Alipay charges separated by %j", (difference) => {
  const input = simultaneousAlipay(4_503_599_627_370_497);
  input.transactions[1] = { ...input.transactions[1], ...difference };
  input.accounts.push({ id: 22, source: "alipay" });
  const groups = buildOrderedMatchGroups(input);
  const amounts = groups.flatMap(group => group.evidence.platformAmounts);
  expect(amounts).toHaveLength(2);
  expect(amounts.map(Math.abs).sort()).toEqual([4_503_599_627_370_496, 4_503_599_627_370_497]);
  expect(amounts.every(Number.isSafeInteger)).toBe(true);
});
