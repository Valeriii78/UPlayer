import { Track, splitArtistTitle } from "@/lib/types";
import type { ArchiveSearchDoc } from "@/lib/archive";

/** Client-side access to the Internet Archive source via our /api/archive proxy. */

async function getJson<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString().replace(window.location.origin, ""), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Archive request failed: ${res.status}`);
  return res.json() as Promise<T>;
}

function toTrack(doc: ArchiveSearchDoc): Track {
  // the real creator wins; "Artist - Title" from the item name is the fallback;
  // the uploader/collection nickname must never surface as the performer
  const names = doc.creators[0]
    ? { title: doc.title, artist: doc.creators[0] }
    : splitArtistTitle(doc.title, "Неизвестный исполнитель");
  return {
    id: `arxiv:${doc.identifier}`,
    source: "archive",
    archiveIdentifier: doc.identifier,
    title: names.title,
    artist: names.artist,
    artistId: doc.creators[0] ?? "",
    artworkSmall: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
    artworkLarge: `https://archive.org/services/img/${encodeURIComponent(doc.identifier)}`,
    duration: 0, // resolved lazily together with the stream URL
    genre: null,
    mood: null,
    playCount: doc.downloads,
    favoriteCount: 0,
    releaseDate: doc.year ? `${doc.year}-01-01` : null,
    createdAt: null,
    streamUrl: "", // resolved lazily: /api/archive/metadata/{identifier}
    permalink: `https://archive.org/details/${doc.identifier}`,
  };
}

function normalizeDocs(docs: ArchiveSearchDoc[]): Track[] {
  const localIds = new Set<string>();
  const out: Track[] = [];
  for (const doc of docs) {
    if (localIds.has(doc.identifier)) continue;
    localIds.add(doc.identifier);
    out.push(toTrack(doc));
  }
  return out;
}

export async function searchArchive(query: string, rows = 40): Promise<Track[]> {
  const data = await getJson<{ docs: ArchiveSearchDoc[] }>("/api/archive/search", {
    q: query,
    rows,
  });
  return normalizeDocs(data.docs ?? []);
}

/** Popular archive music for the suggestion list when the query is empty. */
export async function archivePopular(rows = 30): Promise<Track[]> {
  const data = await getJson<{ docs: ArchiveSearchDoc[] }>("/api/archive/search", { rows });
  return normalizeDocs(data.docs ?? []);
}

/** Everything by the same creator — powers "радио автора" for archive tracks. */
export async function searchArchiveByCreator(creator: string, rows = 30): Promise<Track[]> {
  const data = await getJson<{ docs: ArchiveSearchDoc[] }>("/api/archive/search", {
    creator,
    rows,
  });
  return normalizeDocs(data.docs ?? []);
}

export interface ArchivePlaybackInfo {
  streamUrl: string;
  duration: number;
}

/** Resolve a playable direct MP3 URL for an archive track (lazily, once). */
export async function resolveArchivePlayback(identifier: string): Promise<ArchivePlaybackInfo> {
  const data = await getJson<ArchivePlaybackInfo & { title?: string | null }>(
    `/api/archive/metadata/${encodeURIComponent(identifier)}`
  );
  return { streamUrl: data.streamUrl, duration: data.duration ?? 0 };
}
