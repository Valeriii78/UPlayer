import { NextRequest, NextResponse } from "next/server";
import {
  jamendoArtistTracks,
  jamendoByTag,
  jamendoEnabled,
  jamendoPopular,
  jamendoSearch,
} from "@/lib/jamendo";

export const dynamic = "force-dynamic";

/**
 * Proxy for Jamendo (fourth source — full CC tracks).
 * Activated by the JAMENDO_CLIENT_ID env variable (free key from
 * https://devportal.jamendo.com). Without the key every data endpoint
 * answers 503 and /status reports { enabled: false } so the UI hides it.
 *
 *   /api/jamendo/status            -> { enabled }
 *   /api/jamendo/search?q=...      -> track search
 *   /api/jamendo/popular?limit=    -> popular this week
 *   /api/jamendo/artist?id=...     -> tracks of one artist
 *   /api/jamendo/tag?name=...      -> tracks by genre tag
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  const head = path[0];
  const sp = request.nextUrl.searchParams;

  if (head === "status") {
    return NextResponse.json(
      { enabled: jamendoEnabled() },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  if (!jamendoEnabled()) {
    return NextResponse.json({ error: "Jamendo source is disabled (no client id)" }, { status: 503 });
  }

  try {
    let results;
    const cacheHeader = { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" };

    if (head === "search") {
      const q = (sp.get("q") ?? "").trim();
      if (!q) return NextResponse.json({ results: [] });
      results = await jamendoSearch(q, Number(sp.get("limit") ?? 30));
    } else if (head === "popular") {
      results = await jamendoPopular(Number(sp.get("limit") ?? 12));
    } else if (head === "artist") {
      results = await jamendoArtistTracks(sp.get("id") ?? "", Number(sp.get("limit") ?? 40));
    } else if (head === "tag") {
      results = await jamendoByTag(sp.get("name") ?? "", Number(sp.get("limit") ?? 25));
    } else {
      return NextResponse.json({ error: "Unknown jamendo endpoint" }, { status: 404 });
    }

    return NextResponse.json({ results }, { headers: cacheHeader });
  } catch {
    return NextResponse.json({ error: "Jamendo upstream unavailable" }, { status: 502 });
  }
}
