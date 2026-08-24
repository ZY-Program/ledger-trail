import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { ServiceError, asServiceError } from "@/application/errors";

export function apiError(error: unknown): NextResponse {
  if (error instanceof ZodError) {
    return NextResponse.json({ error: { code: "VALIDATION_ERROR", message: "请求参数无效", details: error.flatten() } }, { status: 400 });
  }
  const serviceError = asServiceError(error);
  return NextResponse.json(
    { error: { code: serviceError.code, message: serviceError.message, details: serviceError.details } },
    { status: serviceError.status },
  );
}

/** The local browser workflow uses same-origin writes; CLI requests may omit Origin. */
export function requireSameOrigin(request: Request): void {
  const origin = request.headers.get("origin");
  const expected = new URL(request.url).origin;
  if ((origin && origin !== expected) || request.headers.get("sec-fetch-site") === "cross-site") {
    throw new ServiceError("ORIGIN_NOT_ALLOWED", "仅允许从本账本页面提交修改", 403);
  }
}

export async function jsonInput(request: Request): Promise<unknown> {
  requireSameOrigin(request);
  try { return await request.json(); }
  catch { throw new ServiceError("VALIDATION_ERROR", "请求正文不是有效 JSON"); }
}
