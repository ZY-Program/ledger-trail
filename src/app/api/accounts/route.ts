import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { apiError, jsonInput, requireSameOrigin } from "@/presentation/http/api";
import { archiveAccount, createAccount, listAccounts, updateAccount } from "@/application/accounts/accounts";

export const runtime = "nodejs";

const source = z.enum(["wechat", "alipay", "ccb_debit", "icbc_debit", "icbc_credit_unionpay", "icbc_credit_visa"]);
const createSchema = z.object({
  name: z.string().trim().min(1).max(100),
  kind: z.enum(["asset", "liability"]),
  source: source.nullable().optional(),
  institution: z.string().max(100).nullable().optional(),
  accountHint: z.string().max(100).nullable().optional(),
  currency: z.string().length(3).optional(),
  isDefault: z.boolean().optional(),
});
const updateSchema = createSchema.partial().extend({
  id: z.number().int().positive(),
  isArchived: z.boolean().optional(),
});

export function GET() {
  try { return NextResponse.json({ items: listAccounts() }); }
  catch (error) { return apiError(error); }
}

export async function POST(request: NextRequest) {
  try { return NextResponse.json({ item: createAccount(createSchema.parse(await jsonInput(request))) }, { status: 201 }); }
  catch (error) { return apiError(error); }
}

export async function PATCH(request: NextRequest) {
  try { return NextResponse.json({ item: updateAccount(updateSchema.parse(await jsonInput(request))) }); }
  catch (error) { return apiError(error); }
}

export function DELETE(request: NextRequest) {
  try {
    requireSameOrigin(request);
    archiveAccount(z.coerce.number().int().positive().parse(request.nextUrl.searchParams.get("id")));
    return new NextResponse(null, { status: 204 });
  } catch (error) {
    return apiError(error);
  }
}
