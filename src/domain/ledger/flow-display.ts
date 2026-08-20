import type { FlowDirection, FlowDisplay, FlowKind, SourceKind, TransactionStatus } from "@/domain/ledger/contracts";
import { bankCardPaymentEvidence } from "@/domain/reconciliation/payment-method";

export interface FlowDisplayDefinition {
  value: FlowDisplay;
  label: string;
  description: string;
}

export const FLOW_DISPLAY_DEFINITIONS: readonly FlowDisplayDefinition[] = [
  { value: "withdrawal", label: "提现", description: "微信或支付宝至银行卡，双端记录完整" },
  { value: "recharge", label: "充值", description: "银行卡至微信或支付宝，双端记录完整" },
  { value: "investment_in", label: "理财转入", description: "微信余额或银行卡至零钱通、支付宝余额或银行卡至余额宝" },
  { value: "investment_out", label: "理财转出", description: "零钱通至微信余额或银行卡、余额宝至支付宝余额或银行卡" },
  { value: "transfer", label: "转账", description: "已导入银行卡之间" },
  { value: "income", label: "收入", description: "方向为流入且没有明确资金路径" },
  { value: "expense", label: "支出", description: "方向为流出且没有明确资金路径" },
] as const;

/** 分类器输入：只依赖原始账单字段，禁止传入已推导的展示类别。 */
export interface FlowEvidence {
  source: SourceKind;
  flowDirection: FlowDirection;
  status?: TransactionStatus;
  statementType?: string | null;
  counterparty?: string | null;
  description?: string | null;
  paymentMethod?: string | null;
  note?: string | null;
}

const BANK_SOURCES = new Set<SourceKind>([
  "ccb_debit",
  "icbc_debit",
  "icbc_credit_unionpay",
  "icbc_credit_visa",
]);

const PLATFORM_SOURCES = new Set<SourceKind>(["wechat", "alipay"]);

function compact(value?: string | null): string {
  return (value ?? "").toLowerCase().replace(/\s+/g, "");
}

export function isBankTransferEvidence(evidence: FlowEvidence): boolean {
  if (!BANK_SOURCES.has(evidence.source)) return false;
  if (evidence.flowDirection !== "in" && evidence.flowDirection !== "out") return false;
  if (evidence.status === "failed" || evidence.status === "closed") return false;
  const statementType = compact(evidence.statementType);
  return !/(?:银证|理财|还款)/u.test(statementType)
    && /(?:转账|网转|跨行转出|跨行汇款|他行汇入)/u.test(statementType);
}

export interface PairedPlatformBankFlowEvidence {
  display: Extract<FlowDisplay, "withdrawal" | "recharge">;
  role: "platform" | "bank";
  fallback: "income" | "expense";
}

export function pairedPlatformBankFlowEvidence(
  evidence: FlowEvidence,
): PairedPlatformBankFlowEvidence | undefined {
  if (evidence.status === "failed" || evidence.status === "closed") return undefined;
  const statementType = compact(evidence.statementType);
  const text = [
    statementType,
    compact(evidence.counterparty),
    compact(evidence.description),
    compact(evidence.paymentMethod),
    compact(evidence.note),
  ].filter(Boolean).join("|");
  if (/(?:零钱通|余额宝)/u.test(text)) return undefined;

  const isBank = BANK_SOURCES.has(evidence.source);
  const isPlatform = PLATFORM_SOURCES.has(evidence.source);
  const platformWithdrawal = isPlatform && evidence.flowDirection !== "in" && (
    text.includes("提现") || /转出.*到.*(?:银行|银行卡|建行|工行)/u.test(text)
  );
  if (platformWithdrawal) return { display: "withdrawal", role: "platform", fallback: "expense" };
  const bankWithdrawal = isBank && evidence.flowDirection === "in" && statementType.includes("提现");
  if (bankWithdrawal) return { display: "withdrawal", role: "bank", fallback: "income" };

  const exactRecharge = statementType === "充值" || statementType === "零钱充值";
  const platformRecharge = isPlatform && (
    exactRecharge || /转入.*来自.*(?:银行|银行卡|建行|工行)/u.test(text)
  );
  if (platformRecharge) return { display: "recharge", role: "platform", fallback: "income" };
  const bankRecharge = isBank && evidence.flowDirection === "out" && statementType === "充值";
  if (bankRecharge) return { display: "recharge", role: "bank", fallback: "expense" };
  return undefined;
}

/**
 * 推断展示类别。
 * 注意：收入/支出是方向兜底结果，不是资金路径；资金路径优先级更高。
 */
export function classifyFlowDisplay(evidence: FlowEvidence): FlowDisplay | undefined {
  if (evidence.status === "failed" || evidence.status === "closed") return undefined;

  const statementType = compact(evidence.statementType);
  const description = compact(evidence.description);
  const paymentMethod = compact(evidence.paymentMethod);
  const text = [
    statementType,
    compact(evidence.counterparty),
    description,
    paymentMethod,
    compact(evidence.note),
  ].filter(Boolean).join("|");
  const isBank = BANK_SOURCES.has(evidence.source);
  const isPlatform = PLATFORM_SOURCES.has(evidence.source);
  const hasBankCardPayment = bankCardPaymentEvidence(evidence.paymentMethod).cards.length > 0;

  const investmentOut = (
    evidence.source === "wechat"
    && statementType.startsWith("零钱通转出-到")
    && paymentMethod === "零钱通"
  ) || (
    evidence.source === "alipay"
    && /^余额宝-转出到(?:余额|银行卡)$/u.test(description)
  ) || (isBank && evidence.flowDirection === "in" && /(?:零钱通|余额宝)提现/u.test(text));
  if (investmentOut) return "investment_out";

  const investmentIn = (
    evidence.source === "wechat"
    && statementType.startsWith("转入零钱通-来自")
    && (paymentMethod === "零钱" || hasBankCardPayment)
  ) || (
    evidence.source === "alipay"
    && /^余额宝-(?:自动|单次)转入$/u.test(description)
    && (/^(?:账户)?余额$/u.test(paymentMethod) || hasBankCardPayment)
  ) || (isBank && evidence.flowDirection === "out" && /(?:零钱通|余额宝)/u.test(text));
  if (investmentIn) return "investment_in";

  const pairedFlow = pairedPlatformBankFlowEvidence(evidence);
  if (pairedFlow) return pairedFlow.fallback;

  const platformIncome = isPlatform && evidence.flowDirection === "neutral"
    && /(?:收益发放|收益结转|利息发放|分红|转账收款到余额宝)/u.test(text);
  if (platformIncome) return "income";

  if (evidence.flowDirection === "in") return "income";
  if (evidence.flowDirection === "out") return "expense";
  return undefined;
}

export function flowDisplayLabel(display?: FlowDisplay | null): string {
  return FLOW_DISPLAY_DEFINITIONS.find((item) => item.value === display)?.label ?? "未分类";
}

/** 展示类别中的资金路径部分；收入/支出等方向兜底不返回。 */
export function flowKindOf(display?: FlowDisplay | null): FlowKind | undefined {
  if (!display || display === "income" || display === "expense") return undefined;
  return display;
}
