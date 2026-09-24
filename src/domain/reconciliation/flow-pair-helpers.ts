import type { SourceKind } from "@/domain/ledger/contracts";
import { bankCardPaymentEvidence, type BankInstitution } from "@/domain/reconciliation/payment-method";

import type {
  FlowPairAccount,
  FlowPairDraft,
  FlowPairDraftBase,
  FlowPairMatchInput,
  StoredFlowEvidence,
} from "./flow-pair-types";

export function sourceInstitution(source: SourceKind): BankInstitution | undefined {
  if (source === "ccb_debit") return "ccb";
  if (source.startsWith("icbc_")) return "icbc";
  return undefined;
}

function lastFour(value?: string | null): string | undefined {
  return value?.match(/(\d{4})\D*$/u)?.[1];
}

export function accountIdsByCard(accounts: FlowPairAccount[]): Map<string, number[]> {
  const ids = new Map<string, number[]>();
  for (const account of accounts) {
    if (!account.source) continue;
    const institution = sourceInstitution(account.source);
    const tail = lastFour(account.accountHint);
    if (!institution || !tail) continue;
    const key = institution + ":" + tail;
    ids.set(key, [...(ids.get(key) ?? []), account.id]);
  }
  return ids;
}

export function matchesPlatformBankFlowAmount(
  flowKind: "withdrawal" | "recharge",
  platformAmountMinor: number,
  bankAmountMinor: number,
): boolean {
  if (platformAmountMinor <= 0 || bankAmountMinor <= 0) return false;
  if (bankAmountMinor === platformAmountMinor) return true;
  if (flowKind !== "withdrawal" || bankAmountMinor > platformAmountMinor) return false;
  return platformAmountMinor - bankAmountMinor <= Math.ceil(platformAmountMinor / 1_000);
}

export function investmentBankCardEvidence(row: StoredFlowEvidence) {
  return bankCardPaymentEvidence([
    row.paymentMethod,
    row.statementType,
    row.description,
    row.counterparty,
    row.note,
  ].filter(Boolean).join(" | "));
}

export function finalizePairDrafts(
  bases: FlowPairDraftBase[],
  groupKey: (base: FlowPairDraftBase) => string,
  ambiguousMessage: (base: FlowPairDraftBase) => string,
  confirmedAllocations: FlowPairMatchInput["confirmedAllocations"] = [],
): FlowPairDraft[] {
  const reservedBankIds = new Set(confirmedAllocations.map(allocation => allocation.bankTransactionId));
  const confirmedPlatformIds = new Set(confirmedAllocations.map(allocation => allocation.platformTransactionId));
  const availableBases = bases.map(base => {
    if (confirmedPlatformIds.has(base.platform.id)) return base;
    const available = base.candidates.filter(candidate => !reservedBankIds.has(candidate.id));
    return available.length ? { ...base, candidates: available } : base;
  });
  const uniqueByBankId = new Map<number, number>();
  for (const base of availableBases) {
    if (confirmedPlatformIds.has(base.platform.id)) continue;
    if (base.candidates.length !== 1) continue;
    const bankId = base.candidates[0].id;
    uniqueByBankId.set(bankId, (uniqueByBankId.get(bankId) ?? 0) + 1);
  }

  return availableBases.map((base) => {
    const key = groupKey(base);
    if (!confirmedPlatformIds.has(base.platform.id) && base.candidates.every(candidate => reservedBankIds.has(candidate.id))) {
      return {
        ...base,
        groupKey: key,
        status: "pending",
        issueCode: "shared_candidate",
        issueMessage: "银行卡候选流水已被人工确认的配对占用，请核对原始证据。",
      };
    }
    if (base.candidates.length > 1) {
      return {
        ...base,
        groupKey: key,
        status: "pending",
        issueCode: "ambiguous_candidates",
        issueMessage: ambiguousMessage(base),
      };
    }
    const bankId = base.candidates[0].id;
    if ((uniqueByBankId.get(bankId) ?? 0) > 1) {
      return {
        ...base,
        groupKey: key,
        status: "pending",
        issueCode: "shared_candidate",
        issueMessage: "????????????????????????????????",
      };
    }
    return { ...base, groupKey: key, status: "auto_confirmed", selectedBankId: bankId };
  });
}
