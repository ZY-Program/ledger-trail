import type { DatabaseSync } from "node:sqlite";
import type { ReviewItem, ReviewKind, ReviewStatus, SourceKind, TransactionView } from "@/domain/ledger/contracts";
import { classifyFlowDisplay } from "@/domain/ledger/flow-display";


import { ReviewStoreError as ServiceError } from "./errors";
import { decideOrderedReconciliationGroup } from "./ordered-decision";

interface FlowPairMember {
  id: number;
  role: "platform" | "bank";
  source: SourceKind;
  flowDirection: TransactionView["flowDirection"];
  status: TransactionView["status"];
  statementType: string;
  counterparty: string;
  description: string;
  paymentMethod?: string | null;
  note?: string | null;
  amountMinor: number;
}

function decidePairReviewGroup(
  sqlite: DatabaseSync,
  groupId: number,
  action: "confirm" | "reject" | "ignore",
  candidateBankTransactionId?: number,
): { review: { id: number; status: ReviewStatus } } {
  const group = sqlite.prepare(
    `SELECT id, status, decision_source AS decisionSource, flow_kind AS flowKind
     FROM ordered_reconciliation_groups WHERE id = ? AND review_kind IN ('flow_pair', 'investment_pair')`,
  ).get(groupId) as { id: number; status: ReviewStatus; decisionSource: "engine" | "user"; flowKind: NonNullable<ReviewItem["flowPair"]>["flowKind"] } | undefined;
  if (!group) throw new ServiceError("REVIEW_NOT_FOUND", "复核分组不存在", 404);
  if (group.decisionSource === "user" && ["confirmed", "rejected", "ignored"].includes(group.status)) {
    throw new ServiceError("REVIEW_ALREADY_DECIDED", "该复核分组已经人工处理", 409);
  }
  const members = sqlite.prepare(
    `SELECT st.id, orm.role, st.source, st.flow_direction AS flowDirection, st.status,
            st.statement_type AS statementType, st.counterparty, st.description,
            st.payment_method AS paymentMethod, st.note, st.amount_minor AS amountMinor
     FROM ordered_reconciliation_members orm
     JOIN source_transactions st ON st.id = orm.source_transaction_id
     WHERE orm.group_id = ? ORDER BY orm.sequence, orm.id`,
  ).all(groupId) as unknown as FlowPairMember[];
  const platform = members.find((member) => member.role === "platform");
  if (!platform) throw new ServiceError("FLOW_PAIR_INCOMPLETE", "该复核组缺少平台流水", 409);

  const activeElsewhere = sqlite.prepare(
    `SELECT org.id FROM ordered_reconciliation_allocations ora
     JOIN ordered_reconciliation_groups org ON org.id = ora.group_id
     WHERE ora.bank_transaction_id = ? AND org.id <> ? AND org.review_kind IN ('flow_pair', 'investment_pair')
       AND org.status IN ('auto_confirmed', 'confirmed') LIMIT 1`,
  );
  const updateCategory = sqlite.prepare("UPDATE source_transactions SET flow_display = ? WHERE id = ?");
  for (const member of members) {
    if (member.role === "bank" && activeElsewhere.get(member.id, groupId)) {
      continue;
    }
    const fallback = classifyFlowDisplay(member);
    updateCategory.run(fallback ?? null, member.id);
  }

  let status: ReviewStatus;
  if (action === "confirm") {
    let bankId = candidateBankTransactionId;
    if (bankId === undefined) {
      bankId = (sqlite.prepare(
        "SELECT bank_transaction_id AS bankId FROM ordered_reconciliation_allocations WHERE group_id = ? LIMIT 1",
      ).get(groupId) as { bankId: number } | undefined)?.bankId;
    }
    const candidate = members.find((member) => member.role === "bank" && member.id === bankId);
    if (!candidate) throw new ServiceError("FLOW_PAIR_CANDIDATE_REQUIRED", "请先选择一条银行卡候选流水", 409);
    const conflict = sqlite.prepare(
      `SELECT org.id FROM ordered_reconciliation_allocations ora
       JOIN ordered_reconciliation_groups org ON org.id = ora.group_id
       WHERE ora.bank_transaction_id = ? AND org.id <> ? AND org.review_kind IN ('flow_pair', 'investment_pair')
         AND org.status IN ('auto_confirmed', 'confirmed') LIMIT 1`,
    ).get(candidate.id, groupId) as { id: number } | undefined;
    if (conflict) throw new ServiceError("FLOW_PAIR_CANDIDATE_USED", "该银行卡流水已被另一条配对记录占用", 409);
    sqlite.prepare("DELETE FROM ordered_reconciliation_allocations WHERE group_id = ?").run(groupId);
    sqlite.prepare(
      `INSERT INTO ordered_reconciliation_allocations
         (group_id, platform_transaction_id, bank_transaction_id, allocated_minor, platform_sequence, bank_sequence)
       VALUES (?, ?, ?, ?, 0, 0)`,
    ).run(groupId, platform.id, candidate.id, platform.amountMinor);
    updateCategory.run(group.flowKind, platform.id);
    updateCategory.run(group.flowKind, candidate.id);
    status = "confirmed";
  } else {
    sqlite.prepare("DELETE FROM ordered_reconciliation_allocations WHERE group_id = ?").run(groupId);
    status = action === "reject" ? "rejected" : "ignored";
  }
  sqlite.prepare(
    `UPDATE ordered_reconciliation_groups
     SET status = ?, decision_source = 'user', decided_at = CURRENT_TIMESTAMP,
         updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
  ).run(status, groupId);
  sqlite.prepare(
    `INSERT INTO audit_logs (entity_type, entity_id, action, before_json, after_json)
     VALUES ('ordered_reconciliation_group', ?, ?, ?, ?)`,
  ).run(groupId, action, JSON.stringify(group), JSON.stringify({ status, candidateBankTransactionId }));
  return { review: { id: groupId, status } };
}

export function persistReviewDecision(
  sqlite: DatabaseSync,
  groupId: number,
  action: "confirm" | "reject" | "ignore",
  options: { reviewKind?: ReviewKind; candidateBankTransactionId?: number } = {},
): { review: { id: number; status: ReviewStatus } } {
  const stored = sqlite.prepare("SELECT review_kind AS reviewKind FROM ordered_reconciliation_groups WHERE id = ?")
    .get(groupId) as { reviewKind: ReviewKind } | undefined;
  if (!stored) throw new ServiceError("REVIEW_NOT_FOUND", "复核分组不存在", 404);
  if (options.reviewKind && options.reviewKind !== stored.reviewKind) {
    throw new ServiceError("REVIEW_KIND_MISMATCH", "复核类别与记录不一致", 409);
  }
  return stored.reviewKind === "ordered"
    ? decideOrderedReconciliationGroup(sqlite, groupId, action)
    : decidePairReviewGroup(sqlite, groupId, action, options.candidateBankTransactionId);
}
