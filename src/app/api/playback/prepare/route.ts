import { NextRequest, NextResponse } from "next/server";
import { prepareFull } from "@/lib/yt-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Vercel Hobby caps a lambda at 60 s — give yt-dlp the whole budget
export const maxDuration = 60;

/**
 * POST /api/playback/prepare  {artist, title, duration?}
 * Queue a server-side full-track render (yt-dlp → MP3 192 kbps).
 * Instant `{status:"done"}` when the file is already cached.
 */
export async function POST(request: NextRequest) {
  let body: { artist?: unknown; title?: unknown; duration?: unknown };
  try {
    body = (await request.json()) as typeof body;
  } catch {
    return NextResponse.json({ error: "Bad json" }, { status: 400 });
  }

  const artist = typeof body.artist === "string" ? body.artist.trim().slice(0, 200) : "";
  const title = typeof body.title === "string" ? body.title.trim().slice(0, 200) : "";
  const duration = typeof body.duration === "number" ? body.duration : undefined;

  if (!artist || !title) {
    return NextResponse.json({ error: "artist and title are required" }, { status: 400 });
  }

  const r = await prepareFull(artist, title, duration);
  return NextResponse.json(r, { headers: { "Cache-Control": "no-store" } });
}
