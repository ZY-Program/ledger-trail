import type { FlowPairAccount, FlowPairCandidate } from "@/domain/reconciliation/flow-pair-types";
import type { OrderedMatchInput, OrderedMatchTransaction } from "@/domain/reconciliation/ordered-matcher";

export const accounts: FlowPairAccount[] = [
  { id: 10, source: "ccb_debit", accountHint: "Synthetic CCB 1234" },
  { id: 11, source: "icbc_debit", accountHint: "Synthetic ICBC 9876" },
  { id: 20, source: "wechat", accountHint: null },
  { id: 21, source: "alipay", accountHint: null },
];

export function flowRow(overrides: Partial<FlowPairCandidate> = {}): FlowPairCandidate {
  return {
    id: 1, accountId: 10, source: "ccb_debit",
    occurredAt: "2026-02-03T12:00:00", flowDirection: "out", status: "settled",
    statementType: "转账", counterparty: "Synthetic counterparty", description: "Synthetic transfer",
    amountMinor: 10_000, currency: "CNY", possibleDuplicate: 0, ...overrides,
  };
}

export function withdrawal(overrides: Partial<FlowPairCandidate> = {}): FlowPairCandidate {
  return flowRow({
    id: 1, accountId: 20, source: "wechat", flowDirection: "neutral",
    statementType: "零钱提现", description: "提现到银行卡", paymentMethod: "CCB(1234)", ...overrides,
  });
}

export function withdrawalBank(overrides: Partial<FlowPairCandidate> = {}): FlowPairCandidate {
  return flowRow({ id: 101, flowDirection: "in", statementType: "提现", description: "微信提现", ...overrides });
}

export function investment(overrides: Partial<FlowPairCandidate> = {}): FlowPairCandidate {
  return flowRow({
    id: 1, accountId: 20, source: "wechat", flowDirection: "neutral",
    statementType: "转入零钱通-来自银行卡", description: "", paymentMethod: "CCB(1234)", ...overrides,
  });
}

export function orderedRow(overrides: Partial<OrderedMatchTransaction> = {}): OrderedMatchTransaction {
  return {
    id: 1, importFileId: 1, rowNumber: 1, accountId: 20, source: "wechat",
    occurredAt: "2026-02-03T09:00:00", flowDirection: "out", status: "settled",
    statementType: "商户消费", counterparty: "Synthetic merchant", description: "Synthetic purchase",
    amountMinor: 1_200, currency: "CNY", paymentMethod: "CCB(1234)", reviewStatus: "unmatched", ...overrides,
  };
}

export function orderedBank(overrides: Partial<OrderedMatchTransaction> = {}): OrderedMatchTransaction {
  return orderedRow({
    id: 101, importFileId: 2, accountId: 10, source: "ccb_debit",
    description: "财付通-微信支付-Synthetic merchant", paymentMethod: undefined, ...overrides,
  });
}

export function orderedInput(
  transactions: OrderedMatchTransaction[],
  overrides: Partial<OrderedMatchInput> = {},
): OrderedMatchInput {
  return {
    transactions, accounts,
    importFiles: [
      { id: 1, accountId: 20, source: "wechat", dateFrom: "2026-02-03", dateTo: "2026-02-03" },
      { id: 2, accountId: 10, source: "ccb_debit", dateFrom: "2026-02-03", dateTo: "2026-02-03" },
      { id: 3, accountId: 21, source: "alipay", dateFrom: "2026-02-03", dateTo: "2026-02-03" },
      { id: 4, accountId: 11, source: "icbc_debit", dateFrom: "2026-02-03", dateTo: "2026-02-03" },
    ],
    ...overrides,
  };
}
