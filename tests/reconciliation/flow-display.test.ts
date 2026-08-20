import { describe, expect, it } from "vitest";
import { classifyFlowDisplay, FLOW_DISPLAY_DEFINITIONS, flowDisplayLabel, flowKindOf, isBankTransferEvidence, pairedPlatformBankFlowEvidence } from "@/domain/ledger/flow-display";
import { accountIdsByCard, sourceInstitution } from "@/domain/reconciliation/flow-pair-helpers";
import { bankCardPaymentEvidence } from "@/domain/reconciliation/payment-method";
import { accounts, flowRow, investment, withdrawal, withdrawalBank } from "./fixtures";

describe("payment card evidence", () => {
  it("normalizes institutions and deduplicates repeated references", () => {
    expect(bankCardPaymentEvidence("CCB(1234) ccb(1234)")).toEqual({
      cards: [{ institution: "ccb", last4: "1234" }], hasAmbiguousBalanceFunding: false, isSingleCard: true,
    });
    expect(bankCardPaymentEvidence("工商银行储蓄卡（9876）").cards).toEqual([{ institution: "icbc", last4: "9876" }]);
  });

  it("does not treat a card plus balance funding or two cards as single-card evidence", () => {
    expect(bankCardPaymentEvidence("CCB(1234)+零钱")).toEqual({
      cards: [{ institution: "ccb", last4: "1234" }], hasAmbiguousBalanceFunding: true, isSingleCard: false,
    });
    expect(bankCardPaymentEvidence("CCB(1234)+CCB(5678)").isSingleCard).toBe(false);
  });

  it.each([undefined, null, "", "Unknown bank(1234)"])("does not invent bank-card evidence from %s", (value) => {
    expect(bankCardPaymentEvidence(value)).toEqual({ cards: [], hasAmbiguousBalanceFunding: false, isSingleCard: false });
  });

  it("indexes imported institution-and-suffix matches and retains ambiguous accounts", () => {
    const indexed = accountIdsByCard([...accounts, { id: 12, source: "ccb_debit", accountHint: "Synthetic 1234" },
      { id: 13, source: null, accountHint: "1234" }, { id: 14, source: "ccb_debit", accountHint: null }]);
    expect([...indexed]).toEqual([["ccb:1234", [10, 12]], ["icbc:9876", [11]]]);
    expect(sourceInstitution("icbc_credit_visa")).toBe("icbc");
    expect(sourceInstitution("wechat")).toBeUndefined();
  });
});

describe("flow display from original evidence", () => {
  it("keeps an unpaired neutral withdrawal as expense and its bank counterpart as income", () => {
    expect(classifyFlowDisplay(withdrawal())).toBe("expense");
    expect(classifyFlowDisplay(withdrawalBank())).toBe("income");
    expect(pairedPlatformBankFlowEvidence(withdrawal())).toEqual({ display: "withdrawal", role: "platform", fallback: "expense" });
    expect(pairedPlatformBankFlowEvidence(withdrawalBank())).toEqual({ display: "withdrawal", role: "bank", fallback: "income" });
  });

  it("keeps recharge endpoint fallbacks until a pair is established", () => {
    expect(classifyFlowDisplay(withdrawal({ statementType: "零钱充值", description: "" }))).toBe("income");
    expect(classifyFlowDisplay(flowRow({ statementType: "充值" }))).toBe("expense");
  });

  it("recognizes neutral investment receipts as income without inventing a path", () => {
    expect(classifyFlowDisplay(flowRow({ source: "alipay", flowDirection: "neutral", statementType: "转账收款到余额宝" }))).toBe("income");
  });

  it("gives investment paths precedence over direction and withdrawal-looking text", () => {
    expect(classifyFlowDisplay(investment())).toBe("investment_in");
    expect(classifyFlowDisplay(investment({ statementType: "零钱通转出-到CCB(1234)", paymentMethod: "零钱通" }))).toBe("investment_out");
    const bank = flowRow({ flowDirection: "in", statementType: "余额宝提现" });
    expect(classifyFlowDisplay(bank)).toBe("investment_out");
    expect(pairedPlatformBankFlowEvidence(bank)).toBeUndefined();
  });

  it("does not classify unrelated product mentions as an investment transfer", () => {
    expect(classifyFlowDisplay(flowRow({ source: "wechat", flowDirection: "out", description: "零钱通产品说明" }))).toBe("expense");
  });

  it.each(["failed", "closed"] as const)("does not classify a %s row as a path", (status) => {
    expect(classifyFlowDisplay(investment({ status }))).toBeUndefined();
    expect(pairedPlatformBankFlowEvidence(withdrawal({ status }))).toBeUndefined();
    expect(isBankTransferEvidence(flowRow({ status }))).toBe(false);
  });

  it("uses direction only as fallback and does not assign transfer from one endpoint", () => {
    expect(classifyFlowDisplay(flowRow())).toBe("expense");
    expect(classifyFlowDisplay(flowRow({ flowDirection: "in" }))).toBe("income");
    expect(classifyFlowDisplay(flowRow({ flowDirection: "neutral" }))).toBeUndefined();
    expect(isBankTransferEvidence(flowRow())).toBe(true);
    expect(isBankTransferEvidence(flowRow({ statementType: "商户消费", description: "转账" }))).toBe(false);
  });

  it("exposes exactly the public display and path values", () => {
    expect(FLOW_DISPLAY_DEFINITIONS.map((definition) => definition.value)).toEqual([
      "withdrawal", "recharge", "investment_in", "investment_out", "transfer", "income", "expense",
    ]);
    expect(flowDisplayLabel("withdrawal")).toBe("提现");
    expect(flowDisplayLabel(undefined)).toBe("未分类");
    expect(flowKindOf("transfer")).toBe("transfer");
    expect(flowKindOf("income")).toBeUndefined();
    expect(flowKindOf("expense")).toBeUndefined();
    expect(flowKindOf(null)).toBeUndefined();
  });
});
