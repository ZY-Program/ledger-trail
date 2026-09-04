import type { NextRequest } from "next/server";
import { exportLedger } from "@/application/export/archive";
import { apiError } from "@/presentation/http/api";

export const runtime = "nodejs";

export async function GET(request: NextRequest): Promise<Response> {
  try {
    const archive = await exportLedger(request.nextUrl.searchParams.get("format") ?? "json");
    return new Response(archive.body, {
      headers: {
        "Content-Type": archive.type,
        "Content-Disposition": `attachment; filename="${archive.name}"`,
        "Cache-Control": "no-store",
      },
    });
  } catch (error) { return apiError(error); }
}
