import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { apiError, jsonInput } from "@/presentation/http/api";
import { decideReviewGroup } from "@/application/reviews/decide";

export const runtime = "nodejs";

const bodySchema = z.object({
  action: z.enum(["confirm", "reject", "ignore"]),
  reviewKind: z.enum(["ordered", "flow_pair", "investment_pair"]).optional(),
  candidateBankTransactionId: z.number().int().positive().optional(),
});

export async function POST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  try {
    const { id } = await context.params;
    const reviewId = z.coerce.number().int().positive().parse(id);
    const input = bodySchema.parse(await jsonInput(request));
    return NextResponse.json(decideReviewGroup(reviewId, input.action, input));
  } catch (error) {
    return apiError(error);
  }
}
