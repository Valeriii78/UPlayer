import { Track } from "@/lib/types";
import { searchYoutube } from "@/lib/youtube-client";
import { searchTracks } from "@/lib/audius-client";
import { searchSoundCloud } from "@/lib/soundcloud-client";
import { searchJamendo } from "@/lib/jamendo-client";
import { searchDeezer } from "@/lib/deezer-client";
import { searchArchive } from "@/lib/archive-client";
import { artistMatches, mergeArtistCatalog, normName, normTitle } from "@/lib/artist-tracks";

/**
 * «Другие версии» — a feature from the original player: the same song in
 * other performances (covers, live, other-catalog releases). We find every
 * recording whose normalized TITLE equals the seed's and whose ARTIST is a
 * different one, across all live sources.
 *
 * cache: one 10-minute entry per seed track.
 */

const cache = new Map<string, { at: number; tracks: Track[] }>();
const TTL = 10 * 60 * 1000;

export async function findOtherVersions(seed: Track, limit = 12): Promise<Track[]> {
  const title = (seed.title || "").trim();
  const key = `v|${normName(seed.artist)}|${normTitle(title)}`;
  if (!title) return [];
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.tracks;

  const batches = await Promise.allSettled([
    searchYoutube(title, 25),
    searchTracks(title, 20),
    searchSoundCloud(title, 20),
    searchDeezer(title, 25),
    searchJamendo(title, 15),
    searchArchive(title, 12),
  ]);

  const found: Track[] = [];
  for (const r of batches) {
    if (r.status === "fulfilled") found.push(...r.value);
  }

  const seedKey = `${normName(seed.artist)}|${normTitle(title)}`;
  const versions = mergeArtistCatalog(found)
    .filter((t) => {
      if (t.id === seed.id) return false;
      if (!t.title) return false;
      // the same song (normalized title), a DIFFERENT performer
      const tk = `${normName(t.artist)}|${normTitle(t.title)}`;
      if (tk === seedKey) return false;
      if (!normTitle(t.title) || normTitle(t.title) !== normTitle(title)) return false;
      if (t.artist && artistMatches(t.artist, seed.artist)) return false;
      if (t.artist === "Неизвестный исполнитель" || t.artist === "YouTube") return false;
      return true;
    })
    .slice(0, limit);

  cache.set(key, { at: Date.now(), tracks: versions });
  return versions;
}
