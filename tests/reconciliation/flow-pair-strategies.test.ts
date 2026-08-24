import { describe, expect, it } from "vitest";
import { matchBankTransfers } from "@/domain/reconciliation/bank-transfer-matcher";
import { matchesPlatformBankFlowAmount } from "@/domain/reconciliation/flow-pair-helpers";
import type { FlowPairCandidate } from "@/domain/reconciliation/flow-pair-types";
import { matchInvestmentFlows } from "@/domain/reconciliation/investment-flow-matcher";
import { matchPlatformBankFlows } from "@/domain/reconciliation/platform-bank-flow-matcher";
import { accounts, flowRow, investment, withdrawal, withdrawalBank } from "./fixtures";

describe("bank transfer strategy", () => {
  it("pairs exactly one outgoing and incoming record across imported accounts", () => {
    expect(matchBankTransfers([flowRow(), flowRow({ id: 2, accountId: 11, source: "icbc_debit", flowDirection: "in" })]))
      .toEqual([{ outgoingId: 1, incomingId: 2 }]);
  });

  it.each([
    { accountId: 10 }, { currency: "USD" }, { amountMinor: 9_999 },
    { occurredAt: "2026-02-04T12:00:00" }, { flowDirection: "out" as const },
    { status: "failed" as const }, { status: "closed" as const },
    { statementType: "银证转账" }, { statementType: "转账还款" }, { source: "wechat" as const },
  ])("does not infer a transfer after disqualifying evidence %j", (override) => {
    const incoming = flowRow({ id: 2, accountId: 11, source: "icbc_debit", flowDirection: "in", ...override });
    expect(matchBankTransfers([flowRow(), incoming])).toEqual([]);
  });

  it("does not choose between equal incoming candidates", () => {
    const incoming = flowRow({ id: 2, accountId: 11, flowDirection: "in" });
    expect(matchBankTransfers([flowRow(), incoming, { ...incoming, id: 3, accountId: 12 }])).toEqual([]);
  });
});

describe("platform-bank strategy", () => {
  it("uses integer-minor-unit withdrawal fee tolerance with an inclusive ceiling", () => {
    expect(matchesPlatformBankFlowAmount("withdrawal", 10_000, 9_990)).toBe(true);
    expect(matchesPlatformBankFlowAmount("withdrawal", 10_000, 9_989)).toBe(false);
    expect(matchesPlatformBankFlowAmount("withdrawal", 10_001, 9_990)).toBe(true);
    expect(matchesPlatformBankFlowAmount("withdrawal", 10_000, 10_001)).toBe(false);
    expect(matchesPlatformBankFlowAmount("recharge", 10_000, 9_999)).toBe(false);
    expect(matchesPlatformBankFlowAmount("recharge", 10_000, 10_000)).toBe(true);
    expect(matchesPlatformBankFlowAmount("withdrawal", 0, 0)).toBe(false);
    expect(matchesPlatformBankFlowAmount("withdrawal", -100, -100)).toBe(false);
  });

  it("builds the complete withdrawal draft without writing or mutating input", () => {
    const platform = withdrawal();
    const bank = withdrawalBank({ amountMinor: 9_990 });
    const input = { rows: [platform, bank], accounts };
    const before = JSON.stringify(input);
    expect(matchPlatformBankFlows(input)).toEqual([{
      groupKey: "flow-pair:withdrawal:1", flowKind: "withdrawal", platform, candidates: [bank],
      bankAccountId: 10, status: "auto_confirmed", selectedBankId: 101,
    }]);
    expect(JSON.stringify(input)).toBe(before);
  });

  it("pairs a recharge only with an outgoing bank recharge", () => {
    const platform = withdrawal({ statementType: "零钱充值", description: "" });
    const bank = flowRow({ id: 101, statementType: "充值" });
    expect(matchPlatformBankFlows({ rows: [platform, bank], accounts })).toEqual([{
      groupKey: "flow-pair:recharge:1", flowKind: "recharge", platform, candidates: [bank],
      bankAccountId: 10, status: "auto_confirmed", selectedBankId: 101,
    }]);
    expect(matchPlatformBankFlows({ rows: [platform, { ...bank, amountMinor: 9_999 }], accounts })).toEqual([]);
    expect(matchPlatformBankFlows({ rows: [platform, { ...bank, flowDirection: "in" }], accounts })).toEqual([]);
  });

  it.each([
    { amountMinor: 9_989 }, { currency: "USD" }, { accountId: 11 },
    { occurredAt: "2026-02-04T12:00:00" }, { possibleDuplicate: 1 },
    { status: "failed" as const }, { status: "closed" as const },
    { statementType: "消费" }, { flowDirection: "out" as const },
  ])("does not produce a withdrawal draft for bank counterexample %j", (override) => {
    expect(matchPlatformBankFlows({ rows: [withdrawal(), withdrawalBank(override)], accounts })).toEqual([]);
  });

  it.each([
    { possibleDuplicate: 1 }, { status: "failed" as const }, { status: "closed" as const },
    { paymentMethod: "CCB(5678)" }, { paymentMethod: "CCB(1234), CCB(5678)" },
  ])("does not produce a withdrawal draft for platform counterexample %j", (override) => {
    expect(matchPlatformBankFlows({ rows: [withdrawal(override), withdrawalBank()], accounts })).toEqual([]);
  });

  it("keeps multiple candidates pending instead of selecting the closest amount", () => {
    const drafts = matchPlatformBankFlows({
      rows: [withdrawal(), withdrawalBank(), withdrawalBank({ id: 102, amountMinor: 9_990 })], accounts,
    });
    expect(drafts).toHaveLength(1);
    expect(drafts[0]).toMatchObject({ status: "pending", issueCode: "ambiguous_candidates", bankAccountId: 10 });
    expect(drafts[0].candidates.map((row) => row.id)).toEqual([101, 102]);
    expect(drafts[0]).not.toHaveProperty("selectedBankId");
  });

  it("keeps competing unique claims pending for both platform rows", () => {
    const drafts = matchPlatformBankFlows({ rows: [withdrawal(), withdrawal({ id: 2 }), withdrawalBank()], accounts });
    expect(drafts.map((draft) => [draft.platform.id, draft.status, draft.issueCode, draft.selectedBankId]))
      .toEqual([[1, "pending", "shared_candidate", undefined], [2, "pending", "shared_candidate", undefined]]);
  });

  it("retains cross-account ambiguity when the platform has no card evidence", () => {
    const drafts = matchPlatformBankFlows({
      rows: [withdrawal({ paymentMethod: null }), withdrawalBank(), withdrawalBank({ id: 102, accountId: 11, source: "icbc_debit" })],
      accounts,
    });
    expect(drafts[0]).toMatchObject({ status: "pending", issueCode: "ambiguous_candidates", bankAccountId: undefined });
  });
});

describe("investment strategy", () => {
  it("pairs a card-funded investment with its exact outgoing bank amount", () => {
    const platform = investment();
    const bank = flowRow({ id: 101, statementType: "银证转账" });
    expect(matchInvestmentFlows({ rows: [platform, bank], accounts })).toEqual([{
      groupKey: "investment-pair:investment_in:1", flowKind: "investment_in", platform, candidates: [bank],
      bankAccountId: 10, status: "auto_confirmed", selectedBankId: 101,
    }]);
  });

  it("reads the destination card from an investment-out statement rather than its funding product", () => {
    const platform = investment({ statementType: "零钱通转出-到CCB(1234)", paymentMethod: "零钱通" });
    const bank = flowRow({ id: 101, flowDirection: "in", statementType: "理财到账" });
    expect(matchInvestmentFlows({ rows: [platform, bank], accounts })[0])
      .toMatchObject({ flowKind: "investment_out", status: "auto_confirmed", selectedBankId: 101 });
  });

  it("recognizes Alipay automatic investment from its original description", () => {
    const platform = investment({ source: "alipay", accountId: 21, statementType: "其他", description: "余额宝-自动转入" });
    expect(matchInvestmentFlows({ rows: [platform, flowRow({ id: 101 })], accounts })[0])
      .toMatchObject({ groupKey: "investment-pair:investment_in:1", selectedBankId: 101 });
  });

  it.each([
    { amountMinor: 9_999 }, { currency: "USD" }, { accountId: 11 }, { flowDirection: "in" as const },
    { occurredAt: "2026-02-04T12:00:00" }, { possibleDuplicate: 1 },
    { status: "failed" as const }, { status: "closed" as const }, { statementType: "充值" },
  ])("rejects an investment bank counterexample %j", (override) => {
    expect(matchInvestmentFlows({ rows: [investment(), flowRow({ id: 101, ...override })], accounts })).toEqual([]);
  });

  it.each([
    { paymentMethod: "零钱" }, { paymentMethod: "CCB(5678)" }, { paymentMethod: "CCB(1234), CCB(5678)" },
    { possibleDuplicate: 1 }, { status: "failed" as const },
  ])("requires eligible unique imported-card evidence on the platform %j", (override) => {
    expect(matchInvestmentFlows({ rows: [investment(override), flowRow({ id: 101 })], accounts })).toEqual([]);
  });

  it("does not choose one of multiple equal-amount investment candidates", () => {
    const drafts = matchInvestmentFlows({ rows: [investment(), flowRow({ id: 101 }), flowRow({ id: 102 })], accounts });
    expect(drafts[0]).toMatchObject({ status: "pending", issueCode: "ambiguous_candidates" });
    expect(drafts[0].candidates.map((row) => row.id)).toEqual([101, 102]);
    expect(drafts[0]).not.toHaveProperty("selectedBankId");
  });

  it("keeps a shared investment bank candidate pending in each review", () => {
    const rows: FlowPairCandidate[] = [investment(), investment({ id: 2 }), flowRow({ id: 101 })];
    const before = JSON.stringify(rows);
    const drafts = matchInvestmentFlows({ rows, accounts });
    expect(drafts.map((draft) => [draft.status, draft.issueCode, draft.selectedBankId]))
      .toEqual([["pending", "shared_candidate", undefined], ["pending", "shared_candidate", undefined]]);
    expect(JSON.stringify(rows)).toBe(before);
  });
});
