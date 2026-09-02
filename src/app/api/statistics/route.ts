import { NextRequest, NextResponse } from "next/server";
import { apiError } from "@/presentation/http/api";
import { getStatistics } from "@/application/statistics/read";

export const runtime = "nodejs";

export function GET(request: NextRequest) {
  try {
    const q = request.nextUrl.searchParams;
    return NextResponse.json(getStatistics({ currency: q.get("currency") ?? undefined, from: q.get("from") ?? undefined, to: q.get("to") ?? undefined }));
  } catch (error) { return apiError(error); }
}
