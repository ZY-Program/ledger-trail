import { expect, it } from "vitest";
import { matchInvestmentFlows } from "@/domain/reconciliation/investment-flow-matcher";
import { matchPlatformBankFlows } from "@/domain/reconciliation/platform-bank-flow-matcher";
import { accounts, flowRow, investment, withdrawal, withdrawalBank } from "./reconciliation/fixtures";
import { readableIssue } from "@/presentation/client/review-issue";

it("uses human-readable issue labels without altering legacy stored evidence", () => {
  expect(readableIssue("?????", "source_changed")).toContain("重新复核");
  expect(readableIssue("??????", "shared_candidate")).toContain("同一银行候选");
  expect(readableIssue("????", "ambiguous_candidates")).toContain("选择");
  expect(readableIssue("原始提示", "source_changed")).toBe("原始提示");
  expect(readableIssue("???", "unknown")).toBeUndefined();
});

it.each([
  {
    kind: "withdrawal", match: matchPlatformBankFlows,
    rows: [withdrawal(), withdrawalBank({ amountMinor: 9_990 }), withdrawalBank({ id: 102 })],
  },
  {
    kind: "recharge", match: matchPlatformBankFlows,
    rows: [
      withdrawal({ statementType: "零钱充值", description: "" }),
      flowRow({ id: 101, statementType: "充值" }), flowRow({ id: 102, statementType: "充值" }),
    ],
  },
  {
    kind: "investment_in", match: matchInvestmentFlows,
    rows: [investment(), flowRow({ id: 101 }), flowRow({ id: 102 })],
  },
])("U01 presents the actual $kind ambiguity to the reviewer", ({ kind, match, rows }) => {
  const [draft] = match({ accounts, rows });
  expect(draft).toMatchObject({ flowKind: kind, issueCode: "ambiguous_candidates", status: "pending" });
  expect(draft.candidates.map(row => row.id)).toEqual([101, 102]);
  expect(draft.issueMessage).toMatch(/2 条.*选择/);
  if (kind === "withdrawal") expect(draft.issueMessage).toContain("0.1%");
  expect(readableIssue(draft.issueMessage, draft.issueCode)).toContain("选择");
});

it("U01 writes a readable explanation for competing withdrawals", () => {
  const drafts = matchPlatformBankFlows({ accounts, rows: [withdrawal(), withdrawal({ id: 2 }), withdrawalBank()] });
  expect(drafts).toHaveLength(2);
  for (const draft of drafts) {
    expect(draft.issueCode).toBe("shared_candidate");
    expect(draft.issueMessage).toContain("同一银行候选");
  }
});

it("U01 replaces legacy candidate placeholders but preserves readable counts, rates and questions", () => {
  const code = "ambiguous_candidates";
  expect(readableIssue("?? 2 ???????????????? 0.1% ???????????????", code)).toContain("选择");
  expect(readableIssue(" ？？ 12 ？？？ ", code)).toContain("选择");
  for (const text of ["有 2 条候选，费率为 0.1%？", "2?", "0.1%", "?? 2 条银行流水"]) {
    expect(readableIssue(text, code)).toBe(text);
  }
});
