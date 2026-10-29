/**
 * Server-side Jamendo helper (fourth legal source — full-length Creative
 * Commons tracks). Requires a free client id from https://devportal.jamendo.com,
 * provided through the JAMENDO_CLIENT_ID environment variable.
 * Without the key the whole source stays disabled and the UI hides it.
 *
 *   Search : /v3.0/tracks/?search=...          (full mp3 in `audio` field)
 *   Popular: /v3.0/tracks/?order=popularity_week
 *   Artist : /v3.0/tracks/?artist_id=...
 *   Tag    : /v3.0/tracks/?tags=...
 */

const BASE = "https://api.jamendo.com/v3.0";

export function jamendoClientId(): string {
  return (process.env.JAMENDO_CLIENT_ID ?? "").trim();
}

export function jamendoEnabled(): boolean {
  return jamendoClientId().length > 0;
}

const TTL = 10 * 60 * 1000;
const CACHE_MAX = 300;
const cache = new Map<string, { value: RawJamendoTrack[]; at: number }>();

function cacheGet(key: string): RawJamendoTrack[] | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}

function cacheSet(key: string, value: RawJamendoTrack[]): void {
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, { value, at: Date.now() });
}

export interface RawJamendoTrack {
  id?: string;
  name?: string;
  duration?: number;
  artist_id?: string | number;
  artist_name?: string;
  album_image?: string;
  image?: string;
  audio?: string;
  musicinfo?: {
    tags?: { genres?: string[]; vartags?: string[]; instruments?: string[] };
  };
}

async function jamendoGet(path: string, params: Record<string, string>): Promise<RawJamendoTrack[]> {
  const clientId = jamendoClientId();
  if (!clientId) throw new Error("Jamendo client id is not configured");

  const url = new URL(path, BASE);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("format", "json");
  url.searchParams.set("include", "musicinfo");
  url.searchParams.set("audioformat", "mp32");
  for (const [k, v] of Object.entries(params)) {
    if (v !== "") url.searchParams.set(k, v);
  }

  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Jamendo failed: ${res.status}`);

  const json = (await res.json()) as { results?: RawJamendoTrack[]; headers?: { status?: string } };
  if (json.headers?.status === "failed") throw new Error("Jamendo request rejected");
  return Array.isArray(json.results) ? json.results : [];
}

function clean(list: RawJamendoTrack[]): RawJamendoTrack[] {
  return list.filter(
    (t) => typeof t.id !== "undefined" && typeof t.audio === "string" && t.audio.startsWith("https://")
  );
}

export async function jamendoSearch(q: string, limit = 30): Promise<RawJamendoTrack[]> {
  const key = JSON.stringify(["search", q, limit]);
  const cached = cacheGet(key);
  if (cached) return cached;
  const value = clean(await jamendoGet("tracks", { search: q.slice(0, 80), limit: String(limit) }));
  cacheSet(key, value);
  return value;
}

export async function jamendoPopular(limit = 12): Promise<RawJamendoTrack[]> {
  const key = JSON.stringify(["popular", limit]);
  const cached = cacheGet(key);
  if (cached) return cached;
  const value = clean(await jamendoGet("tracks", { order: "popularity_week", limit: String(limit) }));
  cacheSet(key, value);
  return value;
}

export async function jamendoArtistTracks(artistId: string, limit = 40): Promise<RawJamendoTrack[]> {
  if (!/^[0-9]+$/.test(artistId)) return [];
  const key = JSON.stringify(["artist", artistId, limit]);
  const cached = cacheGet(key);
  if (cached) return cached;
  const value = clean(await jamendoGet("tracks", { artist_id: artistId, order: "popularity_total", limit: String(limit) }));
  cacheSet(key, value);
  return value;
}

export async function jamendoByTag(tag: string, limit = 25): Promise<RawJamendoTrack[]> {
  const safeTag = tag.toLowerCase().replace(/[^a-z0-9\- ]/g, "").trim();
  if (!safeTag) return [];
  const key = JSON.stringify(["tag", safeTag, limit]);
  const cached = cacheGet(key);
  if (cached) return cached;
  const value = clean(await jamendoGet("tracks", { tags: safeTag, order: "popularity_total", limit: String(limit) }));
  cacheSet(key, value);
  return value;
}
