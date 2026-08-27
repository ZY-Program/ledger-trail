import type { DatabaseSync } from "node:sqlite";
import type { ReviewItem, ReviewKind, ReviewStatus, TransactionView } from "@/domain/ledger/contracts";

function orderedTransactionViews(
  sqlite: DatabaseSync,
  groupId: number,
  role: "platform" | "bank",
  reviewStatus: ReviewStatus,
): TransactionView[] {
  const rows = sqlite
    .prepare(
      `SELECT st.id, st.occurred_at AS occurredAt, st.source, a.name AS account,
              st.flow_direction AS flowDirection, st.statement_type AS statementType, st.counterparty, st.description,
              st.amount_minor AS amountMinor, st.currency, st.status, st.note,
              st.flow_display AS flowDisplay
       FROM ordered_reconciliation_members orm
       JOIN source_transactions st ON st.id = orm.source_transaction_id
       JOIN accounts a ON a.id = st.account_id
       WHERE orm.group_id = ? AND orm.role = ?
       ORDER BY orm.sequence, orm.id`,
    )
    .all(groupId, role) as unknown as Array<Omit<TransactionView, "reviewStatus">>;
  return rows.map((row) => ({ ...row, reviewStatus }));
}

function reviewAllocations(sqlite: DatabaseSync, groupId: number): ReviewItem["ordered"]["allocations"] {
  return sqlite.prepare(
    `SELECT platform_transaction_id AS platformTransactionId,
            bank_transaction_id AS bankTransactionId,
            allocated_minor AS allocatedMinor,
            platform_sequence AS platformSequence,
            bank_sequence AS bankSequence
     FROM ordered_reconciliation_allocations
     WHERE group_id = ? ORDER BY platform_sequence, id`,
  ).all(groupId) as unknown as ReviewItem["ordered"]["allocations"];
}

export function readReviews(
  sqlite: DatabaseSync,
  status: ReviewStatus | "all" = "pending",
  kind: ReviewKind | "all" = "all",
): ReviewItem[] {
  const conditions: string[] = [];
  const params: string[] = [];
  if (status !== "all") { conditions.push("org.status = ?"); params.push(status); }
  if (kind !== "all") { conditions.push("org.review_kind = ?"); params.push(kind); }
  const where = conditions.length ? `WHERE ${conditions.join(" AND ")}` : "";
  const rows = sqlite
    .prepare(
      `SELECT org.id, org.status, org.occurred_date AS occurredDate,
              org.currency, org.orientation, org.issue_code AS issueCode,
              org.issue_message AS issueMessage,
              org.failure_platform_sequence AS failurePlatformSequence,
              org.failure_bank_sequence AS failureBankSequence,
              org.evidence_json AS evidenceJson, org.review_kind AS reviewKind,
              org.flow_kind AS flowKind,
              COALESCE(a.name, '') AS bankAccount
       FROM ordered_reconciliation_groups org
       LEFT JOIN accounts a ON a.id = org.bank_account_id
       ${where}
       ORDER BY org.occurred_date DESC, org.id DESC`,
    )
    .all(...params) as Array<Record<string, unknown>>;

  return rows.flatMap((row): ReviewItem[] => {
    const groupStatus = row.status as ReviewStatus;
    const groupId = Number(row.id);
    const platform = orderedTransactionViews(sqlite, groupId, "platform", groupStatus);
    const bank = orderedTransactionViews(sqlite, groupId, "bank", groupStatus);
    if (!platform.length && !bank.length) return [];
    const reviewKind = (row.reviewKind || "ordered") as ReviewKind;
    const allocations = reviewAllocations(sqlite, groupId);
    const allocatedIds = new Set(allocations.map((allocation) => allocation.platformTransactionId));
    const summary = JSON.parse(String(row.evidenceJson)) as ReviewItem["ordered"]["summary"];
    const ordered: ReviewItem["ordered"] = {
      bankAccount: String(row.bankAccount || (bank.length > 1 ? "多个候选银行卡" : "未映射银行卡")),
      date: String(row.occurredDate),
      currency: String(row.currency),
      completeProposal: platform.length > 0 && platform.every((item) => allocatedIds.has(item.id)) && bank.length > 0,
      platform, bank, allocations, summary,
    };
    if (reviewKind === "ordered") Object.assign(ordered, {
      orientation: row.orientation ? row.orientation as "ascending" | "descending" : undefined,
      issueCode: row.issueCode ? row.issueCode as ReviewItem["ordered"]["issueCode"] : undefined,
      issueMessage: row.issueMessage ? String(row.issueMessage) : undefined,
      failurePlatformSequence: row.failurePlatformSequence == null ? undefined : Number(row.failurePlatformSequence),
      failureBankSequence: row.failureBankSequence == null ? undefined : Number(row.failureBankSequence),
    });
    const item: ReviewItem = {
      id: groupId,
      status: groupStatus,
      reviewKind,
      ordered,
    };
    if (reviewKind !== "ordered" && platform[0]) {
      item.flowPair = {
        flowKind: row.flowKind as NonNullable<ReviewItem["flowPair"]>["flowKind"],
        date: String(row.occurredDate),
        currency: String(row.currency),
        amountMinor: platform[0].amountMinor,
        bankAccount: ordered.bankAccount,
        issueCode: row.issueCode ? row.issueCode as "ambiguous_candidates" | "shared_candidate" : undefined,
        issueMessage: row.issueMessage ? String(row.issueMessage) : undefined,
        platform: platform[0],
        candidates: bank,
        selectedBankTransactionId: allocations[0]?.bankTransactionId,
      };
    }
    return [item];
  });
}
