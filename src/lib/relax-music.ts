import { Track } from "@/lib/types";
import { searchYoutube } from "@/lib/youtube-client";
import { searchSoundCloud } from "@/lib/soundcloud-client";
import { searchJamendo } from "@/lib/jamendo-client";
import { searchArchive } from "@/lib/archive-client";
import { normName, normTitle } from "@/lib/artist-tracks";

/**
 * Relax MELODIES («релакс-мелодии» по ТЗ) — real calm music for the RELAX
 * tab, on top of the synthesized nature sounds. YouTube search is the primary
 * source (always on; the tracks play through the regular player and the
 * full-track pipeline); SoundCloud / Jamendo / Archive join opportunistically
 * when they are up and configured. Everything plays through the regular
 * player, so the queue and downloads work as usual.
 */

/** calm-music queries, one batch per mood */
const QUOTES = [
  "relaxation music",
  "ambient music",
  "meditation music",
  "chillout lounge",
  "calm piano music",
] as const;

let cache: { at: number; tracks: Track[] } | null = null;
const TTL = 15 * 60 * 1000;

/** deterministic light shuffle so the order is not identical every open */
function softShuffle(list: Track[], seed = Date.now() / 60000): Track[] {
  const out = [...list];
  let s = Math.floor(seed) || 1;
  const rnd = () => {
    s = (s * 1103515245 + 12345) & 0x7fffffff;
    return s / 0x7fffffff;
  };
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = Math.floor(rnd() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/** drop exact duplicates (same id or same artist+title) and unusable rows */
function dedupeByIdentity(list: Track[]): Track[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const out: Track[] = [];
  for (const t of list) {
    if (!t || !t.title || seenIds.has(t.id)) continue;
    if (t.artist === "YouTube" || t.artist === "Неизвестный исполнитель") continue;
    const key = `${normName(t.artist)}|${normTitle(t.title)}`;
    if (key.length > 1 && seenKeys.has(key)) continue;
    seenIds.add(t.id);
    if (key.length > 1) seenKeys.add(key);
    out.push(t);
  }
  return out;
}

/** round-robin merge: the top of the list mixes moods, not one long block */
function interleave(batches: Track[][]): Track[] {
  const nonEmpty = batches.filter((b) => b.length > 0);
  const out: Track[] = [];
  const cursors = nonEmpty.map(() => 0);
  let done = false;
  while (!done) {
    done = true;
    for (let i = 0; i < nonEmpty.length; i += 1) {
      const t = nonEmpty[i][cursors[i]];
      if (t !== undefined) {
        done = false;
        cursors[i] += 1;
        out.push(t);
      }
    }
  }
  return out;
}

export async function relaxMelodies(limit = 40): Promise<Track[]> {
  if (cache && Date.now() - cache.at < TTL) return cache.tracks;

  const settled = await Promise.allSettled([
    ...QUOTES.map((q) => searchYoutube(q, 14)),
    searchSoundCloud("ambient relax chill", 20),
    searchJamendo("relaxation", 20),
    searchArchive("relaxation music", 12),
  ]);

  const batches = settled
    .filter((r): r is PromiseFulfilledResult<Track[]> => r.status === "fulfilled")
    .map((r) => r.value);

  const merged = dedupeByIdentity(interleave(batches));
  const tracks = softShuffle(merged).slice(0, limit);
  if (tracks.length > 0) cache = { at: Date.now(), tracks };
  return tracks;
}
