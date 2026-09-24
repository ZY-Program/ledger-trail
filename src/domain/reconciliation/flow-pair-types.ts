import type { FlowDirection, FlowKind, SourceKind, TransactionStatus } from "@/domain/ledger/contracts";

export interface StoredFlowEvidence {
  id: number;
  source: SourceKind;
  flowDirection: FlowDirection;
  status: TransactionStatus;
  statementType: string;
  counterparty: string;
  description: string;
  paymentMethod?: string | null;
  note?: string | null;
}

export interface FlowPairCandidate extends StoredFlowEvidence {
  accountId: number;
  occurredAt: string;
  amountMinor: number;
  currency: string;
  possibleDuplicate: number;
}

export interface FlowPairAccount {
  id: number;
  source: SourceKind | null;
  accountHint: string | null;
}

export type PairReviewFlowKind = Extract<FlowKind, "withdrawal" | "recharge" | "investment_in" | "investment_out">;
export type PairReviewKind = "flow_pair" | "investment_pair";

export interface FlowPairDraft {
  groupKey: string;
  flowKind: PairReviewFlowKind;
  platform: FlowPairCandidate;
  candidates: FlowPairCandidate[];
  selectedBankId?: number;
  bankAccountId?: number;
  status: "pending" | "auto_confirmed";
  issueCode?: "ambiguous_candidates" | "shared_candidate" | "source_changed";
  issueMessage?: string;
}

export type FlowPairDraftBase = Omit<FlowPairDraft, "groupKey" | "status" | "issueCode" | "issueMessage" | "selectedBankId">;

export interface FlowPairMatchInput {
  rows: FlowPairCandidate[];
  accounts: FlowPairAccount[];
  confirmedAllocations?: Array<{ platformTransactionId: number; bankTransactionId: number }>;
}

export interface BankTransferPair {
  outgoingId: number;
  incomingId: number;
}
