import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Download proxy: re-serves a whitelisted audio URL with Content-Disposition,
 * so the browser saves the file instead of playing it.
 * Only trusted source hosts are allowed (no open proxy).
 */
const ALLOWED_HOST_SUFFIXES = [
  "audius.co",
  "archive.org",
  "jamendo.com",
  "deezer.com",
  "dzcdn.net",
  // Apple catalog previews (itunes) + artwork/CDN hosts — needed so Apple
  // chart tracks can be saved offline through the proxy
  "itunes.apple.com",
  "mzstatic.com",
  // Audius content nodes resolved from discovery redirects
  "bdnodes.net",
  "eth-phoenix-infura.com",
  "ephemeral.dev",
  "phoenix.infura.win",
];

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const rawUrl = sp.get("url");
  const name = (sp.get("name") ?? "track").slice(0, 100);

  if (!rawUrl) {
    return NextResponse.json({ error: "Missing url" }, { status: 400 });
  }

  let parsed: URL;
  try {
    parsed = new URL(rawUrl);
  } catch {
    return NextResponse.json({ error: "Bad url" }, { status: 400 });
  }

  if (parsed.protocol !== "https:" || !ALLOWED_HOST_SUFFIXES.some((s) => parsed.hostname === s || parsed.hostname.endsWith(`.${s}`))) {
    return NextResponse.json({ error: "Host not allowed" }, { status: 403 });
  }

  try {
    const upstream = await fetch(parsed.toString(), {
      signal: AbortSignal.timeout(60_000),
      headers: { "User-Agent": "VOLNA-FreeMusic/1.0" },
    });
    if (!upstream.ok || !upstream.body) {
      return NextResponse.json({ error: "Upstream unavailable" }, { status: 502 });
    }
    const safeName = name.replace(/[^\p{L}\p{N} _-]+/gu, "").trim() || "track";
    return new NextResponse(upstream.body, {
      headers: {
        "Content-Type": upstream.headers.get("content-type") ?? "audio/mpeg",
        "Content-Disposition": `attachment; filename*=UTF-8''${encodeURIComponent(safeName)}.mp3`,
        "Cache-Control": "no-store",
      },
    });
  } catch {
    return NextResponse.json({ error: "Download failed" }, { status: 502 });
  }
}
