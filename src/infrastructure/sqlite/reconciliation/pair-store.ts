import type { DatabaseSync } from "node:sqlite";

import type { ReviewStatus } from "@/domain/ledger/contracts";
import type {
  BankTransferPair,
  PairReviewKind,
  FlowPairAccount,
  FlowPairDraft,
  FlowPairMatchInput,
  FlowPairCandidate,
} from "@/domain/reconciliation/flow-pair-types";

interface StoredFlowPairGroup {
  id: number;
  groupKey: string;
  status: ReviewStatus;
  decisionSource: "engine" | "user";
  issueCode?: string | null;
}

function retainChangedReviewWithoutCandidates(sqlite: DatabaseSync, groupId: number): void {
  const platform = sqlite.prepare(
    "SELECT st.source, st.occurred_at AS occurredAt, st.currency, st.amount_minor AS amountMinor " +
    "FROM ordered_reconciliation_members orm JOIN source_transactions st ON st.id = orm.source_transaction_id " +
    "WHERE orm.group_id = ? AND orm.role = 'platform' LIMIT 1",
  ).get(groupId) as { source: string; occurredAt: string; currency: string; amountMinor: number } | undefined;
  sqlite.prepare("DELETE FROM ordered_reconciliation_allocations WHERE group_id = ?").run(groupId);
  sqlite.prepare("DELETE FROM ordered_reconciliation_members WHERE group_id = ? AND role = 'bank'").run(groupId);
  if (!platform) return;
  const summary = {
    platformChargeCount: 1,
    platformEvidenceCount: 1,
    bankRecordCount: 0,
    matchedChargeCount: 0,
    platformAmounts: [platform.amountMinor],
    bankAmounts: [],
  };
  sqlite.prepare(
    "UPDATE ordered_reconciliation_groups SET bank_account_id = NULL, platform_source = ?, occurred_date = ?, " +
    "currency = ?, evidence_json = ?, issue_message = '来源流水已更新，请重新复核。', updated_at = CURRENT_TIMESTAMP WHERE id = ?",
  ).run(platform.source, platform.occurredAt.slice(0, 10), platform.currency, JSON.stringify(summary), groupId);
}

export function loadFlowPairMatchInput(sqlite: DatabaseSync): FlowPairMatchInput {
  const rows = sqlite.prepare(
    "SELECT id, account_id AS accountId, source, occurred_at AS occurredAt, flow_direction AS flowDirection, status, " +
    "statement_type AS statementType, counterparty, description, payment_method AS paymentMethod, note, " +
    "amount_minor AS amountMinor, currency, possible_duplicate AS possibleDuplicate " +
    "FROM source_transactions",
  ).all() as unknown as FlowPairCandidate[];
  const accounts = sqlite.prepare(
    // Archiving disables future imports, while the account still identifies historical evidence.
    "SELECT id, source, account_hint AS accountHint FROM accounts",
  ).all() as unknown as FlowPairAccount[];
  const confirmedAllocations = sqlite.prepare(
    "SELECT ora.platform_transaction_id AS platformTransactionId, ora.bank_transaction_id AS bankTransactionId " +
    "FROM ordered_reconciliation_allocations ora " +
    "JOIN ordered_reconciliation_groups org ON org.id = ora.group_id " +
    "WHERE org.review_kind IN ('flow_pair', 'investment_pair') " +
    "AND org.status = 'confirmed' AND org.decision_source = 'user'",
  ).all() as unknown as NonNullable<FlowPairMatchInput["confirmedAllocations"]>;
  return { rows, accounts, confirmedAllocations };
}

export function persistPairReviewDrafts(
  sqlite: DatabaseSync,
  drafts: FlowPairDraft[],
  reviewKind: PairReviewKind,
): number {
  const stored = sqlite.prepare(
    "SELECT id, group_key AS groupKey, status, decision_source AS decisionSource, issue_code AS issueCode " +
    "FROM ordered_reconciliation_groups WHERE review_kind = ?",
  ).all(reviewKind) as unknown as StoredFlowPairGroup[];
  const storedByKey = new Map(stored.map((group) => [group.groupKey, group]));
  const activeKeys = new Set(drafts.map((draft) => draft.groupKey));
  for (const group of stored) {
    if (group.decisionSource === "engine" && !activeKeys.has(group.groupKey)) {
      if (group.issueCode === "source_changed") retainChangedReviewWithoutCandidates(sqlite, group.id);
      else sqlite.prepare("DELETE FROM ordered_reconciliation_groups WHERE id = ?").run(group.id);
    }
  }

  const memberInsert = sqlite.prepare(
    "INSERT INTO ordered_reconciliation_members (group_id, source_transaction_id, role, sequence) VALUES (?, ?, ?, ?)",
  );
  const allocationInsert = sqlite.prepare(
    "INSERT INTO ordered_reconciliation_allocations " +
    "(group_id, platform_transaction_id, bank_transaction_id, allocated_minor, platform_sequence, bank_sequence) " +
    "VALUES (?, ?, ?, ?, 0, 0)",
  );
  const updateCategory = sqlite.prepare("UPDATE source_transactions SET flow_display = ? WHERE id = ?");
  let matchedPairs = 0;

  for (const draft of drafts) {
    const existing = storedByKey.get(draft.groupKey);
    if (existing?.issueCode === "source_changed") {
      draft.status = "pending";
      draft.selectedBankId = undefined;
      draft.issueCode = "source_changed";
      draft.issueMessage = "??????????????";
    }
    if (existing?.decisionSource === "user") {
      if (existing.status === "confirmed") {
        const allocation = sqlite.prepare(
          "SELECT platform_transaction_id AS platformId, bank_transaction_id AS bankId " +
          "FROM ordered_reconciliation_allocations WHERE group_id = ? LIMIT 1",
        ).get(existing.id) as { platformId: number; bankId: number } | undefined;
        if (allocation) {
          updateCategory.run(draft.flowKind, allocation.platformId);
          updateCategory.run(draft.flowKind, allocation.bankId);
          matchedPairs += 1;
        }
      }
      continue;
    }

    const summary = {
      platformChargeCount: 1,
      platformEvidenceCount: 1,
      bankRecordCount: draft.candidates.length,
      matchedChargeCount: draft.selectedBankId ? 1 : 0,
      platformAmounts: [draft.platform.amountMinor],
      bankAmounts: draft.candidates.map((candidate) => candidate.amountMinor),
    };
    let groupId: number;
    if (existing) {
      sqlite.prepare(
        "UPDATE ordered_reconciliation_groups SET bank_account_id = ?, platform_source = ?, " +
        "occurred_date = ?, currency = ?, status = ?, decision_source = 'engine', issue_code = ?, " +
        "issue_message = ?, evidence_json = ?, review_kind = ?, flow_kind = ?, " +
        "decided_at = CASE WHEN ? = 'auto_confirmed' THEN CURRENT_TIMESTAMP ELSE NULL END, " +
        "updated_at = CURRENT_TIMESTAMP WHERE id = ?",
      ).run(
        draft.bankAccountId ?? null,
        draft.platform.source,
        draft.platform.occurredAt.slice(0, 10),
        draft.platform.currency,
        draft.status,
        draft.issueCode ?? null,
        draft.issueMessage ?? null,
        JSON.stringify(summary),
        reviewKind,
        draft.flowKind,
        draft.status,
        existing.id,
      );
      groupId = existing.id;
    } else {
      groupId = Number(sqlite.prepare(
        "INSERT INTO ordered_reconciliation_groups " +
        "(group_key, bank_account_id, platform_source, occurred_date, currency, status, " +
        "decision_source, issue_code, issue_message, evidence_json, review_kind, flow_kind, decided_at) " +
        "VALUES (?, ?, ?, ?, ?, ?, 'engine', ?, ?, ?, ?, ?, " +
        "CASE WHEN ? = 'auto_confirmed' THEN CURRENT_TIMESTAMP ELSE NULL END)",
      ).run(
        draft.groupKey,
        draft.bankAccountId ?? null,
        draft.platform.source,
        draft.platform.occurredAt.slice(0, 10),
        draft.platform.currency,
        draft.status,
        draft.issueCode ?? null,
        draft.issueMessage ?? null,
        JSON.stringify(summary),
        reviewKind,
        draft.flowKind,
        draft.status,
      ).lastInsertRowid);
    }

    sqlite.prepare("DELETE FROM ordered_reconciliation_allocations WHERE group_id = ?").run(groupId);
    sqlite.prepare("DELETE FROM ordered_reconciliation_members WHERE group_id = ?").run(groupId);
    memberInsert.run(groupId, draft.platform.id, "platform", 0);
    draft.candidates.forEach((candidate, index) => memberInsert.run(groupId, candidate.id, "bank", index));

    if (draft.selectedBankId) {
      allocationInsert.run(groupId, draft.platform.id, draft.selectedBankId, draft.platform.amountMinor);
      updateCategory.run(draft.flowKind, draft.platform.id);
      updateCategory.run(draft.flowKind, draft.selectedBankId);
      matchedPairs += 1;
      if (!existing || existing.status !== "auto_confirmed") {
        sqlite.prepare(
          "INSERT INTO audit_logs (entity_type, entity_id, action, before_json, after_json) " +
          "VALUES ('ordered_reconciliation_group', ?, 'auto_confirm', ?, ?)",
        ).run(
          groupId,
          existing ? JSON.stringify(existing) : null,
          JSON.stringify({ status: "auto_confirmed", selectedBankTransactionId: draft.selectedBankId }),
        );
      }
    }
  }
  return matchedPairs;
}

export function persistBankTransferPairs(sqlite: DatabaseSync, pairs: BankTransferPair[]): number {
  const update = sqlite.prepare("UPDATE source_transactions SET flow_display = 'transfer' WHERE id = ?");
  for (const pair of pairs) {
    update.run(pair.outgoingId);
    update.run(pair.incomingId);
  }
  return pairs.length;
}
