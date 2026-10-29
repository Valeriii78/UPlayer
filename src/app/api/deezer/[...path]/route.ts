import { NextRequest, NextResponse } from "next/server";
import {
  deezerArtistRadio,
  deezerArtistTop,
  deezerChart,
  deezerReachable,
  deezerSearch,
} from "@/lib/deezer";

export const dynamic = "force-dynamic";

/**
 * Proxy for the Deezer source (30-second previews, no API key).
 * When Deezer blocks the hosting IP the /status probe answers
 * { enabled: false } and the UI hides the source automatically.
 *
 *   /api/deezer/status           -> { enabled }
 *   /api/deezer/search?q=...     -> track search
 *   /api/deezer/chart?limit=...  -> global chart
 *   /api/deezer/artist?id=...    -> artist top
 *   /api/deezer/radio?id=...     -> artist-based flow mix (similar)
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  const head = path[0] ?? "";
  const sp = request.nextUrl.searchParams;

  try {
    if (head === "status") {
      const enabled = await deezerReachable();
      return NextResponse.json({ enabled }, { headers: { "Cache-Control": "no-store" } });
    }

    if (head === "search") {
      const q = (sp.get("q") ?? "").trim();
      if (!q) return NextResponse.json({ results: [] });
      const results = await deezerSearch(q, Number(sp.get("limit") ?? 30));
      return NextResponse.json({ results }, {
        headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=1800" },
      });
    }

    if (head === "chart") {
      const results = await deezerChart(Number(sp.get("limit") ?? 12));
      return NextResponse.json({ results }, {
        headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" },
      });
    }

    if (head === "artist") {
      const results = await deezerArtistTop(sp.get("id") ?? "", Number(sp.get("limit") ?? 30));
      return NextResponse.json({ results }, {
        headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" },
      });
    }

    if (head === "radio") {
      const results = await deezerArtistRadio(sp.get("id") ?? "", Number(sp.get("limit") ?? 25));
      return NextResponse.json({ results }, {
        headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" },
      });
    }

    return NextResponse.json({ error: "Unknown deezer endpoint" }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "Deezer upstream unavailable" }, { status: 502 });
  }
}
