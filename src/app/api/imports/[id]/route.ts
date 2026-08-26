import { NextResponse } from "next/server";
import { z } from "zod";
import { getImportBatch } from "@/application/imports/import";
import { apiError } from "@/presentation/http/api";
import { ServiceError } from "@/application/errors";

export const runtime = "nodejs";

export function GET(_request: Request, context: { params: Promise<{ id: string }> }) {
  return context.params
    .then(({ id }) => {
      const batch = getImportBatch(z.coerce.number().int().positive().parse(id));
      if (!batch) throw new ServiceError("IMPORT_NOT_FOUND", "导入批次不存在", 404);
      return NextResponse.json(batch);
    })
    .catch(apiError);
}
