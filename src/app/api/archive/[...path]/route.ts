import { NextRequest, NextResponse } from "next/server";
import { archivePlayback, archiveSearch } from "@/lib/archive";

export const dynamic = "force-dynamic";

/**
 * Proxy for Internet Archive (second music source):
 *   /api/archive/search?q=...&rows=40&page=1   -> advancedsearch.json
 *   /api/archive/metadata/{identifier}         -> resolved best MP3 + duration
 * Audio itself is streamed by the browser straight from archive.org.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  const [head, ...rest] = path;

  try {
    if (head === "search") {
      const sp = request.nextUrl.searchParams;
      const result = await archiveSearch({
        q: sp.get("q") ?? undefined,
        creator: sp.get("creator") ?? undefined,
        rows: Number(sp.get("rows") ?? 30),
        page: Number(sp.get("page") ?? 1),
      });
      return NextResponse.json(result, {
        headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=600" },
      });
    }

    if (head === "metadata" && rest.length === 1) {
      const identifier = decodeURIComponent(rest[0]);
      const playback = await archivePlayback(identifier);
      if (!playback) {
        return NextResponse.json({ error: "No playable MP3 in this item" }, { status: 404 });
      }
      return NextResponse.json(playback, {
        headers: { "Cache-Control": "public, max-age=600, stale-while-revalidate=3600" },
      });
    }

    return NextResponse.json({ error: "Unknown archive endpoint" }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "Archive upstream unavailable" }, { status: 502 });
  }
}
