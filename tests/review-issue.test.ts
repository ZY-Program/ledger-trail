import { expect, it } from "vitest";
import { readableIssue } from "@/presentation/client/review-issue";

it("uses human-readable issue labels without altering legacy stored evidence", () => {
  expect(readableIssue("?????", "source_changed")).toContain("重新复核");
  expect(readableIssue("??????", "shared_candidate")).toContain("同一银行候选");
  expect(readableIssue("????", "ambiguous_candidates")).toContain("选择");
  expect(readableIssue("原始提示", "source_changed")).toBe("原始提示");
  expect(readableIssue("???", "unknown")).toBeUndefined();
});
