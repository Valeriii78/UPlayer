import { NextRequest, NextResponse } from "next/server";
import { radioSearch, radioTop } from "@/lib/radio";

export const dynamic = "force-dynamic";

/**
 * Proxy for Radio Browser (third source — live radio, no API key):
 *   /api/radio/search?q=...&tag=...&limit=30  -> station search
 *   /api/radio/top?limit=12                   -> most clicked stations
 * Audio itself is streamed by the browser straight from each station's stream URL.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  const head = path[0];
  const sp = request.nextUrl.searchParams;

  try {
    if (head === "search") {
      const stations = await radioSearch({
        q: sp.get("q") ?? undefined,
        tag: sp.get("tag") ?? undefined,
        limit: Number(sp.get("limit") ?? 30),
      });
      return NextResponse.json(
        { stations },
        { headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" } }
      );
    }

    if (head === "top") {
      const stations = await radioTop(Number(sp.get("limit") ?? 12));
      return NextResponse.json(
        { stations },
        { headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" } }
      );
    }

    return NextResponse.json({ error: "Unknown radio endpoint" }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "Radio Browser unavailable" }, { status: 502 });
  }
}
