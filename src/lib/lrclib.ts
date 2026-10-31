/**
 * Lyrics via LRCLIB (lrclib.net) — the same source the original app uses
 * («Текст: LRCLIB»). Public API, CORS-open, no key.
 *
 *   /api/search?q=…        → list of lyric records
 *   /api/get?…exact args…  → best match
 *
 * Records carry `plainLyrics` and, when available, `syncedLyrics`
 * (LRC format: "[mm:ss.xx] line").
 */

export interface LrcRecord {
  id: number;
  trackName: string;
  artistName: string;
  albumName?: string;
  duration: number;
  instrumental: boolean;
  plainLyrics: string | null;
  syncedLyrics: string | null;
}

export interface LyricLine {
  time: number; // seconds
  text: string;
}

const API = "https://lrclib.net/api";
const cache = new Map<string, LrcRecord | null>();

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url, {
    headers: { Accept: "application/json", "LRCLIB-User-Agent": "Volna Web (https://volna.local)" },
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw new Error(`LRCLIB failed: ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Lookup order (each step falls back to the next — nothing is removed):
 *   1) our own /api/lyrics route (same-origin: no CORS, LRCLIB + lyrics.ovh
 *      server-side, works even when lrclib.net is down for the browser)
 *   2) direct LRCLIB call from the browser (previous behaviour, kept intact)
 *   3) direct lyrics.ovh call (CORS-open, plain text)
 */
export async function fetchLyrics(
  artist: string,
  title: string,
  durationSec?: number
): Promise<LrcRecord | null> {
  // 1) same-origin server proxy — no CORS involved
  try {
    const url =
      `/api/lyrics?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}` +
      (durationSec ? `&duration=${Math.round(durationSec)}` : "");
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (res.ok) {
      const body = (await res.json()) as (LrcRecord & { source?: string }) | null;
      if (body && (body.plainLyrics || body.syncedLyrics || body.instrumental)) {
        // suppress the browser-level cache for repeat lookups
        cache.set(`${artist}|${cleanTitleKey(title)}|${Math.round(durationSec ?? 0)}`, body);
        return body;
      }
      if (res.status === 200 && body === null) {
        // server checked every provider — genuinely not found
        cache.set(`${artist}|${cleanTitleKey(title)}|${Math.round(durationSec ?? 0)}`, null);
        return null;
      }
    }
  } catch {
    // route unavailable — continue with the direct paths below
  }

  // 2) direct LRCLIB (previous behaviour) …
  const direct = await directLrclib(artist, title, durationSec);
  if (direct) return direct;

  // 3) … then direct lyrics.ovh
  return directLyricsOvh(artist, title);
}

function cleanTitleKey(title: string): string {
  return title
    .replace(/\s*[([](official|audio|video|lyric[s]?|remaster[^)\]]*)[)\]]/gi, "")
    .replace(/\s*[-–—]\s*[^(\[]*mix.*$/i, "")
    .trim();
}

async function directLrclib(
  artist: string,
  title: string,
  durationSec?: number
): Promise<LrcRecord | null> {
  const cleanTitle = cleanTitleKey(title);
  const key = `${artist}|${cleanTitle}|${Math.round(durationSec ?? 0)}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  const tryGet = async (params: string): Promise<LrcRecord | null> => {
    try {
      return await getJson<LrcRecord | null>(`${API}/get?${params}`);
    } catch {
      return null;
    }
  };

  let rec: LrcRecord | null = null;
  if (durationSec) {
    rec = await tryGet(
      `artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(cleanTitle)}&album_name=&duration=${Math.round(durationSec)}`
    );
  }
  if (!rec) {
    rec = await tryGet(
      `artist_name=${encodeURIComponent(artist)}&track_name=${encodeURIComponent(cleanTitle)}`
    );
  }
  if (!rec) {
    try {
      const list = await getJson<LrcRecord[]>(
        `${API}/search?q=${encodeURIComponent(`${artist} ${cleanTitle}`)}&limit=5`
      );
      // prefer a record with a similar duration, else the first with lyrics
      rec =
        (durationSec
          ? list.find(
              (r) => Math.abs((r.duration ?? 0) - durationSec) < 6 && (r.plainLyrics || r.syncedLyrics)
            )
          : null) ??
        list.find((r) => r.plainLyrics || r.syncedLyrics) ??
        null;
    } catch {
      rec = null;
    }
  }

  cache.set(key, rec);
  return rec;
}

async function directLyricsOvh(artist: string, title: string): Promise<LrcRecord | null> {
  const cleanTitle = cleanTitleKey(title);
  const key = `${artist}|${cleanTitle}|0|ovh`;
  if (cache.has(key)) return cache.get(key) ?? null;
  let rec: LrcRecord | null = null;
  try {
    const data = await getJson<{ lyrics?: string }>(
      `https://api.lyrics.ovh/v1/${encodeURIComponent(artist)}/${encodeURIComponent(cleanTitle)}`
    );
    const text = (data.lyrics ?? "").replace(/\r\n/g, "\n").trim();
    if (text && !text.toLowerCase().startsWith("we couldn't find")) {
      rec = {
        id: 0,
        trackName: cleanTitle,
        artistName: artist,
        duration: 0,
        instrumental: false,
        plainLyrics: text,
        syncedLyrics: null,
      };
    }
  } catch {
    rec = null;
  }
  cache.set(key, rec);
  return rec;
}

/** Parse "[mm:ss.xx] text" LRC body into lines. */
export function parseLrc(lrc: string): LyricLine[] {
  const out: LyricLine[] = [];
  for (const raw of lrc.split("\n")) {
    const m = raw.match(/^\s*\[(\d{1,2}):(\d{2})(?:[.:](\d{1,3}))?\]\s*(.*)$/);
    if (!m) continue;
    const min = Number(m[1]);
    const sec = Number(m[2]);
    const frac = m[3] ? Number(`0.${m[3]}`) : 0;
    const text = m[4].trim();
    out.push({ time: min * 60 + sec + frac, text });
  }
  return out.sort((a, b) => a.time - b.time);
}
