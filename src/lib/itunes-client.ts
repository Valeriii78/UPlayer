import { Track } from "@/lib/types";
import type { RawItunesTrack } from "@/lib/itunes";

/** Client-side access to the Apple per-country chart via our /api/itunes proxy. */

async function getJson<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString().replace(window.location.origin, ""), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`iTunes request failed: ${res.status}`);
  return res.json() as Promise<T>;
}

export function toItunesTrack(raw: RawItunesTrack, region: string): Track {
  return {
    id: `it:${raw.id}`,
    source: "itunes",
    nativeId: raw.id,
    regionCode: region.toLowerCase(),
    title: raw.title,
    artist: raw.artist,
    artistId: raw.artistId,
    artworkSmall: raw.artwork,
    artworkLarge: raw.artwork,
    // streamUrl is the 30-second preview; duration shows the full length
    duration: raw.duration || 30,
    genre: raw.genre,
    mood: null,
    playCount: 0,
    favoriteCount: 0,
    releaseDate: null,
    createdAt: null,
    streamUrl: raw.preview ?? "",
    permalink: raw.link,
    previewOnly: true,
  };
}

/** Top songs of one country storefront (each row plays a 30 s preview). */
export async function itunesCountryChart(region: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ results: RawItunesTrack[] }>("/api/itunes/chart", {
    country: region.toLowerCase(),
    limit,
  });
  return (data.results ?? []).map((r) => toItunesTrack(r, region));
}

/** Country-scoped search — powers artist radio / similar mixes for Apple tracks. */
export async function itunesSearch(q: string, region: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ results: RawItunesTrack[] }>("/api/itunes/search", {
    q,
    country: region.toLowerCase(),
    limit,
  });
  return (data.results ?? []).map((r) => toItunesTrack(r, region));
}
