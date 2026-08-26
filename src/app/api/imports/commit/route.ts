import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { apiError, jsonInput } from "@/presentation/http/api";
import { commitImport } from "@/application/imports/import";

export const runtime = "nodejs";
const body = z.object({
  previewId: z.string().uuid(),
  accountMappings: z.record(z.string(), z.number().int().positive()).optional(),
});

export async function POST(request: NextRequest) {
  try {
    const input = body.parse(await jsonInput(request));
    const result = commitImport(input.previewId, { accountMappings: input.accountMappings });
    return NextResponse.json({
      ...result,
      fileResults: result.files,
      files: result.files.length,
      inserted: result.insertedRows,
      duplicates: result.duplicateRows,
      rejected: result.rejectedRows,
    }, { status: 201 });
  } catch (error) { return apiError(error); }
}
