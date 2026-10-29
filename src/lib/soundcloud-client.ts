import { Track } from "@/lib/types";
import type { RawSCTrack, RawSCUser } from "@/lib/soundcloud";

/** Client-side access to the SoundCloud source via our /api/soundcloud proxy. */

async function getJson<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString().replace(window.location.origin, ""), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`SoundCloud request failed: ${res.status}`);
  return res.json() as Promise<T>;
}

function biggerArtwork(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(/-(large|t67x67|t120x120|t200x200)\./, "-t200x200.");
}

function largeArtwork(url: string | null | undefined): string | null {
  if (!url) return null;
  return url.replace(/-(large|t67x67|t120x120|t200x200)\./, "-t500x500.");
}

export function toSCTrack(raw: RawSCTrack): Track {
  const art = raw.artwork_url ?? raw.user?.avatar_url ?? null;
  return {
    id: `sc:${raw.id}`,
    source: "soundcloud",
    nativeId: raw.id != null ? String(raw.id) : "",
    title: raw.title ?? "Без названия",
    artist: raw.publisher_metadata?.artist || raw.user?.username || "Неизвестный исполнитель",
    artistId: raw.user?.id != null ? String(raw.user.id) : "",
    artworkSmall: biggerArtwork(art),
    artworkLarge: largeArtwork(art),
    duration: typeof raw.duration === "number" ? Math.round(raw.duration / 1000) : 0,
    genre: raw.genre ?? null,
    mood: null,
    playCount: raw.playback_count ?? 0,
    favoriteCount: raw.likes_count ?? 0,
    releaseDate: raw.created_at ?? null,
    createdAt: raw.created_at ?? null,
    // resolved to a signed HLS playlist by our proxy (302)
    streamUrl: `/api/soundcloud/stream/${raw.id}`,
    permalink: raw.permalink_url ?? null,
  };
}

function normalize(list: RawSCTrack[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const raw of list) {
    if (raw.id == null || seen.has(String(raw.id))) continue;
    seen.add(String(raw.id));
    out.push(toSCTrack(raw));
  }
  return out;
}

export interface SCStatus {
  enabled: boolean;
  configured: boolean;
}

export async function probeSoundCloud(): Promise<boolean> {
  const data = await getJson<SCStatus>("/api/soundcloud/status");
  return Boolean(data.enabled);
}

export async function searchSoundCloud(query: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ results: RawSCTrack[] }>("/api/soundcloud/search", { q: query, limit });
  return normalize(data.results ?? []);
}

/** Global chart for the empty-search suggestion list. */
export async function soundCloudPopular(limit = 12): Promise<Track[]> {
  const data = await getJson<{ results: RawSCTrack[] }>("/api/soundcloud/popular", { limit });
  return normalize(data.results ?? []);
}

export interface SCUserResult {
  id: string;
  username: string;
  avatar: string | null;
  trackCount: number;
}

export async function searchSCArtists(query: string, limit = 8): Promise<SCUserResult[]> {
  const data = await getJson<{ users: RawSCUser[] }>("/api/soundcloud/artist", { q: query, limit });
  return (data.users ?? []).map((u) => ({
    id: String(u.id),
    username: u.username ?? "",
    avatar: u.avatar_url ?? null,
    trackCount: u.track_count ?? 0,
  }));
}

export async function scUserTracks(userId: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ results: RawSCTrack[] }>("/api/soundcloud/usert", { id: userId, limit });
  return normalize(data.results ?? []);
}

export async function scRelatedTracks(nativeTrackId: string, limit = 25): Promise<Track[]> {
  const data = await getJson<{ results: RawSCTrack[] }>("/api/soundcloud/related", { id: nativeTrackId, limit });
  return normalize(data.results ?? []);
}
