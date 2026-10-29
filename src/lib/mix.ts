import { Track } from "@/lib/types";
import { fetchArtistTracks, fetchSimilarCandidates } from "@/lib/audius-client";
import { searchArchiveByCreator } from "@/lib/archive-client";
import { usePlayer } from "@/lib/store/player";

/**
 * In-playback mixes:
 *  - startArtistRadio(seed): everything by the seed's artist, top plays first
 *  - startSimilarMix(seed):  keep the seed playing, fill the queue with similar tracks
 */

function dedupe(pool: Track[], excludeIds: Set<string>): Track[] {
  const out: Track[] = [];
  for (const t of pool) {
    if (excludeIds.has(t.id)) continue;
    excludeIds.add(t.id);
    out.push(t);
  }
  return out;
}

/** Radio of the artist behind the seed track. Returns false when nothing was found. */
export async function startArtistRadio(seed: Track): Promise<boolean> {
  let pool: Track[] = [];

  if (seed.source === "archive" && seed.artist && seed.artist !== "Неизвестный исполнитель") {
    pool = await searchArchiveByCreator(seed.artist, 40).catch(() => []);
  } else if (seed.source === "audius" && seed.artistId) {
    pool = await fetchArtistTracks(seed.artistId, 40).catch(() => []);
  }

  pool = dedupe(pool, new Set([seed.id]));
  // top of the radio: the seed itself, then everything by the artist
  const radio = [seed, ...pool];

  usePlayer.getState().playQueueAt(radio, 0);
  return pool.length > 0;
}

/** Similar mix. Keeps the current playback untouched, replaces the rest of the queue. */
export async function startSimilarMix(seed: Track): Promise<boolean> {
  let pool: Track[] = [];

  if (seed.source === "archive") {
    // approximate similarity inside the archive: same creator, then keyword mixes
    const batches: Track[][] = [];
    if (seed.artist && seed.artist !== "Неизвестный исполнитель") {
      batches.push(await searchArchiveByCreator(seed.artist, 30).catch(() => []));
    }
    const words = seed.title.split(/\s+/).filter((w) => w.length > 3).slice(0, 3);
    if (words.length > 0) {
      const { searchArchive } = await import("@/lib/archive-client");
      batches.push(await searchArchive(words.join(" "), 30).catch(() => []));
    }
    pool = dedupe(batches.flat(), new Set([seed.id]));
  } else {
    pool = dedupe(await fetchSimilarCandidates(seed, 40).catch(() => []), new Set([seed.id]));
  }

  if (pool.length === 0) return false;
  usePlayer.getState().extendQueueAfterCurrent(pool);
  return true;
}
