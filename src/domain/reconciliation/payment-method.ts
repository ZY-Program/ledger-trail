export type BankInstitution = "ccb" | "icbc";

export interface BankCardReference {
  institution: BankInstitution;
  last4: string;
}

export interface BankCardPaymentEvidence {
  cards: BankCardReference[];
  hasAmbiguousBalanceFunding: boolean;
  isSingleCard: boolean;
}

const AMBIGUOUS_BALANCE_FUNDING = /\u4f59\u989d\u5b9d|\u4f59\u989d|\u82b1\u5457|\u96f6\u94b1\u901a|\u96f6\u94b1|\u4eb2\u60c5\u5361|\u5148\u7528\u540e\u4ed8/u;

export function bankCardPaymentEvidence(value?: string | null): BankCardPaymentEvidence {
  const cards = new Map<string, BankCardReference>();
  if (value) {
    const tailPattern = /[\(\uff08]?(\d{4})[\)\uff09]?/g;
    for (const match of value.matchAll(tailPattern)) {
      const index = match.index ?? 0;
      const context = value.slice(Math.max(0, index - 28), index + match[0].length);
      const institution = /\u5efa\u8bbe\u94f6\u884c|\u5efa\u884c|\bccb\b/iu.test(context)
        ? "ccb"
        : /\u5de5\u5546\u94f6\u884c|\u5de5\u884c|\bicbc\b/iu.test(context)
          ? "icbc"
          : undefined;
      if (!institution) continue;
      const card = { institution, last4: match[1] } satisfies BankCardReference;
      cards.set(`${institution}:${match[1]}`, card);
    }
  }
  const result = [...cards.values()];
  const hasAmbiguousBalanceFunding = Boolean(value && AMBIGUOUS_BALANCE_FUNDING.test(value));
  return { cards: result, hasAmbiguousBalanceFunding, isSingleCard: result.length === 1 && !hasAmbiguousBalanceFunding };
}
