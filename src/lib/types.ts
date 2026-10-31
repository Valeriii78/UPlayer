/** Normalized application types shared across the client. */

export type TrackSource = "audius" | "archive" | "radio" | "jamendo" | "soundcloud" | "deezer" | "youtube" | "itunes";

/** Human-readable source labels — shown in the small badge under each track, as in the original. */
export const SOURCE_LABELS: Record<TrackSource, string> = {
  audius: "Audius",
  archive: "Архив",
  radio: "Радио",
  jamendo: "Jamendo",
  soundcloud: "SoundCloud",
  deezer: "Deezer",
  youtube: "YouTube",
  itunes: "Apple",
};

export interface Track {
  id: string;
  /** which catalog the track comes from */
  source: TrackSource;
  /** Internet Archive item identifier (only for source === "archive") */
  archiveIdentifier?: string;
  title: string;
  artist: string;
  artistId: string;
  /** album name when the source catalog provides it (Apple charts etc.) */
  album?: string | null;
  artworkSmall: string | null;
  artworkLarge: string | null;
  duration: number;
  genre: string | null;
  mood: string | null;
  playCount: number;
  favoriteCount: number;
  releaseDate: string | null;
  createdAt: string | null;
  streamUrl: string;
  permalink: string | null;
  /** live streams (radio) have no duration and cannot be seeked */
  live?: boolean;
  /** original id inside the source catalog (used for related/artist lookups) */
  nativeId?: string;
  /** only a short preview is playable (Deezer public API gives 30 seconds) */
  previewOnly?: boolean;
  /** chart position when the track comes from a numbered feed (Apple RSS) */
  position?: number;
  /** preview URL kept on the upgraded full track — fallback if the embed dies */
  previewFallback?: string;
  /** source the preview came from (upgraded rows fall back to their own preview) */
  previewFrom?: TrackSource;
  /** internal: upgrade was already refused for this track, play as-is */
  noUpgrade?: boolean;
}

export interface RawAudiusUser {
  id: string;
  name: string;
  handle: string;
  profile_picture?: Record<string, string> | null;
  follower_count?: number;
}

export interface RawAudiusTrack {
  id: string;
  title: string;
  user?: RawAudiusUser;
  artwork?: Record<string, string> | null;
  duration?: number;
  genre?: string | null;
  mood?: string | null;
  play_count?: number;
  favorite_count?: number;
  repost_count?: number;
  release_date?: string | null;
  created_at?: string | null;
  permalink?: string | null;
  is_streamable?: boolean;
  is_delete?: boolean;
  is_unlisted?: boolean;
  stem_of?: unknown;
}

/**
 * Re-uploaded tracks often carry titles like "Modern Talking - Brother Louie",
 * while the uploader's nickname (which must NOT surface as the artist) is the
 * profile name. If the title carries an "Artist - Title" prefix, the artist
 * part wins; otherwise the source-provided name is kept.
 */
export function splitArtistTitle(rawTitle: string, fallbackArtist: string): { title: string; artist: string } {
  const raw = (rawTitle ?? "").trim();
  const m = raw.match(/^(.{2,80}?)\s+[–—-]\s+(.+)$/);
  if (!m) return { title: raw, artist: fallbackArtist };
  const artist = m[1].trim();
  const title = m[2].trim();
  if (!artist || !title) return { title: raw, artist: fallbackArtist };
  // "Track - Remix" style tails are still titles, not artists — the non-greedy
  // prefix already handles that, but guard against separator-only strings.
  if (/^(feat|ft|remix|mix|edit|cover)\b/i.test(artist)) return { title: raw, artist: fallbackArtist };
  return { title, artist };
}

export function normalizeTrack(raw: RawAudiusTrack): Track {
  const art = raw.artwork ?? {};
  const names = splitArtistTitle(raw.title ?? "", raw.user?.name || raw.user?.handle || "Неизвестный артист");
  return {
    id: raw.id,
    source: "audius",
    title: names.title || "Без названия",
    artist: names.artist,
    artistId: raw.user?.id ?? "",
    artworkSmall: art["150x150"] ?? art["480x480"] ?? art["1000x1000"] ?? null,
    artworkLarge: art["1000x1000"] ?? art["480x480"] ?? art["150x150"] ?? null,
    duration: raw.duration ?? 0,
    genre: raw.genre ?? null,
    mood: raw.mood ?? null,
    playCount: raw.play_count ?? 0,
    favoriteCount: raw.favorite_count ?? 0,
    releaseDate: raw.release_date ?? raw.created_at ?? null,
    createdAt: raw.created_at ?? null,
    streamUrl: `/api/audius/v1/tracks/${raw.id}/stream`,
    permalink: raw.permalink ? `https://audius.co${raw.permalink}` : null,
  };
}

export function normalizeList(payload: unknown): Track[] {
  const data =
    payload && typeof payload === "object" && "data" in payload
      ? (payload as { data?: unknown }).data
      : payload;

  if (!Array.isArray(data)) return [];

  return (data as RawAudiusTrack[])
    .filter(
      (t) =>
        t &&
        typeof t.id === "string" &&
        !t.is_delete &&
        !t.is_unlisted &&
        !t.stem_of &&
        t.is_streamable !== false
    )
    .map(normalizeTrack);
}
