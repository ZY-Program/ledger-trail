import { NextResponse } from "next/server";
import { apiError, requireSameOrigin } from "@/presentation/http/api";
import { runReconciliation } from "@/application/reconciliation/run";

export const runtime = "nodejs";

export function POST(request: Request) {
  try {
    requireSameOrigin(request);
    return NextResponse.json(runReconciliation());
  } catch (error) { return apiError(error); }
}
