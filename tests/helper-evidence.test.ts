import { describe, expect, it } from "vitest";

import type { ParsedTransaction } from "@/domain/ledger/contracts";

import { semanticFingerprint } from "@/infrastructure/statements/helpers";

const base = {
  source: "wechat",
  sourceLabel: "WeChat",
  accountHint: "wallet",
  externalId: "external-1",
  merchantOrderId: "merchant-1",
  occurredAt: "2026-02-03T10:20:30",
  postedAt: undefined,
  flowDirection: "out",
  status: "settled",
  statementType: "merchant",
  counterparty: "merchant",
  description: "item",
  amountMinor: 1880,
  currency: "CNY",
  paymentMethod: "CCB 1234",
  note: "note",
  raw: {},
  rowNumber: 1,
  rowHash: "row",
} satisfies ParsedTransaction;

describe("semantic evidence fingerprint", () => {
  it("changes when matching evidence changes", () => {
    const original = semanticFingerprint(base);
    expect(semanticFingerprint({ ...base, paymentMethod: "Wallet" })).not.toBe(original);
    expect(semanticFingerprint({ ...base, description: "corrected item" })).not.toBe(original);
    expect(semanticFingerprint({ ...base, status: "failed" })).not.toBe(original);
  });

});
