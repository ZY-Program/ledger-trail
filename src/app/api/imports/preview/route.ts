import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

import { previewImport, recoverImport } from "@/application/imports/import";
import { apiError, requireSameOrigin } from "@/presentation/http/api";
import { ServiceError } from "@/application/errors";

export const runtime = "nodejs";

export async function POST(request: NextRequest) {
  try {
    requireSameOrigin(request);
    const form = await request.formData();
    const files = [...form.values()].filter((value): value is File => value instanceof File);
    if (!files.length) {
      throw new ServiceError("FILES_REQUIRED", "请至少选择一个 CSV、TXT 或 XLSX 账单文件");
    }
    return NextResponse.json(await previewImport(files));
  } catch (error) {
    return apiError(error);
  }
}

export function GET(request: NextRequest) {
  try {
    const id = z.string().uuid().parse(request.nextUrl.searchParams.get("id"));
    return NextResponse.json(recoverImport(id), { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return apiError(error); }
}
