import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { apiError } from "@/presentation/http/api";
import { listTransactions } from "@/application/transactions/list";

export const runtime = "nodejs";

const source = z.enum(["wechat", "alipay", "ccb_debit", "icbc_debit", "icbc_credit_unionpay", "icbc_credit_visa"]);
const reviewStatus = z.enum(["unmatched", "pending", "auto_confirmed", "confirmed", "rejected", "ignored"]);
const flowDisplay = z.enum(["withdrawal", "recharge", "investment_in", "investment_out", "transfer", "income", "expense", "uncategorized"]);

export function GET(request: NextRequest) {
  try {
    const query = request.nextUrl.searchParams;
    return NextResponse.json(listTransactions({
      from: query.get("from") ?? undefined,
      to: query.get("to") ?? undefined,
      source: query.get("source") ? source.parse(query.get("source")) : undefined,
      reviewStatus: query.get("reviewStatus") ? reviewStatus.parse(query.get("reviewStatus")) : undefined,
      flowDisplay: query.get("flowDisplay") ? flowDisplay.parse(query.get("flowDisplay")) : undefined,
      query: query.get("q") ?? undefined,
      page: query.get("page") ? z.coerce.number().int().positive().parse(query.get("page")) : undefined,
      pageSize: query.get("pageSize") ? z.coerce.number().int().positive().max(200).parse(query.get("pageSize")) : undefined,
    }));
  } catch (error) {
    return apiError(error);
  }
}
