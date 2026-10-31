import { Track, splitArtistTitle } from "@/lib/types";
import type { YoutubeSong } from "@/lib/youtube";

/** Client-side access to the YouTube source via our /api/youtube proxy. */

async function getJson<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString().replace(window.location.origin, ""), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`YouTube request failed: ${res.status}`);
  return res.json() as Promise<T>;
}

function toTrack(song: YoutubeSong): Track {
  // "Artist - Title" in the video title beats the channel nickname:
  // users want the performer, not the uploader's channel name.
  const names = splitArtistTitle(song.title, song.uploader || "YouTube");
  return {
    id: `yt:${song.videoId}`,
    source: "youtube",
    nativeId: song.videoId,
    title: names.title,
    artist: names.artist,
    artistId: song.uploaderUrl,
    artworkSmall: song.thumbnail,
    artworkLarge: song.thumbnail,
    duration: song.duration,
    genre: null,
    mood: null,
    playCount: 0,
    favoriteCount: 0,
    releaseDate: null,
    createdAt: null,
    // audio bytes are proxied server-side (googlevideo binds URLs to IPs)
    streamUrl: `/api/youtube/stream/${song.videoId}`,
    permalink: `https://www.youtube.com/watch?v=${song.videoId}`,
  };
}

function normalize(list: YoutubeSong[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const song of list) {
    if (!song.videoId || seen.has(song.videoId)) continue;
    seen.add(song.videoId);
    out.push(toTrack(song));
  }
  return out;
}

export async function probeYoutube(): Promise<boolean> {
  const data = await getJson<{ enabled: boolean }>("/api/youtube/status");
  return Boolean(data.enabled);
}

export async function searchYoutube(query: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ results: YoutubeSong[] }>("/api/youtube/search", { q: query, limit });
  return normalize(data.results ?? []);
}
