import { isBankTransferEvidence } from "@/domain/ledger/flow-display";

import type { BankTransferPair, FlowPairCandidate } from "./flow-pair-types";

export function matchBankTransfers(rows: FlowPairCandidate[]): BankTransferPair[] {
  const groups = new Map<string, FlowPairCandidate[]>();
  for (const row of rows) {
    if (!isBankTransferEvidence(row)) continue;
    const key = [row.occurredAt.slice(0, 10), row.currency, row.amountMinor].join("|");
    groups.set(key, [...(groups.get(key) ?? []), row]);
  }

  const pairs: BankTransferPair[] = [];
  for (const group of groups.values()) {
    const outgoing = group.filter((row) => row.flowDirection === "out");
    const incoming = group.filter((row) => row.flowDirection === "in");
    if (outgoing.length !== 1 || incoming.length !== 1) continue;
    if (outgoing[0].accountId === incoming[0].accountId) continue;
    pairs.push({ outgoingId: outgoing[0].id, incomingId: incoming[0].id });
  }
  return pairs;
}
