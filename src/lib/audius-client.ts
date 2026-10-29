import { normalizeList, Track } from "@/lib/types";

/** Client-side data access: all requests go through our own /api/audius proxy. */

async function getJson(path: string, params: Record<string, string | number | undefined>): Promise<unknown> {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString().replace(window.location.origin, ""), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Audius request failed: ${res.status}`);
  return res.json();
}

export interface TrendingOptions {
  genre?: string;
  time?: "week" | "month" | "year" | "allTime";
  limit?: number;
  offset?: number;
}

export async function fetchTrending(opts: TrendingOptions = {}): Promise<Track[]> {
  const json = await getJson("/api/audius/v1/tracks/trending", {
    genre: opts.genre,
    time: opts.time ?? "week",
    limit: opts.limit ?? 30,
    offset: opts.offset ?? 0,
  });
  return normalizeList(json);
}

export async function fetchUnderground(limit = 30, offset = 0): Promise<Track[]> {
  const json = await getJson("/api/audius/v1/tracks/trending/underground", { limit, offset });
  return normalizeList(json);
}

export async function searchTracks(query: string, limit = 30): Promise<Track[]> {
  const json = await getJson("/api/audius/v1/tracks/search", { query, limit });
  return normalizeList(json);
}

export async function fetchArtistTracks(artistId: string, limit = 20): Promise<Track[]> {
  const json = await getJson(`/api/audius/v1/users/${artistId}/tracks`, { limit, sort: "plays" });
  return normalizeList(json);
}

/**
 * Candidate pool for the "similar mix".
 * The public /v1/tracks/{id}/similar endpoint is not available on all discovery
 * nodes, so we approximate it: same-genre trending + this artist's tracks + fresh picks.
 */
export async function fetchSimilarCandidates(seed: Track, limit = 40): Promise<Track[]> {
  const requests: Promise<Track[]>[] = [
    seed.genre
      ? fetchTrending({ genre: seed.genre, time: "month", limit: Math.round(limit * 0.7) })
      : Promise.resolve([]),
    fetchUnderground(Math.round(limit * 0.3)).catch(() => []),
  ];
  if (seed.artistId) {
    requests.push(fetchArtistTracks(seed.artistId, 12).catch(() => []));
  }
  const batches = await Promise.all(requests);
  const seen = new Set<string>([seed.id]);
  const out: Track[] = [];
  // interleave batches so the mix is varied rather than genre-blocks
  const maxLen = Math.max(...batches.map((b) => b.length), 0);
  for (let i = 0; i < maxLen; i++) {
    for (const batch of batches) {
      const t = batch[i];
      if (t && !seen.has(t.id)) {
        seen.add(t.id);
        out.push(t);
      }
    }
  }
  return out;
}

/** Popular Audius genres for chips / wave blending. */
export const AUDIUS_GENRES = [
  "Electronic",
  "Hip-Hop/Rap",
  "Pop",
  "Rock",
  "House",
  "Techno",
  "Deep House",
  "Drum & Bass",
  "Dubstep",
  "Trap",
  "Lo-Fi",
  "Ambient",
  "R&B/Soul",
  "Jazz",
  "Classical",
  "Metal",
  "World",
  "Soundtrack",
] as const;

export const GENRE_LABELS: Record<string, string> = {
  "Electronic": "Электроника",
  "Hip-Hop/Rap": "Хип-хоп",
  "Pop": "Поп",
  "Rock": "Рок",
  "House": "Хаус",
  "Techno": "Техно",
  "Deep House": "Дип-хаус",
  "Drum & Bass": "Драм-н-бейс",
  "Dubstep": "Дабстеп",
  "Trap": "Трэп",
  "Lo-Fi": "Лоу-фай",
  "Ambient": "Эмбиент",
  "R&B/Soul": "R&B",
  "Jazz": "Джаз",
  "Classical": "Классика",
  "Metal": "Метал",
  "World": "Мир",
  "Soundtrack": "Саундтрек",
};

export function genreLabel(genre: string | null): string {
  if (!genre) return "Без жанра";
  return GENRE_LABELS[genre] ?? genre;
}
