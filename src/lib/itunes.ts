/**
 * Server-side Apple iTunes helper — powers the per-country chart.
 *
 * The old iTunes RSS feeds still expose real "top songs" charts for every
 * country storefront (itunes.apple.com/{iso}/rss/topsongs). Chart entries
 * carry no audio, but the Lookup API (also keyless) resolves each track id
 * to a 30-second m4a preview — so every chart row is actually playable.
 *
 *   Chart  : /rss/topsongs/limit=100/json   (per storefront)
 *   Lookup : /lookup?id=1,2,3&country=ua    (previews in bulk)
 *   Search : /search?term=...&country=ua    (artist radio for chart tracks)
 */

const BASE = "https://itunes.apple.com";

const TTL = 30 * 60 * 1000;
const CACHE_MAX = 200;
const cache = new Map<string, { value: unknown; at: number }>();

function cacheGet<T>(key: string): T | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL) {
    cache.delete(key);
    return undefined;
  }
  return hit.value as T;
}

function cacheSet(key: string, value: unknown): void {
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, { value, at: Date.now() });
}

/** Only real storefront codes pass (2 letters, e.g. ua / ru / de). */
export function validIso(iso: string): boolean {
  return /^[a-zA-Z]{2}$/.test(iso);
}

export interface RawItunesTrack {
  id: string; // numeric trackId as string
  title: string;
  artist: string;
  artistId: string;
  genre: string | null;
  artwork: string | null;
  preview: string | null; // 30 s m4a, https
  duration: number; // full track length in seconds (preview is 30 s)
  link: string | null; // Apple Music page
}

interface RssEntry {
  id?: { label?: string; attributes?: { "im:id"?: string } };
  "im:name"?: { label?: string };
  "im:artist"?: { label?: string; attributes?: { href?: string } };
  category?: { attributes?: { term?: string; label?: string } };
  "im:image"?: Array<{ label?: string }>;
  link?: Array<{ attributes?: { rel?: string; href?: string } }>;
}

interface LookupResult {
  wrapperType?: string;
  kind?: string;
  trackId?: number;
  trackName?: string;
  artistId?: number;
  artistName?: string;
  primaryGenreName?: string;
  artworkUrl100?: string;
  previewUrl?: string;
  trackTimeMillis?: number;
  trackViewUrl?: string;
}

function biggerArt(url: string | undefined): string | null {
  if (!url || !url.startsWith("https://")) return null;
  return url.replace(/\/\d+x\d+bb\./, "/300x300bb.");
}

function entryToTrack(entry: RssEntry): RawItunesTrack | null {
  const id = entry.id?.attributes?.["im:id"];
  const title = (entry["im:name"]?.label ?? "").trim();
  const artist = (entry["im:artist"]?.label ?? "").trim();
  if (!id || !title || !artist) return null;
  const images = entry["im:image"] ?? [];
  const artwork = biggerArt(images[images.length - 1]?.label);
  const genre = entry.category?.attributes?.term ?? null;
  return {
    id,
    title,
    artist,
    artistId: "",
    genre,
    artwork,
    preview: null,
    duration: 0,
    link: null,
  };
}

async function itunesGetJson<T>(path: string, params: Record<string, string>): Promise<T | null> {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(params)) {
    if (v !== "") url.searchParams.set(k, v);
  }
  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) return null;
  return (await res.json()) as T;
}

/** Bulk-resolve previews (up to ~150 ids per call). */
async function lookupPreviews(ids: string[], iso: string): Promise<Map<string, LookupResult>> {
  const out = new Map<string, LookupResult>();
  for (let i = 0; i < ids.length; i += 100) {
    const batch = ids.slice(i, i + 100);
    const json = await itunesGetJson<{ results?: LookupResult[] }>("lookup", {
      id: batch.join(","),
      country: iso.toLowerCase(),
      entity: "song",
    });
    for (const r of json?.results ?? []) {
      if (r.trackId != null && r.previewUrl) out.set(String(r.trackId), r);
    }
  }
  return out;
}

/**
 * Real "top songs" chart of one country storefront, each row playable
 * through its 30-second preview. Rows without a preview are dropped.
 */
export async function itunesCountryChart(iso: string, limit = 30): Promise<RawItunesTrack[]> {
  const lower = iso.toLowerCase();
  if (!validIso(lower)) return [];
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const key = JSON.stringify(["chart", lower, safeLimit]);

  const cached = cacheGet<RawItunesTrack[]>(key);
  if (cached) return cached;

  const rss = await itunesGetJson<{ feed?: { entry?: RssEntry[] } }>(
    `/${lower}/rss/topsongs/limit=100/json`,
    {}
  );
  const entries = rss?.feed?.entry ?? [];
  const base = entries.map(entryToTrack).filter((t): t is RawItunesTrack => t !== null);

  const previews = await lookupPreviews(base.map((t) => t.id), lower);

  const value = base
    .map((t) => {
      const r = previews.get(t.id);
      if (!r) return null;
      return {
        ...t,
        artistId: r.artistId != null ? String(r.artistId) : "",
        genre: r.primaryGenreName ?? t.genre,
        artwork: biggerArt(r.artworkUrl100) ?? t.artwork,
        preview: r.previewUrl ?? null,
        duration: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : 0,
        link: r.trackViewUrl ?? null,
      } satisfies RawItunesTrack;
    })
    .filter((t): t is RawItunesTrack => t !== null && Boolean(t.preview))
    .slice(0, safeLimit);

  if (value.length > 0) cacheSet(key, value);
  return value;
}

/** Country-scoped search — powers artist radio for chart tracks. */
export async function itunesSearch(q: string, iso: string, limit = 30): Promise<RawItunesTrack[]> {
  const lower = validIso(iso) ? iso.toLowerCase() : "us";
  const safeLimit = Math.min(Math.max(limit, 1), 100);
  const key = JSON.stringify(["search", q, lower, safeLimit]);

  const cached = cacheGet<RawItunesTrack[]>(key);
  if (cached) return cached;

  const json = await itunesGetJson<{ results?: LookupResult[] }>("search", {
    term: q.slice(0, 80),
    country: lower,
    media: "music",
    entity: "song",
    limit: String(safeLimit),
  });

  const value = (json?.results ?? [])
    .filter((r) => r.trackId != null && r.previewUrl && r.trackName)
    .map(
      (r): RawItunesTrack => ({
        id: String(r.trackId),
        title: r.trackName ?? "Без названия",
        artist: r.artistName ?? "Неизвестный исполнитель",
        artistId: r.artistId != null ? String(r.artistId) : "",
        genre: r.primaryGenreName ?? null,
        artwork: biggerArt(r.artworkUrl100),
        preview: r.previewUrl ?? null,
        duration: r.trackTimeMillis ? Math.round(r.trackTimeMillis / 1000) : 0,
        link: r.trackViewUrl ?? null,
      })
    );

  if (value.length > 0) cacheSet(key, value);
  return value;
}
