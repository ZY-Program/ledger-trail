import { pairedPlatformBankFlowEvidence } from "@/domain/ledger/flow-display";
import { bankCardPaymentEvidence } from "@/domain/reconciliation/payment-method";

import { accountIdsByCard, finalizePairDrafts, matchesPlatformBankFlowAmount } from "./flow-pair-helpers";
import type { FlowPairDraft, FlowPairDraftBase, FlowPairMatchInput } from "./flow-pair-types";

export function matchPlatformBankFlows(input: FlowPairMatchInput): FlowPairDraft[] {
  const accountIds = accountIdsByCard(input.accounts);
  const bankRows = input.rows.flatMap((row) => {
    if (row.possibleDuplicate) return [];
    const evidence = pairedPlatformBankFlowEvidence(row);
    return evidence?.role === "bank" ? [{ row, evidence }] : [];
  });
  const bases: FlowPairDraftBase[] = [];

  for (const platform of input.rows) {
    if (platform.possibleDuplicate) continue;
    const evidence = pairedPlatformBankFlowEvidence(platform);
    if (evidence?.role !== "platform") continue;

    const cards = bankCardPaymentEvidence(platform.paymentMethod).cards;
    let matchingAccountIds: number[] | undefined;
    if (cards.length) {
      if (cards.length !== 1) continue;
      matchingAccountIds = accountIds.get(cards[0].institution + ":" + cards[0].last4) ?? [];
      if (!matchingAccountIds.length) continue;
    }

    const candidates = bankRows.filter(({ row, evidence: bankEvidence }) => (
      bankEvidence.display === evidence.display
      && (matchingAccountIds === undefined || matchingAccountIds.includes(row.accountId))
      && row.occurredAt.slice(0, 10) === platform.occurredAt.slice(0, 10)
      && row.currency === platform.currency
      && matchesPlatformBankFlowAmount(evidence.display, platform.amountMinor, row.amountMinor)
    )).map((candidate) => candidate.row);
    if (!candidates.length) continue;

    const candidateAccountIds = [...new Set(candidates.map((candidate) => candidate.accountId))];
    bases.push({
      flowKind: evidence.display,
      platform,
      candidates,
      bankAccountId: candidateAccountIds.length === 1 ? candidateAccountIds[0] : undefined,
    });
  }

  return finalizePairDrafts(
    bases,
    (base) => "flow-pair:" + base.flowKind + ":" + base.platform.id,
    (base) => base.flowKind === "withdrawal"
      ? "?? " + base.candidates.length + " ???????????????? 0.1% ???????????????"
      : "?? " + base.candidates.length + " ??????????????????????????",
    input.confirmedAllocations,
  );
}
