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
  // NOTE: no custom headers here — any non-safelisted header (e.g. the
  // previous `LRCLIB-User-Agent`) triggers a CORS preflight that lrclib.net
  // refuses, so the direct browser call ALWAYS failed. `Accept` is
  // safelisted → plain GET → no preflight.
  const res = await fetch(url, {
    headers: { Accept: "application/json" },
    signal: AbortSignal.timeout(6000),
  });
  if (!res.ok) throw new Error(`LRCLIB failed: ${res.status}`);
  return (await res.json()) as T;
}

/**
 * Lookup order (nothing removed, only made faster and smarter):
 *   1) our own /api/lyrics route (same-origin: no CORS; server tries LRCLIB
 *      + lyrics.ovh with translit/canonical matching)
 *      — runs IN PARALLEL with (2), so the direct call adds no latency
 *   2) direct LRCLIB call from the browser — restored: without the preflight
 *      header it actually works again, and from the user's network lrclib.net
 *      is often up even when our datacenter gets 502 → full RU catalog +
 *      synced (karaoke) lyrics come back
 *   3) direct lyrics.ovh call (CORS-open, plain text) — only when the server
 *      route itself errored
 *
 * A 10-minute circuit breaker stops calling LRCLIB directly after two
 * consecutive network failures (e.g. it is blocked on the user's network
 * too), so every song open never pays the timeout again.
 */
let directSkipUntil = 0;
let directFailStreak = 0;

export async function fetchLyrics(
  artist: string,
  title: string,
  durationSec?: number
): Promise<LrcRecord | null> {
  // mangled metadata (YouTube uploader channels, «(Official Video)», …) is
  // parsed into candidate pairs; the first pair that finds lyrics wins
  const pairs = lyricCandidates(artist, title);
  for (const [a, t] of pairs) {
    const rec = await fetchLyricsPair(a, t, durationSec);
    if (rec) return rec;
  }
  return null;
}

async function fetchLyricsPair(
  artist: string,
  title: string,
  durationSec?: number
): Promise<LrcRecord | null> {
  const cacheKey = `${artist}|${title}|${Math.round(durationSec ?? 0)}`;

  const directP: Promise<LrcRecord | null> =
    Date.now() >= directSkipUntil
      ? directLrclib(artist, title, durationSec).then(
          (r) => {
            directFailStreak = 0;
            return r;
          },
          () => {
            directFailStreak += 1;
            if (directFailStreak >= 2) {
              directSkipUntil = Date.now() + 10 * 60 * 1000;
              directFailStreak = 0;
            }
            return null;
          }
        )
      : Promise.resolve(null);

  const [serverRes, directRes] = await Promise.allSettled([
    serverLyrics(artist, title, durationSec, cacheKey),
    directP,
  ]);

  const server = serverRes.status === "fulfilled" ? serverRes.value : null;
  const direct = directRes.status === "fulfilled" ? directRes.value : null;
  const serverOk = serverRes.status === "fulfilled" ? serverRes.value.ok : false;

  // a synced version beats everything (karaoke); otherwise trust the server
  // chain first — it verifies matches by duration/translit
  if (direct?.syncedLyrics) return direct;
  if (server?.rec && (server.rec.plainLyrics || server.rec.syncedLyrics || server.rec.instrumental)) {
    return server.rec;
  }
  if (direct && (direct.plainLyrics || direct.instrumental)) return direct;

  // server route itself failed (network/5xx) — last resort, direct lyrics.ovh
  if (!serverOk) {
    return directLyricsOvh(artist, title);
  }
  return null;
}

/** Same-origin /api/lyrics proxy. `ok:false` means the route itself failed. */
async function serverLyrics(
  artist: string,
  title: string,
  durationSec: number | undefined,
  cacheKey: string
): Promise<{ ok: boolean; rec: LrcRecord | null }> {
  try {
    const url =
      `/api/lyrics?artist=${encodeURIComponent(artist)}&title=${encodeURIComponent(title)}` +
      (durationSec ? `&duration=${Math.round(durationSec)}` : "");
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (res.ok) {
      const body = (await res.json()) as (LrcRecord & { source?: string }) | null;
      if (body && (body.plainLyrics || body.syncedLyrics || body.instrumental)) {
        cache.set(cacheKey, body);
        return { ok: true, rec: body };
      }
      if (body === null) {
        // server checked every provider — genuinely not found
        cache.set(cacheKey, null);
        return { ok: true, rec: null };
      }
    }
    return { ok: false, rec: null };
  } catch {
    return { ok: false, rec: null };
  }
}

function cleanTitleKey(title: string): string {
  return title
    .replace(/\s*[([](official|audio|video|lyric[s]?|remaster[^)\]]*|премьера[^)\]]*|клип|песн[иья][^)\]]*|visualizer|premiere|hd|4k|mv)[)\]]/gi, "")
    .replace(/\s*\|\s*(official|full|hd|4k).*$/i, "")
    .replace(/\s*[-–—]\s*[^(\[]*mix.*$/i, "")
    .replace(/\s*[-–—]?\s*(feat|ft)\.?\s+[^)\]]*$/i, "")
    .trim();
}

/** Channel-shaped performers never match a lyrics DB on their own. */
function cleanArtistKey(artist: string): string {
  return artist
    .replace(/\s*[-–—]\s*topic\s*$/i, "")
    .replace(/\s*[([]?(feat|ft)\.?\s+[^)\]]*[)\]]?$/i, "")
    .replace(/^["'«»]+|["'«»]+$/g, "")
    .trim();
}

/**
 * Candidate (artist, title) pairs for lyrics lookup, best first.
 * YouTube/SoundCloud rows carry the uploader channel as the artist and an
 * «Artist - Title (Official Video)» title; LRCLIB is keyed by the real
 * performer + clean song name, so parse the pair out of the title first.
 * The original pair stays as a fallback — a wrong split just finds nothing
 * and the loop moves on.
 */
export function lyricCandidates(rawArtist: string, rawTitle: string): Array<[string, string]> {
  const artist = cleanArtistKey((rawArtist ?? "").trim());
  const title = cleanTitleKey((rawTitle ?? "").trim());
  const out: Array<[string, string]> = [];

  const channelish =
    !artist ||
    /\s*-\s*topic\s*$/i.test(rawArtist ?? "") ||
    /vevo|official|records|\btv\b|channel/i.test(artist);
  const m = title.match(/^(.{2,80}?)\s+[-–—]\s+(.+)$/);
  if (m) {
    const left = cleanTitleKey(m[1]);
    const right = cleanTitleKey(m[2]);
    if (left && right && (channelish || left.toLowerCase() !== artist.toLowerCase())) {
      out.push([left, right]);
    }
  }
  if (artist && title) out.push([artist, title]);
  // dedupe exact pairs, keep order
  const seen = new Set<string>();
  return out.filter(([a, t]) => {
    const k = `${a.toLowerCase()}|${t.toLowerCase()}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function directLrclib(
  artist: string,
  title: string,
  durationSec?: number
): Promise<LrcRecord | null> {
  const cleanTitle = title; // already normalized by the caller
  const key = `${artist}|${cleanTitle}|${Math.round(durationSec ?? 0)}`;
  if (cache.has(key)) return cache.get(key) ?? null;

  let networkFailures = 0;

  const tryGet = async (params: string): Promise<LrcRecord | null> => {
    try {
      return await getJson<LrcRecord | null>(`${API}/get?${params}`);
    } catch {
      networkFailures += 1;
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
      networkFailures += 1;
      rec = null;
    }
  }

  cache.set(key, rec);
  // every endpoint failed at network level — tell the caller so the circuit
  // breaker can stop wasting parallel calls on a dead provider
  if (!rec && networkFailures >= 2) throw new Error("lrclib unreachable");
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
