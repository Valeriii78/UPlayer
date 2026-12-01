/**
 * Server-side YouTube source.
 *
 * Search: Piped mirrors (music_songs filter) with fail-over; the healthy
 * instance is cached. Public mirrors lost the ability to list audio streams
 * (audioStreams: 0 since 2025), so extraction is done locally with yt-dlp —
 * exactly what the original bot does with its "Веб"/yt-dlp backend workers.
 *
 *   YTM_API_BASE  optional Piped override (tried first)
 *   YTDLP_PATH    optional path to the yt-dlp binary (default: yt-dlp in PATH)
 *
 * Audio URLs from googlevideo are bound to the requesting server IP and live
 * ~6 hours, so resolved URLs are cached for 4 hours and byte-proxied through
 * /api/youtube/stream/{videoId}.
 */

import { execFile } from "node:child_process";
import https from "node:https";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

export function youtubeBase(): string {
  return (process.env.YTM_API_BASE ?? "").trim().replace(/\/+$/, "");
}

const DEFAULT_INSTANCES = [
  "https://api.piped.private.coffee",
  "https://pipedapi.ducks.party",
  "https://pipedapi.kavin.rocks",
  "https://pipedapi.adminforge.de",
  "https://pipedapi.reallyaweso.me",
];

function instances(): string[] {
  const base = youtubeBase();
  const list = base ? [base, ...DEFAULT_INSTANCES] : DEFAULT_INSTANCES;
  // the instance that answered last goes first — it saved us a round trip
  if (cachedInstance && Date.now() - cachedInstance.at < INSTANCE_TTL) {
    return [cachedInstance.url, ...list.filter((u) => u !== cachedInstance!.url)];
  }
  return [...new Set(list)];
}

/** fetch() first; on connection errors retry via node:https pinned to IPv4. */
async function httpsJson<T>(url: string, timeoutMs = 12000): Promise<T> {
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

interface PipedItem {
  url?: string;
  title?: string;
  uploaderName?: string;
  uploaderUrl?: string;
  duration?: number;
  thumbnail?: string;
}

interface PipedStreams {
  audioStreams?: Array<{ url?: string; bitrate?: number; mimeType?: string; cropped?: boolean }>;
}

const INSTANCE_TTL = 10 * 60 * 1000;
let cachedInstance: { url: string; at: number } | null = null;
let probeCache: { at: number; ok: boolean } | null = null;
const PROBE_TTL = 10 * 60 * 1000;

function upscaleThumb(thumb: string | undefined): string {
  if (!thumb) return "";
  return thumb.replace(/=w\d+-h\d+/, "=w544-h544");
}

export async function ytSearch(q: string, limit = 30): Promise<YoutubeSong[]> {
  const query = `${encodeURIComponent(q.slice(0, 100))}&filter=music_songs`;
  let lastError: unknown = null;

  for (const base of instances()) {
    try {
      const data = await httpsJson<{ items?: PipedItem[] }>(`${base}/search?q=${query}`, 9000);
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
      if (out.length > 0 || (data.items ?? []).length === 0) {
        cachedInstance = { url: base, at: Date.now() };
        return out;
      }
      lastError = new Error("empty search result");
    } catch (err) {
      lastError = err;
    }
  }
  throw lastError ?? new Error("no Piped instance available");
}

/** Cheap availability probe used by /api/youtube/status (cached 10 min). */
export async function ytReachable(): Promise<boolean> {
  if (probeCache && Date.now() - probeCache.at < PROBE_TTL) return probeCache.ok;
  let ok = false;
  try {
    await ytSearch("lofi", 1);
    ok = true;
  } catch {
    ok = false;
  }
  probeCache = { at: Date.now(), ok };
  return ok;
}

/* --------------------------- chart → full track --------------------------- */

/**
 * Find the best full-track YouTube video for a catalog entry (Apple chart
 * rows ship only 30-second previews). Scores Piped results by uploader /
 * title similarity and duration distance; junk (covers, live, sped-up,
 * karaoke, hour mixes) is filtered out. Returns null when nothing matches —
 * the player then falls back to the preview instead of playing garbage.
 */
const MATCH_TTL = 24 * 60 * 60 * 1000;
const matchCache = new Map<string, { videoId: string | null; dur: number | null; at: number }>();

const JUNK = /(live|cover|karaoke|remix|slowed|sped[\s-]?up|nightcore|reverb|instrumental|8d|1\s*hour|mix|loop|reaction|lesson|tutorial)/i;

function norm(s: string): string {
  return s
    .toLowerCase()
    .replace(/[(\[].*?[)\]]/g, " ")
    .replace(/[^\p{L}\p{N}\s]+/gu, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function words(s: string): string[] {
  return norm(s).split(" ").filter((w) => w.length > 2 && !["the", "and", "feat", "official", "video", "audio", "music"].includes(w));
}

export async function ytMatchTrack(
  artist: string,
  title: string,
  targetDuration?: number
): Promise<{ videoId: string | null; duration: number | null }> {
  const key = `${artist}|${title}`.toLowerCase();
  const hit = matchCache.get(key);
  if (hit && Date.now() - hit.at < MATCH_TTL) {
    return { videoId: hit.videoId, duration: hit.dur };
  }

  let best: { song: YoutubeSong; score: number } | null = null;
  try {
    const results = await ytSearch(`${artist} ${title}`, 10);
    const artistWords = words(artist);
    const titleWords = words(title);

    for (const r of results) {
      if (r.duration < 45 || r.duration > 900) continue;
      if (targetDuration && targetDuration > 45) {
        const ratio = r.duration / targetDuration;
        if (ratio < 0.5 || ratio > 2) continue;
      }
      if (JUNK.test(r.title) && !JUNK.test(`${artist} ${title}`)) continue;

      let score = 0;
      const up = norm(r.uploader);
      const tt = norm(r.title);
      const artistHit = artistWords.filter((w) => up.includes(w) || tt.includes(w)).length;
      if (artistWords.length > 0 && artistHit === artistWords.length) score += 40;
      else score += 12 * artistHit;
      const titleHit = titleWords.filter((w) => tt.includes(w)).length;
      score += 14 * titleHit;
      if (titleWords.length > 0 && titleHit === titleWords.length) score += 20;
      if (targetDuration && targetDuration > 45) {
        const drift = Math.abs(r.duration - targetDuration) / targetDuration;
        if (drift < 0.02) score += 45;
        else if (drift < 0.08) score += 30;
        else if (drift < 0.18) score += 12;
      }
      if (/topic/i.test(r.uploader)) score += 10; // auto-generated artist channel
      if (/official/i.test(r.title)) score += 4;

      if (!best || score > best.score) best = { song: r, score };
    }
    // require a confident match: artist present AND title present AND — when
    // the catalog row has a duration — the video must not deviate from it
    // (a «sped up» remix or a 2× longer live cut once passed the word check)
    if (best) {
      const tt = norm(best.song.title);
      const up = norm(best.song.uploader);
      const artistOk = artistWords.some((w) => up.includes(w) || tt.includes(w));
      const titleOk = titleWords.some((w) => tt.includes(w));
      const durOk =
        !targetDuration ||
        targetDuration <= 45 ||
        !best.song.duration ||
        Math.abs(best.song.duration - targetDuration) / targetDuration <= 0.08;
      if (!artistOk || !titleOk || !durOk) best = null;
    }
  } catch {
    best = null;
  }

  const entry = {
    videoId: best?.song.videoId ?? null,
    dur: best?.song.duration ?? null,
    at: Date.now(),
  };
  if (matchCache.size > 500) matchCache.clear();
  matchCache.set(key, entry);
  return { videoId: entry.videoId, duration: entry.dur };
}

/* ------------------------------ yt-dlp audio ------------------------------ */

const AUDIO_TTL = 4 * 60 * 60 * 1000;
const audioCache = new Map<string, { url: string; at: number }>();
let ytdlpPath: string | null | undefined; // undefined = unknown, null = missing

async function resolveYtDlp(): Promise<string | null> {
  if (ytdlpPath !== undefined) return ytdlpPath;
  const candidates = [
    (process.env.YTDLP_PATH ?? "").trim(),
    `${process.cwd()}/bin/yt-dlp`,
    "yt-dlp",
    "/usr/local/bin/yt-dlp",
    "/usr/bin/yt-dlp",
    `${process.env.HOME ?? "/root"}/.local/bin/yt-dlp`,
  ].filter(Boolean);
  for (const bin of candidates) {
    try {
      await execFileAsync(bin, ["--version"], { timeout: 8000 });
      ytdlpPath = bin;
      return bin;
    } catch {
      // try the next candidate
    }
  }
  ytdlpPath = null;
  return null;
}

/** Best audio URL via yt-dlp; falls back to Piped streams (rarely populated). */
export async function ytResolveAudio(videoId: string): Promise<string | null> {
  if (!/^[A-Za-z0-9_-]{6,}$/.test(videoId)) return null;

  const hit = audioCache.get(videoId);
  if (hit && Date.now() - hit.at < AUDIO_TTL) return hit.url;

  // 1) yt-dlp — the reliable path (public mirrors return audioStreams: 0)
  const bin = await resolveYtDlp();
  if (bin) {
    try {
      const { stdout } = await execFileAsync(
        bin,
        [
          "-f",
          "bestaudio[ext=m4a]/bestaudio",
          "--no-warnings",
          "--no-playlist",
          "--socket-timeout",
          "15",
          "-O",
          "%(url)s",
          `https://www.youtube.com/watch?v=${videoId}`,
        ],
        { timeout: 30000, maxBuffer: 1024 * 1024 }
      );
      const url = stdout.trim().split("\n").filter(Boolean).pop();
      if (url && url.startsWith("http")) {
        audioCache.set(videoId, { url, at: Date.now() });
        if (audioCache.size > 200) {
          const oldest = [...audioCache.entries()].sort((a, b) => a[1].at - b[1].at)[0];
          if (oldest) audioCache.delete(oldest[0]);
        }
        return url;
      }
    } catch {
      // fall through to Piped
    }
  }

  // 2) Piped streams — works on a minority of mirrors, still worth a try
  for (const base of instances().slice(0, 3)) {
    try {
      const data = await httpsJson<PipedStreams>(`${base}/streams/${videoId}`, 10000);
      const candidates = (data.audioStreams ?? [])
        .filter((s) => s.url && !s.cropped)
        .sort((a, b) => (b.bitrate ?? 0) - (a.bitrate ?? 0));
      const preferM4a = candidates.find((s) => (s.mimeType ?? "").includes("mp4"));
      const chosen = preferM4a ?? candidates[0];
      if (chosen?.url) {
        audioCache.set(videoId, { url: chosen.url, at: Date.now() });
        return chosen.url;
      }
    } catch {
      // next mirror
    }
  }
  return null;
}
