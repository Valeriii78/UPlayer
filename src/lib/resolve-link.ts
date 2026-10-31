"use client";

/**
 * Paste-a-link resolver — mirrors the original's «Добавить по ссылке»:
 * a track link from YouTube / SoundCloud / Deezer turns into a playable
 * Track. Playlist links are handled by the import flow (Playlists tab).
 */

import { Track } from "@/lib/types";
import { toSCTrack } from "@/lib/soundcloud-client";
import type { RawSCTrack } from "@/lib/soundcloud";

export type ResolveResult =
  | { kind: "track"; track: Track; more?: number }
  | { kind: "tracks"; tracks: Track[] }
  | { kind: "playlist"; provider: string }
  | { kind: "unsupported" }
  | { kind: "not_found" };

function youtubeId(url: URL): string | null {
  if (/^(www\.|music\.)?youtube\.com$/.test(url.hostname)) {
    if (url.pathname === "/watch") return url.searchParams.get("v");
    const m = url.pathname.match(/^\/(shorts|embed)\/([A-Za-z0-9_-]{6,})/);
    if (m) return m[2];
    return null;
  }
  if (url.hostname === "youtu.be") {
    return url.pathname.slice(1).match(/^[A-Za-z0-9_-]{6,}/)?.[0] ?? null;
  }
  return null;
}

/** oEmbed title lookup (best effort — falls back to a generic caption). */
async function youtubeMeta(
  videoId: string
): Promise<{ title: string; author: string; thumb: string | null }> {
  const fallback = {
    title: "Трек с YouTube",
    author: "YouTube",
    thumb: `https://i.ytimg.com/vi/${videoId}/mqdefault.jpg`,
  };
  try {
    const res = await fetch(
      `https://noembed.com/embed?url=${encodeURIComponent(`https://www.youtube.com/watch?v=${videoId}`)}`,
      { signal: AbortSignal.timeout(8000) }
    );
    if (!res.ok) return fallback;
    const j = (await res.json()) as { title?: string; author_name?: string; error?: string; thumbnail_url?: string };
    if (j.error || !j.title) return fallback;
    return {
      title: j.title,
      author: j.author_name ?? "YouTube",
      thumb: j.thumbnail_url ?? fallback.thumb,
    };
  } catch {
    return fallback;
  }
}

async function deezerTrack(id: string): Promise<Track | null> {
  try {
    const res = await fetch(`https://api.deezer.com/track/${id}`, {
      signal: AbortSignal.timeout(9000),
    });
    if (!res.ok) return null;
    const raw = (await res.json()) as {
      id?: number;
      title?: string;
      preview?: string;
      duration?: number;
      link?: string;
      artist?: { name?: string; id?: number; picture_medium?: string };
      album?: { cover_medium?: string; cover_big?: string };
      error?: unknown;
    };
    if (!raw.id || !raw.preview) return null;
    const art = raw.album?.cover_big || raw.album?.cover_medium || raw.artist?.picture_medium || null;
    return {
      id: `dz:${raw.id}`,
      source: "deezer",
      nativeId: String(raw.id),
      title: raw.title ?? "Без названия",
      artist: raw.artist?.name ?? "Неизвестный исполнитель",
      artistId: raw.artist?.id != null ? String(raw.artist.id) : "",
      artworkSmall: art,
      artworkLarge: art,
      duration: raw.duration ?? 30,
      genre: null,
      mood: null,
      playCount: 0,
      favoriteCount: 0,
      releaseDate: null,
      createdAt: null,
      streamUrl: raw.preview,
      permalink: raw.link ?? null,
      previewOnly: true,
    };
  } catch {
    return null;
  }
}

async function soundcloudTracks(url: string): Promise<Track[]> {
  try {
    const res = await fetch(`/api/soundcloud/resolve?url=${encodeURIComponent(url)}`, {
      signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) return [];
    const j = (await res.json()) as { results?: RawSCTrack[] };
    return (j.results ?? []).map(toSCTrack);
  } catch {
    return [];
  }
}

export async function resolveLink(raw: string): Promise<ResolveResult> {
  const text = raw.trim();
  let url: URL;
  try {
    url = new URL(text.startsWith("http") ? text : `https://${text}`);
  } catch {
    return { kind: "not_found" };
  }
  const host = url.hostname.replace(/^www\./, "");

  // --- YouTube -------------------------------------------------------------
  const ytId = youtubeId(url);
  if (ytId) {
    const meta = await youtubeMeta(ytId);
    const track: Track = {
      id: `yt:${ytId}`,
      source: "youtube",
      nativeId: ytId,
      title: meta.title,
      artist: meta.author,
      artistId: "",
      artworkSmall: meta.thumb,
      artworkLarge: meta.thumb,
      duration: 0,
      genre: null,
      mood: null,
      playCount: 0,
      favoriteCount: 0,
      releaseDate: null,
      createdAt: null,
      streamUrl: `/api/youtube/stream/${ytId}`,
      permalink: url.toString(),
    };
    return { kind: "track", track };
  }

  // --- SoundCloud ----------------------------------------------------------
  if (host === "soundcloud.com" || host === "snd.sc") {
    const tracks = await soundcloudTracks(url.toString());
    if (tracks.length === 1) return { kind: "track", track: tracks[0] };
    if (tracks.length > 1) return { kind: "tracks", tracks };
    return { kind: "not_found" };
  }

  // --- Deezer --------------------------------------------------------------
  if (host.endsWith("deezer.com") || host.endsWith("deezer.page.link")) {
    const m = url.pathname.match(/\/track\/(\d+)/);
    if (m) {
      const track = await deezerTrack(m[1]);
      if (track) return { kind: "track", track };
      return { kind: "not_found" };
    }
    if (/\/(playlist|album)\/\d+/.test(url.pathname)) {
      return { kind: "playlist", provider: "Deezer" };
    }
    return { kind: "unsupported" };
  }

  // --- Audius --------------------------------------------------------------
  if (host.endsWith("audius.co")) {
    return { kind: "playlist", provider: "Audius" };
  }

  // --- playlist-oriented services (import flow handles them) ---------------
  if (/music\.yandex\.(ru|com)$/.test(host) || host === "youtube.com" || host === "spotify.com") {
    return { kind: "playlist", provider: host };
  }

  return { kind: "unsupported" };
}
