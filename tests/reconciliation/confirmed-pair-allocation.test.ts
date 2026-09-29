import { expect, it } from "vitest";
import { matchInvestmentFlows } from "@/domain/reconciliation/investment-flow-matcher";
import { matchPlatformBankFlows } from "@/domain/reconciliation/platform-bank-flow-matcher";
import { accounts, flowRow, investment, withdrawal, withdrawalBank } from "./fixtures";

it("R05: keeps the other available deposit after excluding a manual claim", () => {
  const drafts = matchPlatformBankFlows({
    accounts,
    confirmedAllocations: [{ platformTransactionId: 1, bankTransactionId: 101 }],
    rows: [withdrawal(), withdrawal({ id: 2 }), withdrawalBank({ amountMinor: 9_990 }), withdrawalBank({ id: 102 })],
  });
  expect(drafts[1]).toMatchObject({
    platform: { id: 2 }, status: "auto_confirmed", selectedBankId: 102, candidates: [{ id: 102 }],
  });
});

it("R05: keeps two new claims pending after both lose a reserved candidate", () => {
  const drafts = matchPlatformBankFlows({
    accounts,
    confirmedAllocations: [{ platformTransactionId: 1, bankTransactionId: 101 }],
    rows: [withdrawal(), withdrawal({ id: 2 }), withdrawal({ id: 3 }), withdrawalBank({ amountMinor: 9_990 }), withdrawalBank({ id: 102 })],
  });
  expect(drafts.slice(1).map(draft => [draft.status, draft.selectedBankId, draft.issueCode])).toEqual([
    ["pending", undefined, "shared_candidate"], ["pending", undefined, "shared_candidate"],
  ]);
});

it("R05: honors a manual claim across withdrawal and investment strategies", () => {
  const drafts = matchInvestmentFlows({
    accounts,
    confirmedAllocations: [{ platformTransactionId: 2, bankTransactionId: 101 }],
    rows: [investment(), flowRow({ id: 101 })],
  });
  expect(drafts).toMatchObject([{
    status: "pending", issueCode: "shared_candidate", candidates: [{ id: 101 }],
  }]);
  expect(drafts[0].selectedBankId).toBeUndefined();
});
