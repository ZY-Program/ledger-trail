import type { ReviewItem, ReviewQueueItem } from "@/domain/ledger/contracts";
import { addMinor } from "@/domain/ledger/money";

/** Gross platform evidence for the queue label. Signed matching amounts stay separate. */
export function reviewQueue(items: ReviewItem[]): ReviewQueueItem[] {
  return items.map(item => ({
    ...item,
    amountMinor: item.flowPair
      ? addMinor(0, item.flowPair.amountMinor)
      : item.ordered.platform.reduce((sum, row) => addMinor(sum, row.amountMinor), 0),
  }));
}
