import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { apiError } from "@/presentation/http/api";
import { listReviews } from "@/application/reviews/decide";
import { reviewQueue } from "@/application/reviews/queue";

export const runtime = "nodejs";

const statusSchema = z.enum(["pending", "auto_confirmed", "confirmed", "rejected", "ignored", "all"]);
const kindSchema = z.enum(["ordered", "flow_pair", "investment_pair", "all"]);
const viewSchema = z.enum(["queue"]).optional();

export function GET(request: NextRequest) {
  try {
    const status = statusSchema.parse(request.nextUrl.searchParams.get("status") ?? "pending");
    const kind = kindSchema.parse(request.nextUrl.searchParams.get("kind") ?? "all");
    const view = viewSchema.parse(request.nextUrl.searchParams.get("view") ?? undefined);
    const items = listReviews(status, kind);
    return NextResponse.json({ items: view === "queue" ? reviewQueue(items) : items });
  } catch (error) {
    return apiError(error);
  }
}
