import { Track } from "@/lib/types";
import { searchYoutube } from "@/lib/youtube-client";
import { searchTracks } from "@/lib/audius-client";
import { searchSoundCloud } from "@/lib/soundcloud-client";
import { searchJamendo } from "@/lib/jamendo-client";
import { searchArchive } from "@/lib/archive-client";
import { searchDeezer } from "@/lib/deezer-client";

/**
 * Unified artist catalog, shared by BOTH entry points — the artist card
 * («Карточка исполнителя») and the in-player «Автор» / artist-radio button —
 * so they always show the same artist's playlist.
 *
 * Previously each entry point queried its own single source and only fell
 * back when it was completely empty, which produced different (and often
 * empty) lists. Now every call merges ALL live sources (YouTube, Audius,
 * SoundCloud, Jamendo, Archive, Deezer) into one deduplicated catalog.
 */

/** Normalise a name for comparison: lowercase, ё→е, punctuation folded to spaces. */
export function normName(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .trim();
}

/** Normalise a title for cross-source dedupe: strip video/audio suffixes. */
export function normTitle(s: string): string {
  return (s || "")
    .toLowerCase()
    .replace(/ё/g, "е")
    .replace(/[(\[{][^)\]}]*[)\]}]/g, " ") // (Official Video), [HD]…
    .replace(/official (video|audio|music)|lyrics?( video)?|видео|премьера/g, " ")
    .replace(/\.(mp3|mp4|m4a)$/g, "")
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

function trackKey(t: Track): string {
  return `${normName(t.artist)}|${normTitle(t.title)}`;
}

/**
 * Round-robin interleave: take one track from each source in turn, so the
 * top of a merged list is a genuine mix of sources instead of «first source
 * fills the whole limit» (the old batch-by-batch concat let YouTube alone
 * occupy all 40 slots, which looked like «tracks come from one source»).
 */
export function interleaveBatches(batches: Track[][], perTurn = 1): Track[][] {
  const nonEmpty = batches.filter((b) => b.length > 0);
  if (nonEmpty.length <= 1) return nonEmpty;
  const out: Track[][] = [];
  const cursors = nonEmpty.map(() => 0);
  let done = false;
  while (!done) {
    done = true;
    for (let s = 0; s < nonEmpty.length; s += 1) {
      const batch = nonEmpty[s];
      const take = Math.min(perTurn, batch.length - cursors[s]);
      if (take > 0) {
        done = false;
        out.push(batch.slice(cursors[s], cursors[s] + take));
        cursors[s] += take;
      }
    }
  }
  return out;
}

/**
 * Merge batches from different sources into one list: the same song coming
 * from two sources (Deezer + YouTube, …) is kept once — the first batch that
 * has it wins. Batch order therefore = priority order.
 */
export function mergeArtistCatalog(...batches: Track[][]): Track[] {
  const seenIds = new Set<string>();
  const seenKeys = new Set<string>();
  const out: Track[] = [];
  for (const batch of batches) {
    for (const t of batch) {
      if (!t || seenIds.has(t.id)) continue;
      const key = trackKey(t);
      if (key.length > 1 && seenKeys.has(key)) continue;
      seenIds.add(t.id);
      if (key.length > 1) seenKeys.add(key);
      out.push(t);
    }
  }
  return out;
}

const cache = new Map<string, { at: number; tracks: Track[] }>();
const TTL = 10 * 60 * 1000;

interface FindOptions {
  /** max tracks in the result */
  limit?: number;
  /** put this source's matches first (e.g. the seed's own source) */
  preferredSource?: string;
}

/**
 * All tracks of an artist found by name across every live source. Cached 10
 * minutes (keyed by name + preferred source order).
 */
export async function findArtistTracks(name: string, opts: FindOptions = {}): Promise<Track[]> {
  const norm = normName(name);
  if (!norm) return [];
  const limit = opts.limit ?? 40;
  const pref = opts.preferredSource ?? "";
  const key = `${norm}|${pref}|${limit}`;
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL) return hit.tracks;

  const youtube = searchYoutube(name, 40);
  const audius = searchTracks(name, 30);
  const soundcloud = searchSoundCloud(name, 25);
  const jamendo = searchJamendo(name, 20);
  const archive = searchArchive(name, 15);
  const deezer = searchDeezer(name, 40);

  const sourceBatches: Array<{ src: string; run: Promise<Track[]> }> = [
    { src: "youtube", run: youtube },
    { src: "audius", run: audius },
    { src: "soundcloud", run: soundcloud },
    { src: "jamendo", run: jamendo },
    { src: "archive", run: archive },
    { src: "deezer", run: deezer },
  ];
  // the preferred source answers first in the merge order
  sourceBatches.sort((a, b) => (a.src === pref ? -1 : b.src === pref ? 1 : 0));

  const settled = await Promise.allSettled(sourceBatches.map((b) => b.run));
  const batches = settled.map((r, i) => ({
    src: sourceBatches[i].src,
    tracks: r.status === "fulfilled" ? r.value : ([] as Track[]),
  }));

  const exactBatches: Track[][] = [];
  const looseBatches: Track[][] = [];
  for (const b of batches) {
    const exact: Track[] = [];
    const loose: Track[] = [];
    for (const t of b.tracks) {
      if (!t.artist || t.artist === "YouTube" || t.artist === "Неизвестный исполнитель") continue;
      if (!artistMatches(t.artist, name)) continue;
      (normName(t.artist) === normName(name) ? exact : loose).push(t);
    }
    exactBatches.push(exact);
    looseBatches.push(loose);
  }

  // exact-name matches first, then loose ones — but WITHIN each round the
  // sources are interleaved round-robin, so the top of the list is always a
  // genuine mix of every live source (YouTube + Deezer + SoundCloud + …),
  // not one source filling the whole limit.
  const tracks = mergeArtistCatalog(
    ...interleaveBatches(exactBatches),
    ...interleaveBatches(looseBatches)
  ).slice(0, limit);
  cache.set(key, { at: Date.now(), tracks });
  return tracks;
}
