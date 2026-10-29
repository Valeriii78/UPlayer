import { Track } from "@/lib/types";
import type { RawJamendoTrack } from "@/lib/jamendo";

/** Client-side access to the Jamendo source via our /api/jamendo proxy. */

async function getJson<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString().replace(window.location.origin, ""), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Jamendo request failed: ${res.status}`);
  return res.json() as Promise<T>;
}

function firstGenre(raw: RawJamendoTrack): string | null {
  const g = raw.musicinfo?.tags?.genres?.[0];
  if (!g) return null;
  return g.charAt(0).toUpperCase() + g.slice(1);
}

function toTrack(raw: RawJamendoTrack): Track {
  const art = raw.image || raw.album_image || null;
  return {
    id: `jam:${raw.id}`,
    source: "jamendo",
    title: raw.name ?? "Без названия",
    artist: raw.artist_name ?? "Неизвестный исполнитель",
    artistId: raw.artist_id != null ? String(raw.artist_id) : "",
    artworkSmall: art,
    artworkLarge: art,
    duration: typeof raw.duration === "number" ? raw.duration : 0,
    genre: firstGenre(raw),
    mood: null,
    playCount: 0,
    favoriteCount: 0,
    releaseDate: null,
    createdAt: null,
    streamUrl: raw.audio ?? "",
    permalink: null,
  };
}

function normalize(list: RawJamendoTrack[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const raw of list) {
    if (!raw.id || seen.has(raw.id)) continue;
    seen.add(raw.id);
    out.push(toTrack(raw));
  }
  return out;
}

/** Whether the Jamendo source is activated server-side (JAMENDO_CLIENT_ID set). */
export async function probeJamendo(): Promise<boolean> {
  const data = await getJson<{ enabled: boolean }>("/api/jamendo/status");
  return Boolean(data.enabled);
}

export async function searchJamendo(query: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ results: RawJamendoTrack[] }>("/api/jamendo/search", { q: query, limit });
  return normalize(data.results ?? []);
}

export async function jamendoPopular(limit = 12): Promise<Track[]> {
  const data = await getJson<{ results: RawJamendoTrack[] }>("/api/jamendo/popular", { limit });
  return normalize(data.results ?? []);
}

export async function jamendoArtistTracks(artistId: string, limit = 40): Promise<Track[]> {
  const data = await getJson<{ results: RawJamendoTrack[] }>("/api/jamendo/artist", { id: artistId, limit });
  return normalize(data.results ?? []);
}

export async function jamendoByTag(tag: string, limit = 25): Promise<Track[]> {
  const data = await getJson<{ results: RawJamendoTrack[] }>("/api/jamendo/tag", { name: tag, limit });
  return normalize(data.results ?? []);
}
