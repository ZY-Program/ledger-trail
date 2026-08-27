import type { ReviewKind, ReviewStatus } from "@/domain/ledger/contracts";
import { transaction, readSnapshot } from "@/infrastructure/sqlite";
import { readReviews } from "@/infrastructure/sqlite/reviews/read";
import { persistReviewDecision } from "@/infrastructure/sqlite/reviews/decision-store";
import { ReviewStoreError } from "@/infrastructure/sqlite/reviews/errors";
import { ServiceError } from "@/application/errors";

export function listReviews(status: ReviewStatus | "all" = "pending", kind: ReviewKind | "all" = "all") {
  return readSnapshot(db => readReviews(db, status, kind));
}

export function decideReviewGroup(
  groupId: number, action: "confirm" | "reject" | "ignore",
  options: { reviewKind?: ReviewKind; candidateBankTransactionId?: number; databasePath?: string } = {},
) {
  try {
    return transaction(db => persistReviewDecision(db, groupId, action, options), { path: options.databasePath });
  } catch (error) {
    if (error instanceof ReviewStoreError) throw new ServiceError(error.code, error.message, error.status);
    throw error;
  }
}
