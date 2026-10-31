/**
 * Server-side Deezer helper (sixth source — 30-second previews, no API key).
 *
 * The public Deezer API (api.deezer.com) requires no key, but it only
 * exposes 30-second MP3 previews — full playback needs a paid subscription
 * inside Deezer's own player. We surface it as a catalogue source for
 * discovery: every Deezer track is marked previewOnly in the UI.
 *
 * Some datacenter IPs are blocked by Deezer's CDN (Akamai). When the probe
 * fails the UI simply hides the source, and it lights up automatically on
 * networks where Deezer is reachable.
 *
 *   Search : /search?q=...
 *   Chart  : /chart/0/tracks
 *   Artist : /artist/{id}/top   |   /artist/{id}/radio  (flow-like mix)
 */

import { suggestSearch } from "@/lib/deezer-suggest";

const BASE = "https://api.deezer.com";

const TTL = 10 * 60 * 1000;
const CACHE_MAX = 300;
const cache = new Map<string, { value: RawDeezerTrack[]; at: number }>();

function cacheGet(key: string): RawDeezerTrack[] | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}

function cacheSet(key: string, value: RawDeezerTrack[]): void {
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, { value, at: Date.now() });
}

export interface RawDeezerTrack {
  id?: number | string;
  title?: string;
  duration?: number; // full track duration, seconds
  preview?: string; // 30s mp3, https
  link?: string;
  artist?: { id?: number | string; name?: string; picture_medium?: string; picture_big?: string };
  album?: { title?: string; cover_medium?: string; cover_big?: string };
}

async function deezerGet(path: string, params: Record<string, string>): Promise<RawDeezerTrack[]> {
  const url = new URL(path, BASE);
  for (const [k, v] of Object.entries(params)) {
    if (v !== "") url.searchParams.set(k, v);
  }

  const res = await fetch(url.toString(), {
    signal: AbortSignal.timeout(8000),
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Deezer failed: ${res.status}`);

  const json = (await res.json()) as { data?: RawDeezerTrack[]; error?: { message?: string } };
  if (json.error && Object.keys(json.error).length > 0) throw new Error("Deezer request rejected");
  return Array.isArray(json.data) ? json.data : [];
}

function clean(list: RawDeezerTrack[]): RawDeezerTrack[] {
  return list.filter(
    (t) =>
      typeof t.id !== "undefined" &&
      typeof t.preview === "string" &&
      t.preview.startsWith("https://") &&
      typeof t.title === "string" &&
      t.title.length > 0
  );
}

/** Lightweight probe used by /status — datacenter blocks answer 403 fast. */
export async function deezerReachable(): Promise<boolean> {
  try {
    const list = await deezerGet("chart/0/tracks", { limit: "1" });
    return list.length >= 0;
  } catch {
    return false;
  }
}

export async function deezerSearch(q: string, limit = 30): Promise<RawDeezerTrack[]> {
  const key = JSON.stringify(["search", q, limit]);
  const cached = cacheGet(key);
  if (cached) return cached;
  try {
    const value = clean(await deezerGet("search", { q: q.slice(0, 80), limit: String(limit) }));
    cacheSet(key, value);
    return value;
  } catch {
    // api.deezer.com 403-blocks datacenter IPs (Akamai) — the lyrics.ovh
    // suggest endpoint mirrors the same Deezer search payload without IP
    // filtering, so the source keeps working from the server side.
    const value = clean(await suggestSearch(q, limit));
    cacheSet(key, value);
    return value;
  }
}

export async function deezerChart(limit = 12): Promise<RawDeezerTrack[]> {
  const key = JSON.stringify(["chart", limit]);
  const cached = cacheGet(key);
  if (cached) return cached;
  const value = clean(await deezerGet("chart/0/tracks", { limit: String(limit) }));
  cacheSet(key, value);
  return value;
}

export async function deezerArtistTop(artistId: string, limit = 30): Promise<RawDeezerTrack[]> {
  if (!/^\d+$/.test(artistId)) return [];
  const key = JSON.stringify(["top", artistId, limit]);
  const cached = cacheGet(key);
  if (cached) return cached;
  const value = clean(await deezerGet(`artist/${artistId}/top`, { limit: String(limit) }));
  cacheSet(key, value);
  return value;
}

export async function deezerArtistRadio(artistId: string, limit = 25): Promise<RawDeezerTrack[]> {
  if (!/^\d+$/.test(artistId)) return [];
  const key = JSON.stringify(["radio", artistId, limit]);
  const cached = cacheGet(key);
  if (cached) return cached;
  const value = clean(await deezerGet(`artist/${artistId}/radio`, { limit: String(limit) }));
  cacheSet(key, value);
  return value;
}
