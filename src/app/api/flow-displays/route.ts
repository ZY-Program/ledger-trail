import { NextResponse } from "next/server";

import { apiError } from "@/presentation/http/api";
import { listFlowDisplays } from "@/application/accounts/flow-displays";

export const runtime = "nodejs";

export function GET() {
  try {
    return NextResponse.json(listFlowDisplays());
  } catch (error) {
    return apiError(error);
  }
}
