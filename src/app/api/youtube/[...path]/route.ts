import { NextRequest, NextResponse } from "next/server";
import { ytMatchTrack, ytResolveAudio, ytSearch, ytReachable } from "@/lib/youtube";

export const dynamic = "force-dynamic";
// audio proxying streams for a long time; node runtime keeps the pipe stable
export const maxDuration = 300;

/**
 * YouTube source: Piped mirrors for search, yt-dlp for audio extraction.
 *
 *   /api/youtube/status           -> { enabled }  (cached reachability probe)
 *   /api/youtube/search?q=...     -> music search
 *   /api/youtube/match?artist=&title=&duration= -> best full-track video for
 *                                    a catalog (preview-only) entry
 *   /api/youtube/stream/{videoId} -> audio bytes (proxied: googlevideo URLs
 *                                    are issued for the server's IP)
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
      const enabled = await ytReachable();
      return NextResponse.json({ enabled }, {
        headers: { "Cache-Control": "no-store" },
      });
    }

    if (head === "search") {
      if (!(await ytReachable())) {
        return NextResponse.json({ error: "YouTube search unavailable" }, { status: 503 });
      }
      const q = (sp.get("q") ?? "").trim();
      if (!q) return NextResponse.json({ results: [] });
      const results = await ytSearch(q, Number(sp.get("limit") ?? 30));
      return NextResponse.json({ results }, {
        headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=1800" },
      });
    }

    if (head === "match") {
      const artist = (sp.get("artist") ?? "").trim();
      const title = (sp.get("title") ?? "").trim();
      const duration = Number(sp.get("duration") ?? 0) || undefined;
      if (!artist || !title) {
        return NextResponse.json({ videoId: null, duration: null });
      }
      const hit = await ytMatchTrack(artist, title, duration);
      return NextResponse.json(hit, {
        headers: { "Cache-Control": "public, max-age=3600, stale-while-revalidate=86400" },
      });
    }

    if (head === "stream" && path[1]) {
      const audioUrl = await ytResolveAudio(path[1]);
      if (!audioUrl) {
        return NextResponse.json({ error: "No audio stream available" }, { status: 404 });
      }

      // byte-proxy so range requests (seeking) work regardless of IP binding
      const range = request.headers.get("range");
      const upstream = await fetch(audioUrl, {
        headers: range ? { Range: range } : undefined,
        cache: "no-store",
      });

      if (!upstream.ok && upstream.status !== 206) {
        return NextResponse.json({ error: "Upstream stream failed" }, { status: 502 });
      }

      const headers = new Headers();
      const passthrough = ["content-type", "content-length", "content-range", "accept-ranges"];
      for (const h of passthrough) {
        const v = upstream.headers.get(h);
        if (v) headers.set(h, v);
      }
      if (!headers.has("content-type")) headers.set("content-type", "audio/mp4");
      if (!headers.has("accept-ranges")) headers.set("accept-ranges", "bytes");
      headers.set("Cache-Control", "no-store");

      return new NextResponse(upstream.body, { status: upstream.status, headers });
    }

    return NextResponse.json({ error: "Unknown youtube endpoint" }, { status: 404 });
  } catch {
    return NextResponse.json({ error: "YouTube upstream unavailable" }, { status: 502 });
  }
}
