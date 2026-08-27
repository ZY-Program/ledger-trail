import type { ReviewStatus } from "@/domain/ledger/contracts";
import type { DatabaseSync } from "node:sqlite";
import { recordOrderedAudit as audit } from "@/infrastructure/sqlite/reconciliation/ordered-store";
import { ReviewStoreError as ServiceError } from "./errors";

export function decideOrderedReconciliationGroup(
  sqlite: DatabaseSync,
  groupId: number,
  action: "confirm" | "reject" | "ignore",
): { review: { id: number; status: ReviewStatus } } {
  const group = sqlite
    .prepare(
      `SELECT id, status, decision_source AS decisionSource, evidence_json AS evidenceJson
       FROM ordered_reconciliation_groups
       WHERE id = ? AND review_kind = 'ordered'`,
    )
    .get(groupId) as
    | { id: number; status: ReviewStatus; decisionSource: "engine" | "user"; evidenceJson: string }
    | undefined;
  if (!group) throw new ServiceError("REVIEW_NOT_FOUND", "复核分组不存在", 404);
  if (group.decisionSource === "user" && ["confirmed", "rejected", "ignored"].includes(group.status)) {
    throw new ServiceError("REVIEW_ALREADY_DECIDED", "该复核分组已经人工处理", 409);
  }

  let status: ReviewStatus;
  if (action === "confirm") {
    const platformIds = (
      sqlite
        .prepare("SELECT source_transaction_id AS id FROM ordered_reconciliation_members WHERE group_id = ? AND role = 'platform'")
        .all(groupId) as Array<{ id: number }>
    ).map((row) => row.id);
    const bankCount = Number(
      (sqlite.prepare("SELECT COUNT(*) AS count FROM ordered_reconciliation_members WHERE group_id = ? AND role = 'bank'").get(groupId) as { count: number }).count,
    );
    const allocatedIds = new Set(
      (sqlite.prepare("SELECT platform_transaction_id AS id FROM ordered_reconciliation_allocations WHERE group_id = ?").all(groupId) as Array<{ id: number }>).map((row) => row.id),
    );
    if (!platformIds.length || !bankCount || platformIds.some((id) => !allocatedIds.has(id))) {
      throw new ServiceError(
        "ORDERED_GROUP_INCOMPLETE",
        "该分组仍有平台流水无法对应银行流水，不能直接确认",
        409,
      );
    }
    status = "confirmed";
  } else {
    status = action === "reject" ? "rejected" : "ignored";
  }

  sqlite
    .prepare(
      `UPDATE ordered_reconciliation_groups
       SET status = ?, decision_source = 'user', decided_at = CURRENT_TIMESTAMP,
           updated_at = CURRENT_TIMESTAMP WHERE id = ?`,
    )
    .run(status, groupId);
  audit(sqlite, groupId, action, group, { status });
  return { review: { id: groupId, status } };
}
