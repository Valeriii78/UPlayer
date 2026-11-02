import { NextResponse } from "next/server";
import { BUILD_STAMP } from "@/lib/build-info";

export const dynamic = "force-dynamic";

/**
 * GET /api/build-stamp → { stamp }
 * Lets a long-lived Mini App session detect that a newer build was
 * deployed and offer an in-app reload instead of silently running stale code.
 */
export async function GET() {
  return NextResponse.json(
    { stamp: BUILD_STAMP },
    { headers: { "Cache-Control": "no-store" } }
  );
}
