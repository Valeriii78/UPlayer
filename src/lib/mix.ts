import { Track } from "@/lib/types";
import { fetchArtistTracks, fetchSimilarCandidates } from "@/lib/audius-client";
import { searchArchiveByCreator } from "@/lib/archive-client";
import { stationsByTag, topStations } from "@/lib/radio-client";
import { jamendoArtistTracks, jamendoByTag, jamendoPopular } from "@/lib/jamendo-client";
import { usePlayer } from "@/lib/store/player";

/**
 * In-playback mixes, available from every source:
 *  - startArtistRadio(seed): everything by the seed's artist, top plays first
 *  - startSimilarMix(seed):  keep the seed playing, fill the queue with similar tracks
 *
 * Source mapping:
 *  - audius  : /users/{id}/tracks + trending-based candidates
 *  - archive : creator search (Solr)
 *  - radio   : stations sharing the seed's tag, else top stations
 *  - jamendo : artist_id tracks + same-genre tag search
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
  // radio stations have no "artist catalog" — the UI hides the pill for them
  if (seed.source === "radio") return false;

  let pool: Track[] = [];

  if (seed.source === "archive" && seed.artist && seed.artist !== "Неизвестный исполнитель") {
    pool = await searchArchiveByCreator(seed.artist, 40).catch(() => []);
  } else if (seed.source === "jamendo" && seed.artistId) {
    pool = await jamendoArtistTracks(seed.artistId, 40).catch(() => []);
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

  if (seed.source === "radio") {
    // similarity for stations = same tag, fallback to the most popular stations
    const tag = seed.genre?.toLowerCase() ?? "";
    pool = tag ? await stationsByTag(tag, 25).catch(() => []) : [];
    if (pool.length === 0) {
      pool = await topStations(25).catch(() => []);
    }
    pool = dedupe(pool, new Set([seed.id]));
  } else if (seed.source === "archive") {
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
  } else if (seed.source === "jamendo") {
    const batches: Track[][] = [];
    if (seed.artistId) {
      batches.push(await jamendoArtistTracks(seed.artistId, 20).catch(() => []));
    }
    if (seed.genre) {
      batches.push(await jamendoByTag(seed.genre, 25).catch(() => []));
    }
    if (batches.length === 0) {
      batches.push(await jamendoPopular(25).catch(() => []));
    }
    pool = dedupe(batches.flat(), new Set([seed.id]));
  } else {
    pool = dedupe(await fetchSimilarCandidates(seed, 40).catch(() => []), new Set([seed.id]));
  }

  if (pool.length === 0) return false;
  usePlayer.getState().extendQueueAfterCurrent(pool);
  return true;
}
