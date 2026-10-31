import { Track } from "@/lib/types";
import type { RawDeezerTrack } from "@/lib/deezer";
import { httpsify, suggestGetJson, suggestSearch } from "@/lib/deezer-suggest";

/**
 * Deezer source (30-second previews, no API key).
 *
 * api.deezer.com answers with CORS `*`, so the browser talks to it DIRECTLY —
 * Akamai blocks datacenter IPs (our server proxy gets 403), while real
 * users' browsers pass. If the direct call fails (network/CORS), we retry
 * through our /api/deezer proxy; if that fails too, the probe fails and the
 * source honestly reports itself unavailable in the search chips.
 */

const API = "https://api.deezer.com";

async function getJson<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const qs = new URLSearchParams();
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== "") qs.set(k, String(v));
  }
  const query = qs.toString();
  // 1) browser-direct — the only path that works behind Akamai's DC ban
  try {
    const res = await fetch(`${API}${path}${query ? `?${query}` : ""}`, {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`Deezer request failed: ${res.status}`);
    return (await res.json()) as T;
  } catch {
    // 2) our proxy — helps when the hosting IP is whitelisted (rare)
    const url = new URL(`/api/deezer${path}`, window.location.origin);
    for (const [k, v] of Object.entries(params ?? {})) {
      if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
    }
    const res = await fetch(url.toString(), {
      headers: { Accept: "application/json" },
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) throw new Error(`Deezer request failed: ${res.status}`);
    return (await res.json()) as T;
  }
}

function toTrack(raw: RawDeezerTrack): Track {
  // httpsify: mirror results come with http:// URLs, and webviews block mixed content
  const art = httpsify(raw.album?.cover_big) || httpsify(raw.album?.cover_medium) || httpsify(raw.artist?.picture_big) || httpsify(raw.artist?.picture_medium) || null;
  return {
    id: `dz:${raw.id}`,
    source: "deezer",
    nativeId: raw.id != null ? String(raw.id) : "",
    title: raw.title ?? "Без названия",
    artist: raw.artist?.name ?? "Неизвестный исполнитель",
    artistId: raw.artist?.id != null ? String(raw.artist.id) : "",
    artworkSmall: art,
    artworkLarge: art,
    // the public API only PLAYS a 30-second preview (streamUrl), but the
    // catalog gives the FULL track length — used by the player to upgrade the
    // row to a full version (YouTube match) and by lyrics duration filtering
    duration: raw.duration && raw.duration > 30 ? raw.duration : 30,
    genre: null,
    mood: null,
    playCount: 0,
    favoriteCount: 0,
    releaseDate: null,
    createdAt: null,
    streamUrl: httpsify(raw.preview),
    permalink: raw.link ?? null,
    previewOnly: true,
  };
}

function normalize(list: RawDeezerTrack[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const raw of list) {
    if (raw.id == null || seen.has(String(raw.id))) continue;
    if (!raw.preview) continue;
    seen.add(String(raw.id));
    out.push(toTrack(raw));
  }
  return out;
}

export async function probeDeezer(): Promise<boolean> {
  try {
    const data = await getJson<{ data?: RawDeezerTrack[] }>("/search", { q: "a", limit: 1 });
    return Array.isArray(data.data);
  } catch {
    return false;
  }
}

export async function searchDeezer(query: string, limit = 25): Promise<Track[]> {
  try {
    // api.deezer.com answers {data:[…]}, our proxy answers {results:[…]} —
    // accept BOTH: the proxy path used to silently yield zero tracks because
    // only the direct shape was read (this hid the whole Deezer source)
    const data = await getJson<{ data?: RawDeezerTrack[]; results?: RawDeezerTrack[] }>("/search", { q: query, limit });
    return normalize(data.data ?? data.results ?? []);
  } catch {
    // third path: api.lyrics.ovh/suggest — a CORS-open mirror of the Deezer
    // search payload. Works from the browser on networks where api.deezer.com
    // is unreachable AND our proxy is down. Keeps the Deezer chip alive.
    const raw = await suggestSearch(query, limit);
    return normalize(raw);
  }
}

export async function deezerChart(limit = 12): Promise<Track[]> {
  // both shapes again: direct → {tracks:{data}}, proxy → {results}
  const data = await getJson<{ tracks?: { data: RawDeezerTrack[] }; results?: RawDeezerTrack[] }>("/chart", { limit });
  return normalize(data.tracks?.data ?? data.results ?? []);
}

export async function deezerArtistTop(artistId: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ data?: RawDeezerTrack[]; results?: RawDeezerTrack[] }>(`/artist/${artistId}/top`, { limit });
  return normalize(data.data ?? data.results ?? []);
}

export async function deezerArtistRadio(artistId: string, limit = 25): Promise<Track[]> {
  const data = await getJson<{ data?: RawDeezerTrack[]; results?: RawDeezerTrack[] }>(`/artist/${artistId}/radio`, { limit });
  return normalize(data.data ?? data.results ?? []);
}

/* ------------------------------- artist info ------------------------------ */

export interface DeezerArtist {
  id: number;
  name: string;
  picture_medium?: string;
  picture_big?: string;
  nb_fan: number;
  nb_album?: number;
}

export interface DeezerAlbum {
  id: number;
  title: string;
  cover_medium?: string;
  cover_big?: string;
  release_date?: string;
  record_type?: string;
}

/** Artist card for the search results header (photo + fans count). */
export async function searchDeezerArtist(query: string): Promise<DeezerArtist | null> {
  try {
    const data = await getJson<{ data?: DeezerArtist[]; results?: Array<{ artist?: { id?: number | string; name?: string; picture_medium?: string; picture_big?: string } }> }>("/search/artist", { q: query, limit: 1 });
    // direct API: {data:[artist]}; our proxy maps /search/artist onto track
    // search, so the artist block rides inside the first track result
    const a = data.data?.[0] ?? (data.results?.[0]?.artist as DeezerArtist | undefined) ?? null;
    if (a?.name) return a;
  } catch {
    // fall through to the mirror
  }
  try {
    const hits = await suggestGetJson(query);
    const art = hits.find((h) => h.artist?.name)?.artist;
    if (art?.name) {
      return {
        id: Number(art.id ?? 0),
        name: art.name,
        picture_medium: httpsify(art.picture_medium) || undefined,
        picture_big: httpsify(art.picture_big) || undefined,
        nb_fan: 0,
      };
    }
  } catch {
    // no card — the results themselves still render
  }
  return null;
}

export async function deezerArtistAlbums(artistId: string, limit = 12): Promise<DeezerAlbum[]> {
  try {
    const data = await getJson<{ data: DeezerAlbum[] }>(`/artist/${artistId}/albums`, { limit });
    return data.data ?? [];
  } catch {
    return [];
  }
}

export interface DeezerRelatedArtist {
  id: number;
  name: string;
  picture_medium?: string;
  picture_big?: string;
  nb_fan?: number;
}

export async function deezerArtistRelated(artistId: string, limit = 8): Promise<DeezerRelatedArtist[]> {
  try {
    const data = await getJson<{ data: DeezerRelatedArtist[] }>(`/artist/${artistId}/related`, { limit });
    return data.data ?? [];
  } catch {
    return [];
  }
}

export async function deezerAlbumTracks(albumId: string): Promise<Track[]> {
  try {
    const data = await getJson<{ tracks?: { data: RawDeezerTrack[] }; results?: RawDeezerTrack[] }>(`/album/${albumId}`);
    return normalize(data.tracks?.data ?? data.results ?? []);
  } catch {
    return [];
  }
}
