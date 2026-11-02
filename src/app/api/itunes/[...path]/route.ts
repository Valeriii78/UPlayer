import { NextRequest, NextResponse } from "next/server";
import { itunesCountryChart, itunesSearch, validIso } from "@/lib/itunes";

export const dynamic = "force-dynamic";

/**
 * Proxy for the Apple chart (per-country "top songs", no API key):
 *   /api/itunes/chart?country=ua&limit=30  -> playable top of one country
 *   /api/itunes/search?q=...&country=ua    -> artist radio for chart tracks
 * Rows carry 30-second m4a previews — playable by a plain audio element.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  const head = path[0];
  const sp = request.nextUrl.searchParams;
  const country = sp.get("country") ?? "us";

  if (!validIso(country)) {
    return NextResponse.json({ error: "Bad country code" }, { status: 400 });
  }

  try {
    if (head === "chart") {
      const results = await itunesCountryChart(country, Number(sp.get("limit") ?? 30));
      return NextResponse.json(
        { results },
        { headers: { "Cache-Control": "public, max-age=1800, stale-while-revalidate=86400" } }
      );
    }

    if (head === "search") {
      const q = (sp.get("q") ?? "").trim();
      if (!q) return NextResponse.json({ results: [] });
      const results = await itunesSearch(q, country, Number(sp.get("limit") ?? 30));
      return NextResponse.json(
        { results },
        { headers: { "Cache-Control": "public, max-age=1800, stale-while-revalidate=86400" } }
      );
    }

    return NextResponse.json({ error: "Unknown itunes endpoint" }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "Apple chart unavailable" }, { status: 502 });
  }
}
