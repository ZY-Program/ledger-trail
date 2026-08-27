import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { apiError } from "@/presentation/http/api";
import { listReviews } from "@/application/reviews/decide";

export const runtime = "nodejs";

const statusSchema = z.enum(["pending", "auto_confirmed", "confirmed", "rejected", "ignored", "all"]);
const kindSchema = z.enum(["ordered", "flow_pair", "investment_pair", "all"]);

export function GET(request: NextRequest) {
  try {
    const status = statusSchema.parse(request.nextUrl.searchParams.get("status") ?? "pending");
    const kind = kindSchema.parse(request.nextUrl.searchParams.get("kind") ?? "all");
    return NextResponse.json({ items: listReviews(status, kind) });
  } catch (error) {
    return apiError(error);
  }
}
