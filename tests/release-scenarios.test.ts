import { afterEach, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { releaseScenarios } from "../scripts/lib/release-scenarios.mjs";
import { GET as statistics } from "@/app/api/statistics/route";
import { GET as transactions } from "@/app/api/transactions/route";
import { GET as reviews } from "@/app/api/reviews/route";
import { PATCH as account } from "@/app/api/accounts/route";
import { POST as preview } from "@/app/api/imports/preview/route";
import { POST as commit } from "@/app/api/imports/commit/route";
import { POST as reconciliation } from "@/app/api/reconciliation/run/route";
import { POST as decision } from "@/app/api/reviews/[id]/decision/route";
import { cleanupTestLedgers, createTestLedger } from "./support/test-ledger";

afterEach(cleanupTestLedgers);

// Run the same external assertions against the real route handlers. These tests
// validate the scenario before the final delivery runs it over HTTP from a ZIP.
async function request(route: string, init?: RequestInit): Promise<Response> {
  const input = new NextRequest(`http://127.0.0.1:3000${route}`, { ...init, signal: init?.signal ?? undefined });
  const pathname = input.nextUrl.pathname;
  if (pathname === "/api/statistics") return statistics(input);
  if (pathname === "/api/transactions") return transactions(input);
  if (pathname === "/api/reviews") return reviews(input);
  if (pathname === "/api/accounts" && input.method === "PATCH") return account(input);
  if (pathname === "/api/imports/preview") return preview(input);
  if (pathname === "/api/imports/commit") return commit(input);
  if (pathname === "/api/reconciliation/run") return reconciliation(input);
  const reviewDecision = pathname.match(/^\/api\/reviews\/(\d+)\/decision$/);
  if (reviewDecision) return decision(input, { params: Promise.resolve({ id: reviewDecision[1] }) });
  throw new Error(`Unexpected synthetic acceptance request ${input.method} ${pathname}`);
}

it("V02 keeps every continuous-write scenario registered", () => {
  expect(releaseScenarios.map(scenario => scenario.id)).toEqual(["M02", "D01", "U01", "R03", "R03-ambiguous", "R04-ordered", "R04", "R05"]);
});

it.each(releaseScenarios)("V02 validates extracted-release scenario $id through application routes", async scenario => {
  createTestLedger("billing-release-scenario-");
  await scenario.run(request);
});
