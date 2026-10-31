import { NextRequest, NextResponse } from "next/server";
import {
  scCharts,
  scRelatedTracks,
  scResolveStream,
  scResolveUrl,
  scSearchTracks,
  scSearchUsers,
  scUserTracks,
  soundcloudClientId,
  soundcloudConfigured,
} from "@/lib/soundcloud";

export const dynamic = "force-dynamic";

/**
 * Proxy for the SoundCloud source (full tracks).
 *
 *   /api/soundcloud/status            -> { enabled, configured }
 *   /api/soundcloud/search?q=...      -> track search (policy-ALLOW only)
 *   /api/soundcloud/popular?limit=... -> global charts (fallback: search)
 *   /api/soundcloud/artist?q=...      -> user search (artist pages)
 *   /api/soundcloud/usert?id=...      -> tracks of one user
 *   /api/soundcloud/related?id=...    -> related tracks (similar mix)
 *   /api/soundcloud/stream/{id}       -> 302 to the signed HLS playlist
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  const head = path[0] ?? "";
  const sp = request.nextUrl.searchParams;
  const cacheHeader = { "Cache-Control": "public, max-age=120, stale-while-revalidate=1800" };

  try {
    if (head === "status") {
      // enabled = a client id actually resolves (env key wins, else extraction)
      const resolved = await Promise.race([
        soundcloudClientId(),
        new Promise<null>((r) => setTimeout(() => r(null), 12000)),
      ]);
      return NextResponse.json(
        { enabled: Boolean(resolved), configured: soundcloudConfigured() },
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    if (head === "search") {
      const q = (sp.get("q") ?? "").trim();
      if (!q) return NextResponse.json({ results: [] });
      const results = await scSearchTracks(q, Number(sp.get("limit") ?? 30));
      return NextResponse.json({ results }, { headers: cacheHeader });
    }

    if (head === "popular") {
      const limit = Number(sp.get("limit") ?? 12);
      let results = await scCharts(limit).catch(() => []);
      if (results.length === 0) {
        results = await scSearchTracks("house", limit).catch(() => []);
      }
      return NextResponse.json({ results }, { headers: cacheHeader });
    }

    if (head === "artist") {
      const q = (sp.get("q") ?? "").trim();
      if (!q) return NextResponse.json({ users: [] });
      const users = await scSearchUsers(q, Number(sp.get("limit") ?? 8));
      return NextResponse.json({ users }, { headers: cacheHeader });
    }

    if (head === "usert") {
      const id = (sp.get("id") ?? "").trim();
      const results = await scUserTracks(id, Number(sp.get("limit") ?? 30));
      return NextResponse.json({ results }, { headers: cacheHeader });
    }

    if (head === "related") {
      const id = (sp.get("id") ?? "").trim();
      const results = await scRelatedTracks(id, Number(sp.get("limit") ?? 25));
      return NextResponse.json({ results }, { headers: cacheHeader });
    }

    if (head === "resolve") {
      const url = (sp.get("url") ?? "").trim();
      if (!url) return NextResponse.json({ results: [] });
      const results = await scResolveUrl(url);
      return NextResponse.json({ results }, { headers: cacheHeader });
    }

    if (head === "stream" && path[1]) {
      const resolution = await scResolveStream(path[1]);
      if (!resolution) {
        return NextResponse.json({ error: "No playable stream for this track" }, { status: 404 });
      }
      return NextResponse.redirect(resolution.playlistUrl, {
        status: 302,
        headers: { "Cache-Control": "no-store" },
      });
    }

    return NextResponse.json({ error: "Unknown soundcloud endpoint" }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "SoundCloud upstream unavailable" }, { status: 502 });
  }
}
