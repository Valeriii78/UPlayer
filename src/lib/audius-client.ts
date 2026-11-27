import { normalizeList, Track } from "@/lib/types";
import { resolveLang, useSettings } from "@/lib/store/settings";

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

/** Ukrainian genre labels — the UI language is selectable and a Ukrainian
 *  interface must not show Russian genre names. Covers Audius genres plus the
 *  English genres that reach the UI through the Apple chart / iTunes lookup. */
export const GENRE_LABELS_UK: Record<string, string> = {
  "Electronic": "Електронна",
  "Electronica": "Електроніка",
  "Hip-Hop/Rap": "Хіп-хоп",
  "Hip-Hop": "Хіп-хоп",
  "Rap": "Реп",
  "Pop": "Поп",
  "Traditional Pop": "Традиційний поп",
  "Indie Pop": "Інді-поп",
  "Rock": "Рок",
  "Pop/Rock": "Поп-рок",
  "Rock & Roll": "Рок-н-рол",
  "Indie Rock": "Інді-рок",
  "House": "Хаус",
  "Deep House": "Діп-хаус",
  "Techno": "Техно",
  "Drum & Bass": "Драм-енд-бейс",
  "Dubstep": "Дабстеп",
  "Trap": "Треп",
  "Lo-Fi": "Лоу-фай",
  "Ambient": "Ембієнт",
  "R&B/Soul": "R&B/Соул",
  "Urban/R&B": "Міський R&B",
  "Jazz": "Джаз",
  "Classical": "Класична",
  "Metal": "Метал",
  "World": "Світова",
  "Soundtrack": "Саундтрек",
  "Dance": "Танцювальна",
  "Alternative": "Альтернативна",
  "Alternative Folk": "Альтернативний фолк",
  "Indie": "Інді",
  "Folk": "Фолк",
  "Country": "Кантрі",
  "Blues": "Блюз",
  "Reggae": "Реґі",
  "Disco": "Диско",
  "Funk": "Фанк",
  "Christian": "Християнська",
  "Latin": "Латина",
  "K-Pop": "К-поп",
  "New Age": "Нью-ейдж",
  "Easy Listening": "Естрадна",
  "Children's Music": "Дитяча музика",
  "Singer/Songwriter": "Авторська пісня",
};

export function genreLabel(genre: string | null, lang?: string): string {
  const l = lang ?? resolveLang(useSettings.getState());
  if (!genre) return l === "uk" ? "Без жанру" : "Без жанра";
  const dict = l === "uk" ? GENRE_LABELS_UK : l === "ru" ? GENRE_LABELS : null;
  return dict?.[genre] ?? genre;
}
