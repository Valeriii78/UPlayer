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

/** Find lyrics for a track; returns null when nothing matches. */
export async function fetchLyrics(
  artist: string,
  title: string,
  durationSec?: number
): Promise<LrcRecord | null> {
  const cleanTitle = title
    .replace(/\s*[([](official|audio|video|lyric[s]?|remaster[^)\]]*)[)\]]/gi, "")
    .replace(/\s*[-–—]\s*[^(\[]*mix.*$/i, "")
    .trim();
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
