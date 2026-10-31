import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Server-side lyrics proxy (fixes «Тексты песен не извлекаются»).
 *
 * The client used to hit lrclib.net directly from the browser. That broke in
 * two independent ways: the custom `LRCLIB-User-Agent` header triggers a CORS
 * preflight that lrclib/Cloudflare refuses, and the service itself answers 502
 * from some regions. Now the browser only talks to this same-origin route and
 * the server does the lookups:
 *
 *   1) LRCLIB /api/get  (exact, with duration)   — synced + plain, PRIMARY
 *   2) LRCLIB /api/get  (no duration)
 *   3) LRCLIB /api/search (fuzzy)
 *   4) lyrics.ovh /v1/{artist}/{title}           — plain-text FALLBACK
 *
 * Response shape mirrors an LRCLIB record (plus `source`), so the client
 * `fetchLyrics` stays compatible with both paths.
 */

const LRC = "https://lrclib.net/api";
const TTL = 6 * 60 * 60 * 1000; // found — 6h
const NULL_TTL = 10 * 60 * 1000; // not found — 10 min only: a provider outage
// must not pin «текст не найден» for hours
const cache = new Map<string, { at: number; body: LyricsPayload | null }>();

interface LyricsPayload {
  plainLyrics: string | null;
  syncedLyrics: string | null;
  instrumental: boolean;
  duration: number;
  trackName: string;
  artistName: string;
  source: "lrclib" | "lyricsovh";
}

function cleanTitle(title: string): string {
  return title
    .replace(/\s*[([](official|audio|video|lyric[s]?|remaster[^)\]]*)[)\]]/gi, "")
    .replace(/\s*[-–—]\s*[^(\[]*mix.*$/i, "")
    .trim();
}

async function getJson<T>(url: string, timeoutMs = 9000): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "LRCLIB-User-Agent": "Volna Web (https://volna.local)",
      "User-Agent": "Volna Web/1.0 (https://volna.local)",
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  return (await res.json()) as T;
}

async function fromLrclib(
  artist: string,
  title: string,
  durationSec: number
): Promise<LyricsPayload | null> {
  const tryGet = async (params: string): Promise<LyricsPayload | null> => {
    try {
      const rec = await getJson<LyricsPayload | null>(`${LRC}/get?${params}`);
      return rec && (rec.plainLyrics || rec.syncedLyrics || rec.instrumental) ? { ...rec, source: "lrclib" } : null;
    } catch {
      return null;
    }
  };

  let rec: LyricsPayload | null = null;
  if (durationSec > 0) {
    rec = await tryGet(
      `artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}&album_name=&duration=${Math.round(durationSec)}`
    );
  }
  if (!rec) {
    rec = await tryGet(
      `artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(title)}`
    );
  }
  if (!rec) {
    try {
      const list = await getJson<LyricsPayload[]>(
        `${LRC}/search?q=${encodeURIComponent(`${artist} ${title}`)}`
      );
      rec =
        (durationSec > 0
          ? list.find(
              (r) => Math.abs((r.duration ?? 0) - durationSec) < 6 && (r.plainLyrics || r.syncedLyrics)
            )
          : null) ??
        list.find((r) => r.plainLyrics || r.syncedLyrics) ??
        null;
      if (rec) rec = { ...rec, source: "lrclib" };
    } catch {
      // fall through to lyrics.ovh
    }
  }
  return rec;
}

async function fromLyricsOvh(artist: string, title: string): Promise<LyricsPayload | null> {
  try {
    const data = await getJson<{ lyrics?: string }>(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(title)}`,
      12000
    );
    const text = (data.lyrics ?? "").replace(/\r\n/g, "\n").trim();
    if (!text || text.toLowerCase().startsWith("we couldn't find")) return null;
    return {
      plainLyrics: text,
      syncedLyrics: null,
      instrumental: false,
      duration: 0,
      trackName: title,
      artistName: artist,
      source: "lyricsovh",
    };
  } catch {
    return null;
  }
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const artist = (sp.get("artist") ?? "").trim().slice(0, 120);
  const rawTitle = (sp.get("title") ?? "").trim().slice(0, 160);
  const duration = Math.max(0, Math.round(Number(sp.get("duration") ?? "0") || 0));

  if (!artist || !rawTitle) {
    return NextResponse.json({ error: "artist and title are required" }, { status: 400 });
  }

  const title = cleanTitle(rawTitle);
  const key = `${artist.toLowerCase()}|${title.toLowerCase()}|${duration}`;

  const hit = cache.get(key);
  const ttl = hit?.body ? TTL : NULL_TTL;
  if (hit && Date.now() - hit.at < ttl) {
    return NextResponse.json(hit.body, {
      // found lyrics are stable — cache a day; «not found» must never stick,
      // a shared cache would otherwise pin the miss for an hour
      headers: {
        "Cache-Control": hit.body ? "public, max-age=86400" : "no-store",
      },
    });
  }

  let body: LyricsPayload | null = await fromLrclib(artist, title, duration);
  if (!body) body = await fromLyricsOvh(artist, title);

  cache.set(key, { at: Date.now(), body });
  if (cache.size > 600) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
    for (const [k] of oldest) cache.delete(k);
  }

  return NextResponse.json(body, {
    headers: { "Cache-Control": body ? "public, max-age=86400" : "no-store" },
  });
}
