/**
 * Server-side YouTube Music helper (seventh source, env-gated).
 *
 * YouTube has no legal open API for playback, and the extraction the original
 * bot relies on lives on servers that break every few weeks. Instead of
 * hard-coding a fragile public mirror, this adapter speaks the Piped API
 * (any Piped-compatible instance works) and stays dormant until an instance
 * is configured:
 *
 *   YTM_API_BASE=https://pipedapi.example.org   (enable the source)
 *
 * Audio is byte-proxied through /api/youtube/stream/{videoId} because
 * googlevideo URLs are issued for the requesting server's IP and often
 * reject the browser directly.
 */

import https from "node:https";

export function youtubeBase(): string {
  return (process.env.YTM_API_BASE ?? "").trim().replace(/\/+$/, "");
}

export function youtubeEnabled(): boolean {
  return youtubeBase().length > 0;
}

interface PipedItem {
  url?: string;
  title?: string;
  thumbnail?: string;
  uploaderName?: string;
  uploaderUrl?: string;
  duration?: number;
}

interface PipedStream {
  url?: string;
  mimeType?: string;
  bitrate?: number;
  cropped?: boolean;
}

interface PipedStreams {
  title?: string;
  duration?: number;
  uploader?: string;
  audioStreams?: PipedStream[];
}

/** fetch() first; on connection errors retry via node:https pinned to IPv4. */
async function httpsJson<T>(url: string, timeoutMs = 15000): Promise<T> {
  try {
    const res = await fetch(url, {
      signal: AbortSignal.timeout(timeoutMs),
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(`YouTube API failed: ${res.status}`);
    return (await res.json()) as T;
  } catch (err) {
    const msg = String((err as { cause?: unknown })?.cause ?? err);
    const connectionLevel = msg.includes("fetch failed") || msg.includes("AggregateError");
    if (!connectionLevel) throw err;

    // some hosts resolve to an unreachable IPv6 first — pin the family
    return await new Promise<T>((resolve, reject) => {
      const req = https.get(
        url,
        { family: 4, timeout: timeoutMs, headers: { Accept: "application/json" } },
        (res) => {
          if (res.statusCode !== 200) {
            res.resume();
            reject(new Error(`YouTube API failed: ${res.statusCode}`));
            return;
          }
          let body = "";
          res.setEncoding("utf8");
          res.on("data", (c) => (body += c));
          res.on("end", () => {
            try {
              resolve(JSON.parse(body) as T);
            } catch (e) {
              reject(e);
            }
          });
        }
      );
      req.on("error", reject);
      req.on("timeout", () => req.destroy(new Error("YouTube API timeout")));
    });
  }
}

export interface YoutubeSong {
  videoId: string;
  title: string;
  uploader: string;
  uploaderUrl: string;
  duration: number;
  thumbnail: string;
}

function upscaleThumb(thumb: string | undefined): string {
  if (!thumb) return "";
  return thumb.replace(/=w\d+-h\d+/, "=w544-h544");
}

export async function ytSearch(q: string, limit = 30): Promise<YoutubeSong[]> {
  const base = youtubeBase();
  if (!base) throw new Error("YouTube source is not configured");

  const data = await httpsJson<{ items?: PipedItem[] }>(
    `${base}/search?q=${encodeURIComponent(q.slice(0, 100))}&filter=music_songs`
  );

  const seen = new Set<string>();
  const out: YoutubeSong[] = [];
  for (const item of data.items ?? []) {
    const m = (item.url ?? "").match(/[?&]v=([A-Za-z0-9_-]{6,})/);
    if (!m || !item.title || seen.has(m[1])) continue;
    if (typeof item.duration !== "number" || item.duration <= 0 || item.duration > 1200) continue;
    seen.add(m[1]);
    out.push({
      videoId: m[1],
      title: item.title,
      uploader: item.uploaderName ?? "YouTube",
      uploaderUrl: item.uploaderUrl ?? "",
      duration: item.duration,
      thumbnail: upscaleThumb(item.thumbnail),
    });
    if (out.length >= limit) break;
  }
  return out;
}

export async function ytReachable(): Promise<boolean> {
  if (!youtubeEnabled()) return false;
  try {
    await ytSearch("lofi", 1);
    return true;
  } catch {
    return false;
  }
}

/** Best audio stream URL for a video (highest bitrate non-cropped). */
export async function ytResolveAudio(videoId: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{6,}$/.test(videoId)) return null;
  const base = youtubeBase();
  if (!base) return null;

  const data = await httpsJson<PipedStreams>(`${base}/streams/${videoId}`);
  const candidates = (data.audioStreams ?? [])
    .filter((s) => s.url && !s.cropped)
    .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));

  const preferM4a = candidates.find((s) => (s.mimeType ?? "").includes("mp4"));
  const chosen = preferM4a ?? candidates[0];
  return chosen?.url ?? null;
}
