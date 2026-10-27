import type { DatabaseSync } from "node:sqlite";

import type { ReviewStatus } from "@/domain/ledger/contracts";
import {
  type OrderedMatchAccount,
  type OrderedMatchGroupDraft,
  type OrderedMatchImportFile,
  type OrderedMatchTransaction,
} from "@/domain/reconciliation/ordered-matcher";


interface StoredGroup {
  id: number;
  groupKey: string;
  status: ReviewStatus;
  decisionSource: "engine" | "user";
  evidenceJson: string;
  issueCode?: string | null;
}

export interface OrderedReconciliationResult {
  generated: number;
  pending: number;
  autoConfirmed: number;
}

export function loadOrderedMatchInput(sqlite: DatabaseSync): {
  transactions: OrderedMatchTransaction[];
  accounts: OrderedMatchAccount[];
  importFiles: OrderedMatchImportFile[];
} {
  const transactions = sqlite
    .prepare(
      `SELECT st.id, st.import_file_id AS importFileId,
              COALESCE(rr.row_number, st.id) AS rowNumber,
              st.account_id AS accountId, st.source,
              st.external_id AS externalId, st.merchant_order_id AS merchantOrderId,
              st.occurred_at AS occurredAt, st.flow_direction AS flowDirection, st.status,
              st.statement_type AS statementType, st.counterparty, st.description,
              st.amount_minor AS amountMinor, st.currency,
              st.payment_method AS paymentMethod, st.account_hint AS accountHint, st.note,
              COALESCE((
                SELECT org.status
                FROM ordered_reconciliation_members orm
                JOIN ordered_reconciliation_groups org ON org.id = orm.group_id
                WHERE orm.source_transaction_id = st.id
                  AND org.review_kind = 'ordered'
                ORDER BY org.id DESC LIMIT 1
              ), 'unmatched') AS reviewStatus
       FROM source_transactions st
       LEFT JOIN raw_rows rr ON rr.id = st.primary_raw_row_id
       ORDER BY st.import_file_id, COALESCE(rr.row_number, st.id)`,
    )
    .all() as unknown as OrderedMatchTransaction[];
  const accounts = sqlite
    // Historical card evidence survives archival. New import mappings are checked at commit.
    .prepare("SELECT id, source, account_hint AS accountHint FROM accounts")
    .all() as unknown as OrderedMatchAccount[];
  const importFiles = sqlite
    .prepare(
      `SELECT id, account_id AS accountId, source, date_from AS dateFrom, date_to AS dateTo
       FROM import_files`,
    )
    .all() as unknown as OrderedMatchImportFile[];
  return { transactions, accounts, importFiles };
}

export function recordOrderedAudit(sqlite: DatabaseSync, groupId: number, action: string, before: unknown, after: unknown): void {
  sqlite
    .prepare(
      `INSERT INTO audit_logs (entity_type, entity_id, action, before_json, after_json)
       VALUES ('ordered_reconciliation_group', ?, ?, ?, ?)`,
    )
    .run(groupId, action, JSON.stringify(before), JSON.stringify(after));
}

function replaceEvidence(sqlite: DatabaseSync, groupId: number, draft: OrderedMatchGroupDraft): void {
  sqlite.prepare("DELETE FROM ordered_reconciliation_allocations WHERE group_id = ?").run(groupId);
  sqlite.prepare("DELETE FROM ordered_reconciliation_members WHERE group_id = ?").run(groupId);

  const memberInsert = sqlite.prepare(
    `INSERT INTO ordered_reconciliation_members
       (group_id, source_transaction_id, role, sequence)
     VALUES (?, ?, ?, ?)`,
  );
  const platformSequences = new Map(
    draft.allocations.map((allocation) => [allocation.platformTransactionId, allocation.platformSequence]),
  );
  const bankSequences = new Map(
    draft.allocations.map((allocation) => [allocation.bankTransactionId, allocation.bankSequence]),
  );
  draft.platformTransactionIds.forEach((id, index) => {
    memberInsert.run(groupId, id, "platform", platformSequences.get(id) ?? index);
  });
  draft.bankTransactionIds.forEach((id, index) => {
    memberInsert.run(groupId, id, "bank", bankSequences.get(id) ?? index);
  });

  const allocationInsert = sqlite.prepare(
    `INSERT INTO ordered_reconciliation_allocations
       (group_id, platform_transaction_id, bank_transaction_id, allocated_minor,
        platform_sequence, bank_sequence)
     VALUES (?, ?, ?, ?, ?, ?)`,
  );
  for (const allocation of draft.allocations) {
    allocationInsert.run(
      groupId,
      allocation.platformTransactionId,
      allocation.bankTransactionId,
      allocation.allocatedMinor,
      allocation.platformSequence,
      allocation.bankSequence,
    );
  }
}

function persistDraft(
  sqlite: DatabaseSync,
  draft: OrderedMatchGroupDraft,
  existing?: StoredGroup,
): { created: boolean; autoConfirmed: boolean } {
  if (existing?.issueCode === "source_changed") {
    draft = { ...draft, status: "pending", issueCode: "source_changed", issueMessage: "来源流水已更新，请重新复核。" };
  }
  if (existing?.decisionSource === "user") return { created: false, autoConfirmed: false };

  const values = [
    draft.bankAccountId ?? null,
    draft.platformSource ?? null,
    draft.date,
    draft.currency,
    draft.orientation ?? null,
    draft.status,
    draft.issueCode ?? null,
    draft.issueMessage ?? null,
    draft.failurePlatformSequence ?? null,
    draft.failureBankSequence ?? null,
    JSON.stringify(draft.evidence),
  ];
  let groupId: number;
  if (existing) {
    sqlite
      .prepare(
        `UPDATE ordered_reconciliation_groups
         SET bank_account_id = ?, platform_source = ?, occurred_date = ?, currency = ?, orientation = ?,
             status = ?, decision_source = 'engine', issue_code = ?, issue_message = ?,
             failure_platform_sequence = ?, failure_bank_sequence = ?, evidence_json = ?,
             decided_at = CASE WHEN ? = 'auto_confirmed' THEN CURRENT_TIMESTAMP ELSE NULL END,
             updated_at = CURRENT_TIMESTAMP
         WHERE id = ?`,
      )
      .run(...values, draft.status, existing.id);
    groupId = existing.id;
  } else {
    groupId = Number(
      sqlite
        .prepare(
          `INSERT INTO ordered_reconciliation_groups
             (group_key, bank_account_id, platform_source, occurred_date, currency, orientation, status,
              decision_source, issue_code, issue_message, failure_platform_sequence,
              failure_bank_sequence, evidence_json, decided_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, 'engine', ?, ?, ?, ?, ?,
                   CASE WHEN ? = 'auto_confirmed' THEN CURRENT_TIMESTAMP ELSE NULL END)`,
        )
        .run(draft.groupKey, ...values, draft.status).lastInsertRowid,
    );
  }

  replaceEvidence(sqlite, groupId, draft);
  if (draft.status === "auto_confirmed" && (!existing || existing.status !== "auto_confirmed")) {
    recordOrderedAudit(sqlite, groupId, "auto_confirm", existing ?? null, {
      status: "auto_confirmed",
      allocations: draft.allocations,
    });
  }
  return { created: !existing, autoConfirmed: draft.status === "auto_confirmed" };
}

export function persistOrderedDrafts(sqlite: DatabaseSync, drafts: OrderedMatchGroupDraft[]): OrderedReconciliationResult {
  const stored = sqlite
      .prepare(
        `SELECT id, group_key AS groupKey, status, decision_source AS decisionSource,
                evidence_json AS evidenceJson, issue_code AS issueCode
         FROM ordered_reconciliation_groups
         WHERE review_kind = 'ordered'`,
      )
      .all() as unknown as StoredGroup[];
    const byKey = new Map(stored.map((group) => [group.groupKey, group]));
    // The matcher excludes manually decided members. A remaining same-day queue
    // still has the same business key, so persist it separately from each frozen
    // decision. Reuse the first engine key on rerun instead of adding new groups.
    drafts = drafts.map((draft) => {
      let groupKey = draft.groupKey;
      let existing = byKey.get(groupKey);
      while (existing?.decisionSource === "user") {
        groupKey = `${draft.groupKey}:after:${existing.id}`;
        existing = byKey.get(groupKey);
      }
      return groupKey === draft.groupKey ? draft : { ...draft, groupKey };
    });
    const activeKeys = new Set(drafts.map((draft) => draft.groupKey));

    for (const group of stored) {
      if (group.decisionSource === "engine" && !activeKeys.has(group.groupKey)) {
        sqlite.prepare("DELETE FROM ordered_reconciliation_groups WHERE id = ?").run(group.id);
      }
    }

    let generated = 0;
    let autoConfirmed = 0;
    for (const draft of drafts) {
      const result = persistDraft(sqlite, draft, byKey.get(draft.groupKey));
      if (result.created) generated += 1;
      if (result.autoConfirmed) autoConfirmed += 1;
    }
    const pending = Number(
      (sqlite.prepare("SELECT COUNT(*) AS count FROM ordered_reconciliation_groups WHERE review_kind = 'ordered' AND status = 'pending'").get() as { count: number }).count,
    );
    return { generated, pending, autoConfirmed };
}
