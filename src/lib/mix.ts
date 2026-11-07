import { Track } from "@/lib/types";
import { fetchArtistTracks, fetchSimilarCandidates } from "@/lib/audius-client";
import { searchArchiveByCreator } from "@/lib/archive-client";
import { stationsByTag, topStations } from "@/lib/radio-client";
import { jamendoArtistTracks, jamendoByTag, jamendoPopular } from "@/lib/jamendo-client";
import {
  scRelatedTracks,
  scUserTracks,
  searchSoundCloud,
} from "@/lib/soundcloud-client";
import { deezerArtistRadio, deezerArtistTop, searchDeezer } from "@/lib/deezer-client";
import { searchYoutube } from "@/lib/youtube-client";
import { artistMatches, findArtistTracks, mergeArtistCatalog } from "@/lib/artist-tracks";
import { usePlayer } from "@/lib/store/player";

/**
 * In-playback mixes, available from every source:
 *  - startArtistRadio(seed): everything by the seed's artist, top plays first
 *  - startSimilarMix(seed):  keep the seed playing, fill the queue with similar tracks
 *
 * Source mapping:
 *  - audius     : /users/{id}/tracks + trending-based candidates
 *  - archive    : creator search (Solr)
 *  - radio      : stations sharing the seed's tag, else top stations
 *  - jamendo    : artist_id tracks + same-genre tag search
 *  - soundcloud : user tracks, else search by artist name; related for mixes
 *  - deezer     : artist top; artist radio (flow) for mixes
 *  - youtube    : search by uploader name (best effort)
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

/** An artist name we can actually search by. */
function usableArtist(artist: string | null): string | null {
  if (!artist) return null;
  if (artist === "YouTube" || artist === "Неизвестный исполнитель" || artist === "Unknown") return null;
  return artist;
}

/**
 * Unified catalog for ANY source: search by artist name across all live
 * sources (YouTube, Audius, SoundCloud, Jamendo, Archive, Deezer). Fixes
 * «треки исполнителя не найдены» when the source-specific catalog is empty or
 * unreachable (Deezer behind Akamai, a one-video uploader channel, and so on).
 */
async function fallbackByName(
  artist: string | null,
  excludeIds: Set<string>,
  preferredSource?: string
): Promise<Track[]> {
  const name = usableArtist(artist);
  if (!name) return [];
  const pool = await findArtistTracks(name, { limit: 40, preferredSource }).catch(() => [] as Track[]);
  return dedupe(pool, excludeIds);
}

/** Radio of the artist behind the seed track. Returns false when nothing was found. */
export async function startArtistRadio(seed: Track): Promise<boolean> {
  // radio stations have no "artist catalog" — the UI hides the pill for them
  if (seed.source === "radio") return false;

  // Source-specific extras (uploader/user/creator catalogs). Kept as a
  // SEPARATE layer that goes AFTER the unified catalog, so the head of the
  // radio list is exactly the same list the artist card shows.
  let extras: Track[] = [];

  if (seed.source === "deezer" && seed.artistId) {
    // Deezer artist catalog: flow → top → name search. The 30-second previews
    // are upgraded to full tracks by the player, so they are fine here.
    extras = await deezerArtistRadio(seed.artistId, 40).catch(() => []);
    if (extras.length === 0) {
      extras = await deezerArtistTop(seed.artistId, 40).catch(() => []);
    }
    if (extras.length === 0 && seed.artist) {
      extras = await searchDeezer(seed.artist, 40).catch(() => []);
    }
  } else if (seed.source === "deezer" && seed.artist) {
    // no artistId on the seed — find the artist by name
    const byName = await searchDeezer(seed.artist, 40).catch(() => []);
    extras = byName.filter((t) => t.artist.toLowerCase() === seed.artist.toLowerCase());
    if (extras.length === 0) extras = byName;
  } else if (seed.source === "archive" && seed.artist && seed.artist !== "Неизвестный исполнитель") {
    extras = await searchArchiveByCreator(seed.artist, 40).catch(() => []);
  } else if (seed.source === "jamendo" && seed.artistId) {
    extras = await jamendoArtistTracks(seed.artistId, 40).catch(() => []);
  } else if (seed.source === "soundcloud") {
    if (seed.artistId) {
      extras = await scUserTracks(seed.artistId, 40).catch(() => []);
    }
    if (extras.length === 0 && seed.artist) {
      const byName = await searchSoundCloud(seed.artist, 30).catch(() => []);
      extras = byName.filter((t) => t.artist.toLowerCase().includes(seed.artist.toLowerCase()));
    }
  } else if (seed.source === "youtube") {
    // artist on YouTube tracks is parsed from the title, while artistId is the
    // uploader channel URL — filter by BOTH, but never require the uploader:
    // a song uploaded by a one-video channel used to zero out the whole radio
    const byName = seed.artist ? await searchYoutube(seed.artist, 30).catch(() => []) : [];
    const uploader = seed.artistId;
    const sameUploader = uploader ? byName.filter((t) => t.artistId === uploader) : [];
    const sameArtist = seed.artist
      ? byName.filter((t) => t.artistId !== uploader && artistMatches(t.artist, seed.artist))
      : [];
    extras = [...sameUploader, ...sameArtist];
  } else if (seed.source === "audius" && seed.artistId) {
    extras = await fetchArtistTracks(seed.artistId, 40).catch(() => []);
  }

  // The UNIFIED multi-source catalog leads the list — the SAME one the artist
  // card shows (findArtistTracks by name, preferredSource "deezer" so the
  // cache key AND the interleave order match the card exactly). For a Deezer
  // seed the card also leads with the artist's own Deezer top, so we reproduce
  // that here; every other seed gets the unified catalog straight away.
  // Source-specific extras follow after, deduplicated across sources. Result:
  // «Карточка исполнителя → Слушать» and the in-player «АВТОР» radio always
  // show the SAME playlist.
  const unified = await fallbackByName(seed.artist, new Set([seed.id]), "deezer");
  const cardTop =
    seed.source === "deezer" && seed.artistId
      ? await deezerArtistTop(seed.artistId, 20).catch(() => [] as Track[])
      : [];
  const pool = mergeArtistCatalog(cardTop, unified, extras);

  const deduped = dedupe(pool, new Set([seed.id]));
  // top of the radio: the seed itself, then everything by the artist
  const radio = [seed, ...deduped];

  usePlayer.getState().playQueueAt(radio, 0);
  return deduped.length > 0;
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
  } else if (seed.source === "soundcloud") {
    const batches: Track[][] = [];
    if (seed.nativeId) {
      batches.push(await scRelatedTracks(seed.nativeId, 30).catch(() => []));
    }
    if (batches.length === 0 && seed.artistId) {
      batches.push(await scUserTracks(seed.artistId, 25).catch(() => []));
    }
    if (batches.length === 0 && seed.genre) {
      batches.push(await searchSoundCloud(seed.genre, 25).catch(() => []));
    }
    pool = dedupe(batches.flat(), new Set([seed.id]));
  } else if (seed.source === "deezer") {
    const batches: Track[][] = [];
    if (seed.artistId) {
      batches.push(await deezerArtistRadio(seed.artistId, 25).catch(() => []));
      if (batches[0].length === 0) {
        batches[0] = await deezerArtistTop(seed.artistId, 25).catch(() => []);
      }
    }
    pool = dedupe(batches.flat(), new Set([seed.id]));
  } else if (seed.source === "youtube") {
    const words = seed.title.split(/\s+/).filter((w) => w.length > 3).slice(0, 4);
    if (words.length > 0) {
      const found = await searchYoutube(words.join(" "), 30).catch(() => []);
      pool = dedupe(found, new Set([seed.id]));
    }
  } else {
    pool = dedupe(await fetchSimilarCandidates(seed, 40).catch(() => []), new Set([seed.id]));
  }

  // universal name-based fallback — same unified catalog as the artist radio
  if (pool.length === 0 && seed.source !== "radio") {
    pool = await fallbackByName(seed.artist, new Set([seed.id]), seed.source);
  }

  if (pool.length === 0) return false;
  usePlayer.getState().extendQueueAfterCurrent(pool);
  return true;
}
