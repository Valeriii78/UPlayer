import { Track } from "@/lib/types";
import type { RawDeezerTrack } from "@/lib/deezer";

/** Client-side access to the Deezer source via our /api/deezer proxy. */

async function getJson<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString().replace(window.location.origin, ""), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Deezer request failed: ${res.status}`);
  return res.json() as Promise<T>;
}

function toTrack(raw: RawDeezerTrack): Track {
  const art = raw.album?.cover_big || raw.album?.cover_medium || raw.artist?.picture_big || raw.artist?.picture_medium || null;
  return {
    id: `dz:${raw.id}`,
    source: "deezer",
    nativeId: raw.id != null ? String(raw.id) : "",
    title: raw.title ?? "Без названия",
    artist: raw.artist?.name ?? "Неизвестный исполнитель",
    artistId: raw.artist?.id != null ? String(raw.artist.id) : "",
    artworkSmall: art,
    artworkLarge: art,
    // the public API only plays a 30-second preview
    duration: 30,
    genre: null,
    mood: null,
    playCount: 0,
    favoriteCount: 0,
    releaseDate: null,
    createdAt: null,
    streamUrl: raw.preview ?? "",
    permalink: raw.link ?? null,
    previewOnly: true,
  };
}

function normalize(list: RawDeezerTrack[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const raw of list) {
    if (raw.id == null || seen.has(String(raw.id))) continue;
    seen.add(String(raw.id));
    out.push(toTrack(raw));
  }
  return out;
}

export async function probeDeezer(): Promise<boolean> {
  const data = await getJson<{ enabled: boolean }>("/api/deezer/status");
  return Boolean(data.enabled);
}

export async function searchDeezer(query: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ results: RawDeezerTrack[] }>("/api/deezer/search", { q: query, limit });
  return normalize(data.results ?? []);
}

export async function deezerChart(limit = 12): Promise<Track[]> {
  const data = await getJson<{ results: RawDeezerTrack[] }>("/api/deezer/chart", { limit });
  return normalize(data.results ?? []);
}

export async function deezerArtistTop(artistId: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ results: RawDeezerTrack[] }>("/api/deezer/artist", { id: artistId, limit });
  return normalize(data.results ?? []);
}

export async function deezerArtistRadio(artistId: string, limit = 25): Promise<Track[]> {
  const data = await getJson<{ results: RawDeezerTrack[] }>("/api/deezer/radio", { id: artistId, limit });
  return normalize(data.results ?? []);
}
