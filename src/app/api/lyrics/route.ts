import { NextRequest, NextResponse } from "next/server";
import { hasCyrillic, similarity, translit } from "@/lib/translit";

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

// Circuit breaker: when lrclib.net answers 502 for our datacenter (regional
// Cloudflare outage), skip its calls entirely for 5 minutes instead of paying
// the extra seconds on EVERY lookup.
let lrcFailStreak = 0;
let lrcSkipUntil = 0;

function noteLrcFail(): void {
  lrcFailStreak += 1;
  if (lrcFailStreak >= 3) {
    lrcSkipUntil = Date.now() + 5 * 60 * 1000;
    lrcFailStreak = 0;
  }
}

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
    // strip YouTube/SC noise: «(Official Video)», «[4K]», «(Премьера клипа, 2025)»,
    // trailing «feat. X» / «ft. X» — none of it ever matches a lyrics DB
    .replace(/\s*[([](official|audio|video|lyric[s]?|remaster[^)\]]*|премьера[^)\]]*|клип|песн[иья][^)\]]*|4k|hd|mv)[)\]]/gi, "")
    .replace(/\s*[-–—]\s*[^(\[]*mix.*$/i, "")
    .replace(/\s*[-–—]?\s*(feat|ft)\.?\s+[^)\]]*$/i, "")
    .trim();
}

/**
 * YouTube search rows carry mangled performers: auto-generated channels end
 * with « - Topic», collaborations keep «feat. …» in the artist part. Lyrics
 * databases are keyed by the plain performer name — clean it before matching.
 */
function cleanArtist(artist: string): string {
  return artist
    .replace(/\s*[-–—]\s*topic\s*$/i, "")
    .replace(/\s*[([]?(feat|ft)\.?\s+[^)\]]*[)\]]?$/i, "")
    .replace(/^["'«»]+|["'«»]+$/g, "")
    .trim();
}

/**
 * A title carrying «(Remix)» / «Live» / «Acoustic Version» almost never has
 * its own lyrics page — the ORIGINAL song does. The variant is tried only
 * after the exact one, so remixes fall back to the base song instead of
 * «не найден».
 */
function titleVariants(title: string): string[] {
  const out = [title];
  const stripped = title
    .replace(/\s*[([][^)\]]*(remix|live|acoustic|cover|karaoke|version|версия|ремикс|микс|mix)[^)\]]*[)\]]/gi, "")
    .replace(/\s*[-–—]\s*(remix|live|acoustic|cover|karaoke|remaster(ed)?|радио-микс|ремикс).*$/gi, "")
    .replace(/\s+[-–—]\s+.*(?:radio|club|extended)\s*edit.*$/gi, "")
    .trim();
  if (stripped && stripped.toLowerCase() !== title.toLowerCase()) out.push(stripped);
  return out;
}

async function getJsonOnce<T>(url: string, timeoutMs: number): Promise<T> {
  const res = await fetch(url, {
    headers: {
      Accept: "application/json",
      "LRCLIB-User-Agent": "UPlayer Web (https://github.com/Valeriii78/UPlayer)",
      "User-Agent": "UPlayer Web/1.0 (https://github.com/Valeriii78/UPlayer)",
    },
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`upstream ${res.status}`);
  return (await res.json()) as T;
}

/**
 * lyrics.ovh is a free single-box community API and its TLS accept is
 * intermittent (connections ETIMEOUT ~half the time from some networks), so
 * every upstream call is retried — this is what makes RU lookups reliable.
 */
async function getJson<T>(url: string, timeoutMs = 7000, attempts = 3): Promise<T> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i += 1) {
    try {
      return await getJsonOnce<T>(url, timeoutMs);
    } catch (e) {
      lastErr = e;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, 250 * (i + 1)));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("upstream failed");
}

async function fromLrclib(
  artist: string,
  title: string,
  durationSec: number
): Promise<LyricsPayload | null> {
  if (Date.now() < lrcSkipUntil) return null; // breaker open — provider is down
  const tryGet = async (params: string): Promise<LyricsPayload | null> => {
    try {
      const rec = await getJson<LyricsPayload | null>(`${LRC}/get?${params}`);
      lrcFailStreak = 0;
      return rec && (rec.plainLyrics || rec.syncedLyrics || rec.instrumental) ? { ...rec, source: "lrclib" } : null;
    } catch {
      noteLrcFail();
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
      lrcFailStreak = 0;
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
      noteLrcFail();
      // fall through to lyrics.ovh
    }
  }
  return rec;
}

interface DeezerHit {
  title?: string;
  duration?: number;
  rank?: number;
  artist?: { name?: string };
}

/**
 * lyrics.ovh chain (covers Russian/Ukrainian catalogs):
 *   1) /v1/{artist}/{title} as-is (Latin titles — «Zivert/Life»)
 *   2) transliterated artist+title (db keyed by Latin spellings)
 *   3) /suggest/{q} (Deezer-backed, Cyrillic-friendly) → canonical names,
 *      matched by artist+title similarity AND track duration (±8s) so a
 *      translated title («Жизнь» → «Life») is verified to be the same song
 *      before its lyrics are served.
 */
async function fromLyricsOvh(
  artist: string,
  title: string,
  durationSec: number
): Promise<LyricsPayload | null> {
  const fetchV1 = async (a: string, t: string): Promise<LyricsPayload | null> => {
    try {
      const data = await getJson<{ lyrics?: string }>(
        `https://api.lyrics.ovh/v1/${encodeURIComponent(a)}/${encodeURIComponent(t)}`,
        6000,
        2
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
  };

  // 1) as-is
  let rec = await fetchV1(artist, title);
  if (rec) return rec;

  // 2) transliterated (only when the strings are Cyrillic)
  if (hasCyrillic(artist) || hasCyrillic(title)) {
    rec = await fetchV1(translit(artist), translit(title));
    if (rec) return rec;
  }

  // 3) canonical match via /suggest
  const suggest = async (q: string): Promise<DeezerHit[]> => {
    try {
      const d = await getJson<{ data?: DeezerHit[] }>(
        `https://api.lyrics.ovh/suggest/${encodeURIComponent(q)}`,
        6000,
        2
      );
      return d.data ?? [];
    } catch {
      return [];
    }
  };

  const pickCanonical = (hits: DeezerHit[]): DeezerHit | null => {
    let best: DeezerHit | null = null;
    let bestScore = 0;
    for (const h of hits) {
      const candArtist = h.artist?.name ?? "";
      const candTitle = h.title ?? "";
      const artistSim = Math.max(
        similarity(artist, candArtist),
        hasCyrillic(artist) ? similarity(translit(artist), candArtist) : 0
      );
      const titleSim = Math.max(
        similarity(title, candTitle),
        hasCyrillic(title) ? similarity(translit(title), candTitle) : 0
      );
      const durOk =
        durationSec > 0 && h.duration
          ? Math.abs(h.duration - durationSec) <= 8
          : null;
      // strong title match alone, or artist + duration (translated titles)
      const score =
        titleSim > 0.85 ? titleSim + artistSim * 0.3
        : durOk && artistSim > 0.75 ? 0.9 + artistSim * 0.1
        : 0;
      if (score > bestScore) {
        bestScore = score;
        best = h;
      }
    }
    return bestScore > 0 ? best : null;
  };

  // Deezer search is spelling-sensitive: Cyrillic queries return different
  // (often wrong) results, so both original and transliterated queries are
  // tried — canonical names get matched/scrued in pickCanonical anyway.
  const suggestVariants = [
    `${artist} ${title}`,
    `${translit(artist)} ${translit(title)}`,
    translit(artist),
    artist,
  ];
  let hit: DeezerHit | null = null;
  for (const q of suggestVariants) {
    if (!q.trim()) continue;
    const hits = await suggest(q);
    hit = pickCanonical(hits);
    if (hit) break;
  }
  if (hit?.artist?.name && hit.title) {
    // Deezer often keeps RU catalog names in Cyrillic while the lyrics DB is
    // Latin-keyed — try the canonical spelling, then its transliteration
    rec = await fetchV1(hit.artist.name, hit.title);
    if (rec) return rec;
    if (hasCyrillic(hit.artist.name) || hasCyrillic(hit.title)) {
      rec = await fetchV1(translit(hit.artist.name), translit(hit.title));
      if (rec) return rec;
    }
  }

  return null;
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const rawArtist = (sp.get("artist") ?? "").trim().slice(0, 120);
  const rawTitle = (sp.get("title") ?? "").trim().slice(0, 160);
  const duration = Math.max(0, Math.round(Number(sp.get("duration") ?? "0") || 0));

  if (!rawArtist || !rawTitle) {
    return NextResponse.json({ error: "artist and title are required" }, { status: 400 });
  }

  const title = cleanTitle(rawTitle);
  const artist = cleanArtist(rawArtist) || rawArtist;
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

  // variant matrix: the exact pair first, then title variants (remix/live
  // stripped) — this covers YouTube «- Topic» artists and remix uploads the
  // old single-shot lookup lost
  const pairs: Array<[string, string]> = [];
  const seenPair = new Set<string>();
  for (const tv of titleVariants(title)) {
    const pk = `${artist}|${tv}`.toLowerCase();
    if (!seenPair.has(pk)) {
      seenPair.add(pk);
      pairs.push([artist, tv]);
    }
  }
  if (rawArtist !== artist) {
    const pk = `${rawArtist}|${title}`.toLowerCase();
    if (!seenPair.has(pk)) {
      seenPair.add(pk);
      pairs.push([rawArtist, title]);
    }
  }

  let body: LyricsPayload | null = null;
  for (const [a, tv] of pairs) {
    body = await fromLrclib(a, tv, duration);
    if (body) break;
  }
  if (!body) {
    for (const [a, tv] of pairs) {
      body = await fromLyricsOvh(a, tv, duration);
      if (body) break;
    }
  }

  cache.set(key, { at: Date.now(), body });
  if (cache.size > 600) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 100);
    for (const [k] of oldest) cache.delete(k);
  }

  return NextResponse.json(body, {
    headers: { "Cache-Control": body ? "public, max-age=86400" : "no-store" },
  });
}
