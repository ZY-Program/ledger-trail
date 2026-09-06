import { NextResponse } from "next/server";
import { z } from "zod";
import { resetAllowed, resetLedgerDatabase } from "@/application/accounts/reset";
import { ServiceError } from "@/application/errors";
import { apiError, jsonInput } from "@/presentation/http/api";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export function GET() {
  return NextResponse.json({ allowed: resetAllowed() }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    // Reject before parsing body or opening a connection in production.
    if (!resetAllowed()) throw new ServiceError("RESET_DISABLED", "清空仅可在显式启用的本地开发模式使用", 403);
    z.object({ confirmation: z.literal("CLEAR_LEDGER") }).parse(await jsonInput(request));
    return NextResponse.json({ ok: true, result: resetLedgerDatabase() });
  } catch (error) { return apiError(error); }
}
