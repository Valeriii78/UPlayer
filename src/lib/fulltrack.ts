"use client";

import { Track } from "@/lib/types";

/**
 * Client side of the full-track pipeline («Веб» provider from the original).
 * A 30-second preview (Deezer / Apple) or an embed-only track gets a real
 * full-length MP3 rendered server-side by yt-dlp; the client either plays a
 * cached file instantly or keeps the current playback and swaps seamlessly
 * once the render finishes.
 */

export interface PrepareResponse {
  key: string;
  status: "queued" | "running" | "done" | "failed";
  /** real (ffprobed) duration of the rendered file when status === "done" */
  duration?: number;
}

export interface PollOutcome {
  outcome: "done" | "failed" | "timeout";
  /** real duration of the rendered file (seconds), when known */
  duration?: number;
}

export interface FullTrackReady {
  key: string;
  url: string;
}

export function audioUrlOf(key: string): string {
  return `/api/playback/audio?key=${encodeURIComponent(key)}`;
}

export function downloadUrlOf(key: string, name: string): string {
  return `/api/playback/audio?key=${encodeURIComponent(key)}&dl=1&name=${encodeURIComponent(name)}`;
}

/** Tracks that can be rendered server-side from artist+title metadata. */
export function fullTrackEligible(track: Track | null | undefined): boolean {
  return Boolean(
    track &&
      track.artist &&
      track.title &&
      track.artist !== "Неизвестный исполнитель" &&
      track.source !== "radio"
  );
}

/** Kick off (or re-use) a server render. Never throws. */
export async function prepareFullTrack(artist: string, title: string, duration?: number): Promise<PrepareResponse | null> {
  try {
    const r = await fetch("/api/playback/prepare", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ artist, title, duration }),
    });
    if (!r.ok) return null;
    return (await r.json()) as PrepareResponse;
  } catch {
    return null;
  }
}

/** Poll a render job until done/failed/timeout; carries the rendered
 *  file's real duration so the caller can reject a wrong-song render. */
export async function pollFullTrack(
  key: string,
  timeoutMs = 150_000,
  intervalMs = 2_000
): Promise<PollOutcome> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await new Promise((r) => setTimeout(r, intervalMs));
    try {
      const r = await fetch(`/api/playback/status?key=${encodeURIComponent(key)}`, { cache: "no-store" });
      if (!r.ok) continue;
      const j = (await r.json()) as { status?: string; duration?: number | null };
      if (j.status === "done") {
        return {
          outcome: "done",
          duration: typeof j.duration === "number" && j.duration > 0 ? j.duration : undefined,
        };
      }
      if (j.status === "failed" || j.status === "unknown") return { outcome: "failed" };
    } catch {
      // network hiccup — keep polling until the deadline
    }
  }
  return { outcome: "timeout" };
}

/**
 * Fast path used before playback starts: only waits when the file is already
 * cached (instant). Otherwise queues the render and resolves null — the
 * caller plays the preview/embed and swaps later.
 */
export async function getReadyFullUrl(track: Track): Promise<string | null> {
  if (!fullTrackEligible(track)) return null;
  const prep = await prepareFullTrack(track.artist, track.title, track.duration ?? undefined);
  if (!prep) return null;
  if (prep.status === "done") return audioUrlOf(prep.key);
  return null;
}

/**
 * Slow path used by background swap / download: queue the render and wait
 * until it finishes. Resolves null on failure or timeout.
 */
export async function waitForFullUrl(track: Track, timeoutMs = 150_000): Promise<FullTrackReady | null> {
  if (!fullTrackEligible(track)) return null;
  const prep = await prepareFullTrack(track.artist, track.title, track.duration ?? undefined);
  if (!prep) return null;
  if (prep.status === "failed") return null;
  if (prep.status === "done") return { key: prep.key, url: audioUrlOf(prep.key) };
  const poll = await pollFullTrack(prep.key, timeoutMs);
  if (poll.outcome !== "done") return null;
  return { key: prep.key, url: audioUrlOf(prep.key) };
}
