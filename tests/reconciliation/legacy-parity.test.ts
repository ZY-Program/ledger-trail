import { describe, expect, it } from "vitest";
import { matchBankTransfers } from "@/domain/reconciliation/bank-transfer-matcher";
import { matchInvestmentFlows } from "@/domain/reconciliation/investment-flow-matcher";
import { matchPlatformBankFlows } from "@/domain/reconciliation/platform-bank-flow-matcher";
import { accounts, flowRow, investment, withdrawal, withdrawalBank } from "./fixtures";

// These fixtures record source behavior for follow-up, not recommended new rules.
describe("legacy parity counterexamples", () => {
  it("preserves transfer pairing when one source record is flagged as a possible duplicate", () => {
    expect(matchBankTransfers([flowRow({ possibleDuplicate: 1 }), flowRow({ id: 2, accountId: 11, flowDirection: "in" })]))
      .toEqual([{ outgoingId: 1, incomingId: 2 }]);
  });

  it.each([0, -100])("preserves a transfer pair with the legacy nonpositive amount %i", (amountMinor) => {
    expect(matchBankTransfers([flowRow({ amountMinor }), flowRow({ id: 2, accountId: 11, flowDirection: "in", amountMinor })]))
      .toEqual([{ outgoingId: 1, incomingId: 2 }]);
  });

  it("preserves a unique claim overlapping another withdrawal's ambiguous candidates", () => {
    const drafts = matchPlatformBankFlows({ accounts, rows: [
      withdrawal(), withdrawal({ id: 2, amountMinor: 9_990 }),
      withdrawalBank({ amountMinor: 9_990 }), withdrawalBank({ id: 102 }),
    ] });
    expect(drafts.map((draft) => [draft.platform.id, draft.status, draft.selectedBankId, draft.issueCode])).toEqual([
      [1, "pending", undefined, "ambiguous_candidates"], [2, "auto_confirmed", 101, undefined],
    ]);
  });

  it("preserves zero-amount investment pairing from the source strategy", () => {
    expect(matchInvestmentFlows({ accounts, rows: [investment({ amountMinor: 0 }), flowRow({ id: 101, amountMinor: 0 })] })[0])
      .toMatchObject({ status: "auto_confirmed", selectedBankId: 101 });
  });
});
