import { NextRequest, NextResponse } from "next/server";
import { audiusJson, audiusStreamLocation } from "@/lib/audius";

export const dynamic = "force-dynamic";

/**
 * Transparent proxy for the Audius public API:
 *   /api/audius/v1/tracks/trending?time=week  ->  https://<host>/v1/tracks/trending?app_name=...
 * The /stream endpoint is special-cased: we redirect (302) the browser to the
 * resolved CDN node so audio bytes never travel through this server.
 */
export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ path: string[] }> }
) {
  const { path } = await params;
  const apiPath = "/" + path.map(encodeURIComponent).join("/");

  const incoming = request.nextUrl.searchParams;
  const query: Record<string, string | undefined> = {};
  incoming.forEach((value, key) => {
    if (key !== "app_name") query[key] = value;
  });

  // Streaming: /v1/tracks/:id/stream
  if (path.length === 4 && path[1] === "tracks" && path[3] === "stream") {
    const result = await audiusStreamLocation(apiPath);

    if (result.ok && result.redirectLocation) {
      return NextResponse.redirect(result.redirectLocation, 302);
    }
    if (result.ok && result.body) {
      return new NextResponse(result.body, {
        status: 200,
        headers: {
          "Content-Type": result.contentType ?? "audio/mpeg",
          "Cache-Control": "public, max-age=3600",
        },
      });
    }
    return NextResponse.json(
      { error: "Stream unavailable" },
      { status: 502 }
    );
  }

  // Regular JSON endpoint
  const result = await audiusJson(apiPath, query);
  if (!result.ok || result.json === undefined) {
    return NextResponse.json(
      { error: "Audius upstream unavailable" },
      { status: 502 }
    );
  }

  return NextResponse.json(result.json, {
    headers: { "Cache-Control": "public, max-age=120, stale-while-revalidate=600" },
  });
}
