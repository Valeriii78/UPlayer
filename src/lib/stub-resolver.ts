"use client";

import { Track } from "@/lib/types";
import { searchTracks } from "@/lib/audius-client";
import { searchSoundCloud } from "@/lib/soundcloud-client";
import { searchYoutube } from "@/lib/youtube-client";
import { searchDeezer } from "@/lib/deezer-client";

/**
 * Match «Artist — Title» text lines against the connected sources —
 * powers the «Списком» import mode and Yandex Music playlist imports.
 */

function norm(s: string): string {
  return s.toLowerCase().replace(/\s+/g, " ").replace(/[(){}\[\]"'`]/g, "").trim();
}

function score(track: Track, artist: string, title: string): number {
  const t = norm(track.title);
  const a = norm(track.artist);
  const wantT = norm(title);
  const wantA = norm(artist);
  let s = 0;
  if (t.includes(wantT) || wantT.includes(t)) s += 3;
  if (wantT.split(" ").every((w) => t.includes(w))) s += 2;
  if (!wantA || a.includes(wantA) || wantA.includes(a)) s += 2;
  if (track.duration > 60 && track.duration < 900) s += 1;
  return s;
}

const RUNNERS: Array<(q: string, limit: number) => Promise<Track[]>> = [
  (q, n) => searchYoutube(q, n),
  (q, n) => searchSoundCloud(q, n),
  (q, n) => searchTracks(q, n),
  (q, n) => searchDeezer(q, n),
];

export async function resolveStub(artist: string, title: string): Promise<Track | null> {
  const q = `${artist ? artist + " " : ""}${title}`.trim();
  if (!q) return null;

  let best: Track | null = null;
  let bestScore = 0;
  for (const run of RUNNERS) {
    try {
      const res = await run(q, 6);
      for (const tr of res) {
        const s = score(tr, artist, title);
        if (s > bestScore) {
          best = tr;
          bestScore = s;
        }
      }
      if (bestScore >= 5) break; // confident enough, no need to try the next source
    } catch {
      // source down — try the next one
    }
  }
  return bestScore >= 3 ? best : null;
}

/** Parse "Artist — Title" / "Artist - Title" lines (also TSV/CSV rows). */
export function parseTrackLines(text: string): Array<{ artist: string; title: string }> {
  const out: Array<{ artist: string; title: string }> = [];
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim().replace(/^["']|["'],?$/g, "");
    if (!line || /^(artist|исполнитель)\b/i.test(line)) continue;
    const m = line.match(/^(.+?)\s+[-–—]\s+(.+)$/) ?? line.match(/^(.+?)[,;]\s*(.+)$/);
    if (m) out.push({ artist: m[1].trim(), title: m[2].trim() });
    else out.push({ artist: "", title: line });
  }
  return out.filter((x) => x.title.length > 1).slice(0, 100);
}
