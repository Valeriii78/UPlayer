import { Track } from "@/lib/types";
import { searchYoutube } from "@/lib/youtube-client";
import { searchTracks } from "@/lib/audius-client";
import { searchSoundCloud } from "@/lib/soundcloud-client";
import { searchJamendo } from "@/lib/jamendo-client";
import { searchArchive } from "@/lib/archive-client";

/**
 * Name-based artist catalog search across every working source.
 *
 * The artist card / artist radio used to depend on Deezer alone — on networks
 * where api.deezer.com is unreachable the user saw «Исполнитель не найден» and
 * «треки не найдены» even though the artist obviously has songs. This module
 * builds the artist's track list from the SAME pipeline the main search uses
 * (YouTube, Audius, SoundCloud, Jamendo, Archive) filtered by artist name.
 */

/** Normalise a name for comparison: lowercase, ё→е, punctuation folded to spaces. */
export function normName(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Does the track's artist string refer to the given artist name? Exact or loose. */
export function artistMatches(trackArtist: string, name: string): boolean {
  const a = normName(trackArtist);
  const n = normName(name);
  if (!a || !n) return false;
  if (a === n) return true;
  // loose matching needs a long-enough name to avoid false positives
  if (n.length < 3 || a.length < 3) return false;
  return a.includes(n) || n.includes(a);
}

const cache = new Map<string, { at: number; tracks: Track[] }>();
const TTL = 10 * 60 * 1000;

/** All tracks of an artist found by name across live sources. Cached 10 min. */
export async function findArtistTracks(name: string, limit = 40): Promise<Track[]> {
  const key = normName(name);
  if (!key) return [];
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.tracks;

  const batches = await Promise.allSettled([
    searchYoutube(name, 40),
    searchTracks(name, 30),
    searchSoundCloud(name, 25),
    searchJamendo(name, 20),
    searchArchive(name, 15),
  ]);

  const out: Track[] = [];
  const seen = new Set<string>();
  // two passes: exact-name matches first, then loose contains-matches
  for (const strict of [true, false]) {
    for (const b of batches) {
      if (b.status !== "fulfilled") continue;
      for (const t of b.value) {
        if (seen.has(t.id)) continue;
        if (!t.artist || t.artist === "YouTube" || t.artist === "Неизвестный исполнитель") continue;
        if (!artistMatches(t.artist, name)) continue;
        const exact = normName(t.artist) === key;
        if (strict !== exact) continue;
        seen.add(t.id);
        out.push(t);
      }
    }
  }

  const tracks = out.slice(0, limit);
  cache.set(key, { at: Date.now(), tracks });
  return tracks;
}
