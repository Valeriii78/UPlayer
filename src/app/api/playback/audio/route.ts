import { NextRequest, NextResponse } from "next/server";
import { finishedFile, fileSize, openRange } from "@/lib/yt-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Vercel Hobby caps a lambda at 60 s — give yt-dlp the whole budget
export const maxDuration = 60;

/**
 * GET /api/playback/audio?key=… [&dl=1&name=…]
 * Streams a prepared full-track MP3 with HTTP Range support (seeking).
 * `dl=1` adds Content-Disposition so the browser saves the file instead of
 * playing it — this is how «Скачать» hands a real full-length MP3 over.
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const key = sp.get("key") ?? "";
  if (!/^[0-9a-f]{40}$/.test(key)) {
    return NextResponse.json({ error: "Bad key" }, { status: 400 });
  }

  const size = await fileSize(key);
  if (!size) {
    return NextResponse.json({ error: "Not ready" }, { status: 404 });
  }

  const download = sp.get("dl") === "1";
  const rawName = (sp.get("name") ?? "track").slice(0, 100);
  const safeName = rawName.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "track";
  const disposition = `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}.mp3`;

  const range = request.headers.get("range");
  if (range) {
    const m = /bytes=(\d*)-(\d*)/.exec(range);
    if (m) {
      const start = m[1] ? Number.parseInt(m[1], 10) : 0;
      const end = m[2] ? Math.min(Number.parseInt(m[2], 10), size - 1) : size - 1;
      if (Number.isNaN(start) || start >= size || end < start) {
        return new NextResponse(null, {
          status: 416,
          headers: { "Content-Range": `bytes */${size}` },
        });
      }
      const res = await openRange(key, start, end);
      if (!res) return NextResponse.json({ error: "Not ready" }, { status: 404 });
      return new NextResponse(res.stream, {
        status: 206,
        headers: {
          "Content-Type": "audio/mpeg",
          "Content-Length": String(end - start + 1),
          "Content-Range": `bytes ${start}-${end}/${size}`,
          "Accept-Ranges": "bytes",
          "Cache-Control": download ? "no-store" : "public, max-age=604800, immutable",
          ...(download ? { "Content-Disposition": disposition } : {}),
        },
      });
    }
  }

  const res = await openRange(key, 0, size - 1);
  if (!res) return NextResponse.json({ error: "Not ready" }, { status: 404 });
  return new NextResponse(res.stream, {
    status: 200,
    headers: {
      "Content-Type": "audio/mpeg",
      "Content-Length": String(size),
      "Accept-Ranges": "bytes",
      "Cache-Control": download ? "no-store" : "public, max-age=604800, immutable",
      ...(download ? { "Content-Disposition": disposition } : {}),
    },
  });
}
