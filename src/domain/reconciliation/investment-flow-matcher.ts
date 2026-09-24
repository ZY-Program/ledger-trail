import { classifyFlowDisplay, pairedPlatformBankFlowEvidence } from "@/domain/ledger/flow-display";

import { accountIdsByCard, finalizePairDrafts, investmentBankCardEvidence, sourceInstitution } from "./flow-pair-helpers";
import type { FlowPairDraft, FlowPairDraftBase, FlowPairMatchInput } from "./flow-pair-types";

export function matchInvestmentFlows(input: FlowPairMatchInput): FlowPairDraft[] {
  const accountIds = accountIdsByCard(input.accounts);
  const bankRows = input.rows.filter((row) => (
    sourceInstitution(row.source)
    && !row.possibleDuplicate
    && !pairedPlatformBankFlowEvidence(row)
    && row.status !== "failed"
    && row.status !== "closed"
  ));
  const bases: FlowPairDraftBase[] = [];

  for (const platform of input.rows) {
    if ((platform.source !== "wechat" && platform.source !== "alipay") || platform.possibleDuplicate) continue;
    const display = classifyFlowDisplay(platform);
    if (display !== "investment_in" && display !== "investment_out") continue;

    const cards = investmentBankCardEvidence(platform).cards;
    if (cards.length !== 1) continue;
    const matchingAccountIds = accountIds.get(cards[0].institution + ":" + cards[0].last4) ?? [];
    if (!matchingAccountIds.length) continue;

    const bankDirection = display === "investment_in" ? "out" : "in";
    const candidates = bankRows.filter((bank) => (
      matchingAccountIds.includes(bank.accountId)
      && bank.occurredAt.slice(0, 10) === platform.occurredAt.slice(0, 10)
      && bank.currency === platform.currency
      && bank.amountMinor === platform.amountMinor
      && bank.flowDirection === bankDirection
    ));
    if (!candidates.length) continue;

    const candidateAccountIds = [...new Set(candidates.map((candidate) => candidate.accountId))];
    bases.push({
      flowKind: display,
      platform,
      candidates,
      bankAccountId: candidateAccountIds.length === 1 ? candidateAccountIds[0] : undefined,
    });
  }

  return finalizePairDrafts(
    bases,
    (base) => "investment-pair:" + base.flowKind + ":" + base.platform.id,
    (base) => "?? " + base.candidates.length + " ????????????????????????????",
    input.confirmedAllocations,
  );
}
