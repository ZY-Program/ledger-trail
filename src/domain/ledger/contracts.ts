export type SourceKind =
  | "wechat"
  | "alipay"
  | "ccb_debit"
  | "icbc_debit"
  | "icbc_credit_unionpay"
  | "icbc_credit_visa";

export type AccountKind = "asset" | "liability";
/** 收支方向：账单原生的收/支/不计收支，是唯一的方向真相。 */
export type FlowDirection = "in" | "out" | "neutral";
/** 资金路径：跨账户或跨产品的真实流转，不包含收入/支出这类方向兜底。 */
export type FlowKind =
  | "withdrawal"
  | "recharge"
  | "investment_in"
  | "investment_out"
  | "transfer";
/** 展示类别：资金路径，或由方向兜底得到的收入/支出，用于徽章、筛选与统计分组。 */
export type FlowDisplay = FlowKind | "income" | "expense";
export type TransactionStatus = "settled" | "pending" | "failed" | "closed" | "refunded";
export type ReviewStatus = "unmatched" | "pending" | "auto_confirmed" | "confirmed" | "rejected" | "ignored";
export type EventKind = "expense" | "income" | "transfer" | "refund" | "fee" | "adjustment";

export interface ParsedTransaction {
  source: SourceKind;
  sourceLabel: string;
  externalId?: string;
  merchantOrderId?: string;
  accountHint?: string;
  occurredAt: string;
  postedAt?: string;
  flowDirection: FlowDirection;
  status: TransactionStatus;
  statementType: string;
  counterparty: string;
  description: string;
  amountMinor: number;
  currency: string;
  paymentMethod?: string;
  note?: string;
  raw: Record<string, unknown>;
  rowNumber: number;
  rowHash: string;
}

export interface ParseIssue {
  rowNumber?: number;
  severity: "error" | "warning";
  message: string;
}

export type ImportExclusionCode = "alipay_yuebao_daily_income";

export interface ImportExclusion {
  code: ImportExclusionCode;
  label: string;
  message: string;
}

export interface ImportExclusionSummary extends ImportExclusion {
  count: number;
}

export interface ImportPreviewFile {
  token: string;
  fileName: string;
  fileSize: number;
  fileHash: string;
  source?: SourceKind;
  sourceLabel?: string;
  accountHint?: string;
  dateFrom?: string;
  dateTo?: string;
  validRows: number;
  rejectedRows: number;
  excludedRows: number;
  exclusions: ImportExclusionSummary[];
  duplicateFile: boolean;
  totals: Record<string, { incomeMinor: number; expenseMinor: number }>;
  issues: ParseIssue[];
  sample: ParsedTransaction[];
}

export interface ImportPreviewResponse {
  previewId: string;
  files: ImportPreviewFile[];
  canCommit: boolean;
}

export interface OrderedReviewAllocation {
  platformTransactionId: number;
  bankTransactionId: number;
  allocatedMinor: number;
  platformSequence: number;
  bankSequence: number;
}

export interface TransactionView {
  id: number;
  occurredAt: string;
  source: string;
  account: string;
  flowDirection: FlowDirection;
  flowDisplay?: FlowDisplay;
  statementType: string;
  counterparty: string;
  description: string;
  amountMinor: number;
  currency: string;
  status: TransactionStatus;
  reviewStatus: ReviewStatus;
  note?: string;
  bankCounterpart?: TransactionView;
}

export interface OrderedReviewGroup {
  bankAccount: string;
  date: string;
  currency: string;
  orientation?: "ascending" | "descending";
  issueCode?: "ambiguous_funding" | "ambiguous_bank_account" | "missing_bank_record" | "bank_only_record" | "order_conflict" | "sequence_mismatch" | "source_changed";
  issueMessage?: string;
  failurePlatformSequence?: number;
  failureBankSequence?: number;
  completeProposal: boolean;
  platform: TransactionView[];
  bank: TransactionView[];
  allocations: OrderedReviewAllocation[];
  summary: {
    platformChargeCount: number;
    platformEvidenceCount: number;
    bankRecordCount: number;
    matchedChargeCount: number;
    platformAmounts: number[];
    bankAmounts: number[];
  };
}

export type ReviewKind = "ordered" | "flow_pair" | "investment_pair";

export interface FlowPairReviewGroup {
  flowKind: Extract<FlowKind, "withdrawal" | "recharge" | "investment_in" | "investment_out">;
  date: string;
  currency: string;
  amountMinor: number;
  bankAccount: string;
  issueCode?: "ambiguous_candidates" | "shared_candidate" | "source_changed";
  issueMessage?: string;
  platform: TransactionView;
  candidates: TransactionView[];
  selectedBankTransactionId?: number;
}

export interface ReviewItem {
  id: number;
  status: ReviewStatus;
  reviewKind: ReviewKind;
  ordered: OrderedReviewGroup;
  flowPair?: FlowPairReviewGroup;
}

export interface LedgerStatistics {
  currency: string;
  incomeMinor: number;
  expenseMinor: number;
  balanceMinor: number;
  refundMinor: number;
  transactionCount: number;
  trendGranularity: "day" | "month";
  categories: Array<{ name: string; amountMinor: number; count: number }>;
  trend: Array<{ period: string; incomeMinor: number; expenseMinor: number }>;
  flows: Array<{ source: string; target: string; valueMinor: number; count: number }>;
}

export interface ReconciliationCoverage {
  currency: string;
  pendingCount: number;
  pendingReviewGroupCount: number;
  unmatchedMinor: number;
  coverage: number;
  coverageMatchedCount: number;
  coverageEligibleCount: number;
}

export interface StatisticsResponse {
  ledger: LedgerStatistics;
  reconciliation: ReconciliationCoverage;
  availableCurrencies: string[];
}

/** Application-computed gross platform evidence for the review queue label. */
export type ReviewQueueItem = ReviewItem & { amountMinor: number };
