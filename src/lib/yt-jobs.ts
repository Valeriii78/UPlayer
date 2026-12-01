import { spawn, spawnSync } from "child_process";
import { promises as fs } from "fs";
import { createReadStream, existsSync } from "fs";
import { Readable } from "stream";
import path from "path";
import crypto from "crypto";

/**
 * Server-side full-track pipeline («Веб» provider from the original bot).
 * A track that only exists as a 30-second preview (Deezer / Apple charts) or
 * plays through an embed (YouTube) gets a real full-length MP3 here:
 *
 *   yt-dlp → ytsearch1:"artist title" → bestaudio → ffmpeg → 192 kbps MP3
 *
 * Files live in data/audio-cache/{sha1}.mp3 and are served by
 * /api/playback/audio with HTTP Range support (seeking) and an
 * optional ?dl=1 attachment mode (downloading).
 *
 * The manager is a process-wide singleton (survives Next.js HMR), runs at
 * most 2 jobs concurrently and drops everything above the 12-minute limit —
 * the same limits the original applies.
 */

export type FullJobStatus = "queued" | "running" | "done" | "failed";

interface FullJob {
  key: string;
  status: FullJobStatus;
  /** human-readable failure reason (status === "failed") */
  error?: string;
  /** resulting duration in seconds (status === "done") */
  duration?: number;
  createdAt: number;
  /** job payload — the metadata the render is built from */
  artist?: string;
  title?: string;
  /** expected duration in seconds, used to pick the right full version */
  expected?: number;
}

const MAX_RUNNING = 2;
/** the original bot caps prepared tracks at 12 minutes */
const MAX_DURATION_SEC = 12 * 60 + 30; // small grace margin
const MAX_FILESIZE = "80M";
const JOB_TIMEOUT_MS = 180_000;
/** Per-source timeout — one stuck source must not eat the whole budget. */
const SOURCE_TIMEOUT_MS = 90_000;
/** Search sources, in order. scsearch (SoundCloud) downloads fine from
 *  datacenter IPs; ytsearch often needs cookies there, so it is the fallback.
 *  Override with UPLAYER_FULL_SOURCES="yt,sc". */
function sourceOrder(): string[] {
  const raw = (process.env.UPLAYER_FULL_SOURCES || process.env.VOLNA_FULL_SOURCES || "sc,yt").toLowerCase();
  return raw.split(",").map((s) => s.trim()).filter((s) => s === "sc" || s === "yt");
}

function cacheDir(): string {
  return (
    process.env.UPLAYER_AUDIO_DIR ||
    process.env.VOLNA_AUDIO_DIR ||
    // serverless (Vercel): the deploy FS is read-only, only /tmp is writable
    (process.env.VERCEL ? "/tmp/uplayer-audio" : path.join(process.cwd(), "data", "audio-cache"))
  );
}

function ytdlpBin(): string {
  const bin = process.env.UPLAYER_YTDLP ||
    process.env.VOLNA_YTDLP || path.join(process.cwd(), "bin", "yt-dlp");
  try {
    // file tracing may lose the exec bit in serverless bundles
    if (existsSync(bin)) void fs.chmod(bin, 0o755).catch(() => undefined);
  } catch {
    /* absent — spawn will fail and callers degrade gracefully */
  }
  return bin;
}

/** ffmpeg for the mp3 postprocess; null on runtimes without it (Vercel lambda). */
function ffmpegBin(): string | null {
  try {
    const out = spawnSync("which", ["ffmpeg"], { encoding: "utf8" }).stdout?.trim();
    if (out && existsSync(out)) return out;
  } catch {
    /* no ffmpeg */
  }
  return null;
}

/** When ffmpeg is absent yt-dlp saves the raw bestaudio container (m4a/webm).
 *  Rename it to the canonical ${key}.mp3 slot — browsers sniff the real
 *  container, and downstream code (hasCachedFull / audio route) is key.mp3-based. */
async function normalizeToMp3(dir: string, key: string): Promise<void> {
  const mp3 = path.join(dir, `${key}.mp3`);
  try {
    if (await fs.stat(mp3).then(() => true).catch(() => false)) return;
    for (const ext of ["m4a", "webm", "opus", "ogg", "mkv", "wav"]) {
      const p = path.join(dir, `${key}.${ext}`);
      if (await fs.stat(p).then(() => true).catch(() => false)) {
        await fs.rename(p, mp3).catch(() => undefined);
        return;
      }
    }
  } catch {
    /* caller falls back to "download failed" */
  }
}

/** Normalise a title for the search query: strip (Official Video), [HD], feat. tails etc. */
function cleanTitle(title: string): string {
  return title
    .replace(/\((?:official\s+)?(?:music\s+)?video\)/gi, "")
    .replace(/\[(?:official\s+)?(?:music\s+)?video\]/gi, "")
    .replace(/\((?:official\s+)?audio\)/gi, "")
    .replace(/\[4k\]|\[hd\]|\(hd\)|(?:\(|\[)lyrics?(?:\)|\])/gi, "")
    .replace(/\s{2,}/g, " ")
    .trim();
}

/** Word tokens of a title: lowercased, brackets dropped, ≥2 chars. */
const titleWordsFor = (s: string): string[] =>
  s
    .toLowerCase()
    .replace(/\([^)]*\)|\[[^\]]*\]/g, " ")
    .split(/[^a-zа-яё0-9]+/)
    .filter((w) => w.length >= 2);

/** Same, but keeps the bracketed words — where «(cover)»/«(remix)» live. */
const titleWordsRaw = (s: string): string[] =>
  s
    .toLowerCase()
    .split(/[^a-zа-яё0-9]+/)
    .filter((w) => w.length >= 2);

/** The classic «чужая песня» markers in search results (covers, remixes,
 *  sped-up edits, live cuts). Penalized unless the request asked for it. */
const JUNK_MARKERS = new Set([
  "cover",
  "covers",
  "remix",
  "remixes",
  "sped",
  "slowed",
  "reverb",
  "nightcore",
  "karaoke",
  "instrumental",
  "8d",
  "mashup",
  "bootleg",
  "reaction",
  "live",
  "acoustic",
  "extended",
  "loop",
]);

/**
 * Pure candidate scoring (unit-testable): a search result may only win when
 * it is really the requested SONG. Zero title-word overlap = a mix / a
 * different track (+60), partial overlap costs 10/word, cover/remix/sped-up
 * markers cost 40 each, artist name in the title is a small bonus, and the
 * base is closeness to the expected duration.
 */
export function scoreCandidateList(
  listed: Candidate[],
  opts: { exp: number; artist: string; title: string; minDur: number; maxDur: number }
): Candidate[] {
  const reqWords = titleWordsFor(cleanTitle(opts.title));
  const reqRawWords = new Set(titleWordsRaw(`${opts.artist} ${opts.title}`));
  const artistLower = opts.artist.toLowerCase();
  const out: Candidate[] = [];
  for (const c of listed) {
    if (c.duration < opts.minDur || c.duration > opts.maxDur) continue;
    const candWords = titleWordsFor(c.title);
    const candRaw = titleWordsRaw(c.title);
    const overlap = reqWords.filter((w) => candWords.includes(w)).length;
    let score = Math.abs(c.duration - (opts.exp || c.duration));
    if (reqWords.length > 0) score += overlap === 0 ? 60 : (reqWords.length - overlap) * 10;
    for (const w of candRaw) {
      if (JUNK_MARKERS.has(w) && !reqRawWords.has(w)) score += 40;
    }
    if (c.title.toLowerCase().includes(artistLower)) score -= 15;
    out.push({ ...c, score });
  }
  return out;
}

/** Stable cache key for an artist/title pair. */
export function fullKeyOf(artist: string, title: string): string {
  const norm = `${artist.trim().toLowerCase()}|${cleanTitle(title).toLowerCase()}`;
  return crypto.createHash("sha1").update(norm).digest("hex");
}

function mp3Path(key: string): string {
  if (!/^[0-9a-f]{40}$/.test(key)) return "";
  return path.join(cacheDir(), `${key}.mp3`);
}

/** True when a prepared full file for this key is already on disk. */
export async function hasCachedFull(key: string): Promise<boolean> {
  try {
    const p = mp3Path(key);
    if (!p) return false;
    const st = await fs.stat(p);
    return st.isFile() && st.size > 64 * 1024; // 30 s of 192 kbps ≈ 0.7 MB; junk guard
  } catch {
    return false;
  }
}

interface ytDlpJson {
  duration?: number;
  title?: string;
}

interface Candidate {
  url: string;
  duration: number;
  title: string;
  score: number;
}

/** ffprobe the finished file; returns duration in seconds (0 when unknown). */
async function probeDuration(file: string): Promise<number> {
  try {
    const out = await new Promise<string>((resolve, reject) => {
      const p = spawn("ffprobe", ["-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", file]);
      let buf = "";
      p.stdout.on("data", (d) => (buf += String(d)));
      p.on("error", reject);
      p.on("close", (code) => (code === 0 ? resolve(buf.trim()) : reject(new Error(`ffprobe exit ${code}`))));
      setTimeout(() => {
        p.kill("SIGKILL");
        reject(new Error("ffprobe timeout"));
      }, 15_000);
    });
    const n = Number.parseFloat(out.split(/\s+/)[0] ?? "0");
    return Number.isFinite(n) ? n : 0;
  } catch {
    return 0;
  }
}

interface Registry {
  jobs: Map<string, FullJob>;
  queue: string[];
  running: number;
}

// survive Next.js dev-mode HMR; in production standalone there is a single process
const g = globalThis as unknown as { __uplayerFullJobs?: Registry };
const reg: Registry = (g.__uplayerFullJobs ??= { jobs: new Map(), queue: [], running: 0 });

function pump(): void {
  while (reg.running < MAX_RUNNING && reg.queue.length > 0) {
    const key = reg.queue.shift()!;
    const job = reg.jobs.get(key);
    if (!job || job.status !== "queued") continue;
    reg.running += 1;
    job.status = "running";
    void runJob(key)
      .catch(() => undefined)
      .finally(() => {
        reg.running -= 1;
        pump();
      });
  }
}

async function runJob(key: string): Promise<void> {
  const job = reg.jobs.get(key);
  if (!job) return;
  const dir = cacheDir();
  const finalPath = path.join(dir, `${key}.mp3`);

  try {
    await fs.mkdir(dir, { recursive: true });

    const artist = job.artist ?? "";
    const title = job.title ?? "";
    if (!artist || !title) throw new Error("bad job meta");

    const query = `${artist} ${cleanTitle(title)}`;
    const exp = job.expected && job.expected > 0 ? job.expected : 0;
    // duration window: expected metadata is trustworthy; without it just
    // avoid 30-second snippets
    const minDur = exp > 0 ? Math.max(30, Math.floor(exp * 0.75)) : 60;
    const maxDur = Math.min(MAX_DURATION_SEC - 5, exp > 0 ? Math.ceil(exp * 1.4) : MAX_DURATION_SEC - 5);

    /** Phase A: list search results with durations (no downloads). */
    const listCandidates = (src: string): Promise<Candidate[]> => {
      const searchUrl = `${src === "sc" ? "scsearch8" : "ytsearch5"}:${query}${src === "sc" ? "" : " audio"}`;
      const args = [
        "--no-warnings",
        "--no-progress",
        "--socket-timeout",
        "20",
        "--flat-playlist",
        "--print",
        "%(url)s\t%(duration)s\t%(title)s",
        searchUrl,
      ];
      return new Promise<Candidate[]>((resolve) => {
        const child = spawn(ytdlpBin(), args, { stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        const timer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            /* gone */
          }
          resolve([]);
        }, 25_000);
        child.stdout.on("data", (d) => (stdout += String(d)));
        child.on("error", () => {
          clearTimeout(timer);
          resolve([]);
        });
        child.on("close", () => {
          clearTimeout(timer);
          const out: Candidate[] = [];
          for (const line of stdout.split("\n")) {
            const [url, durRaw, titleRaw] = line.split("\t");
            const dur = Number.parseFloat(durRaw ?? "");
            if (!url || !Number.isFinite(dur) || dur <= 0) continue;
            out.push({ url: url.trim(), duration: dur, title: (titleRaw ?? "").trim(), score: 0 });
          }
          resolve(out);
        });
      });
    };

    /** Phase B: download one exact URL into the cache slot. */
    const downloadUrl = (url: string): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        const ffmpeg = ffmpegBin();
        const args = [
          "--no-playlist",
          "--no-warnings",
          "--no-progress",
          "--socket-timeout",
          "20",
          "--retries",
          "2",
          "-f",
          "bestaudio/best",
          ...(ffmpeg
            ? ["-x", "--audio-format", "mp3", "--audio-quality", "192K", "--ffmpeg-location", ffmpeg]
            : /* no ffmpeg (Vercel) — keep the raw bestaudio container; browsers play m4a/webm fine */
              []),
          "--max-filesize",
          MAX_FILESIZE,
          "-o",
          path.join(dir, `${key}.%(ext)s`),
          "--print-json",
          url,
        ];
        const child = spawn(ytdlpBin(), args, { stdio: ["ignore", "pipe", "pipe"] });
        let stdout = "";
        const timer = setTimeout(() => {
          try {
            child.kill("SIGKILL");
          } catch {
            /* gone */
          }
          resolve(false);
        }, SOURCE_TIMEOUT_MS);
        child.stdout.on("data", (d) => (stdout += String(d)));
        child.on("error", () => {
          clearTimeout(timer);
          resolve(false);
        });
        child.on("close", () => {
          clearTimeout(timer);
          for (const line of stdout.split("\n")) {
            try {
              const j = JSON.parse(line) as ytDlpJson;
              if (typeof j.duration === "number" && j.duration > 0) {
                job.duration = Math.round(j.duration);
                break;
              }
            } catch {
              /* non-JSON line */
            }
          }
          resolve(true);
        });
      });

    const cleanup = async () => {
      for (const ext of ["mp3", "part", "webm", "m4a", "opus", "ogg", "wav", "mkv"]) {
        await fs.rm(path.join(dir, `${key}.${ext}`), { force: true }).catch(() => undefined);
      }
    };

    // collect candidates from every source in order — only results that
    // really look like the requested song (title overlap, no junk markers,
    // duration inside the window) may win the download
    const candidates: Candidate[] = [];
    for (const src of sourceOrder()) {
      const listed = await listCandidates(src);
      candidates.push(
        ...scoreCandidateList(listed, { exp, artist, title, minDur, maxDur })
      );
      if (candidates.length > 0) break; // first working source is enough
    }

    candidates.sort((a, b) => a.score - b.score);
    if (candidates.length === 0) throw new Error("no matching full version found");

    // try the best candidates; verify the real duration of each result
    let ok = false;
    let lastError = "download failed";
    for (const c of candidates.slice(0, 3)) {
      await cleanup();
      await downloadUrl(c.url);
      await normalizeToMp3(dir, key);
      if (!(await hasCachedFull(key))) {
        lastError = "download failed";
        continue;
      }
      const real = await probeDuration(finalPath);
      if (real > 0 && (real < minDur || real > maxDur)) {
        await cleanup();
        lastError = `wrong duration ${Math.round(real)}s`;
        continue;
      }
      if (real > MAX_DURATION_SEC) {
        await cleanup();
        lastError = "too long";
        continue;
      }
      job.duration = real > 0 ? Math.round(real) : job.duration;
      ok = true;
      break;
    }

    if (!ok) throw new Error(lastError);

    job.status = "done";
    job.error = undefined;
  } catch (e) {
    // clean partial output so a retry starts fresh
    for (const ext of ["mp3", "part", "webm", "m4a", "opus", "ogg", "wav", "mkv"]) {
      await fs.rm(path.join(dir, `${key}.${ext}`), { force: true }).catch(() => undefined);
    }
    job.status = "failed";
    job.error = e instanceof Error ? e.message : "unknown";
  }
}

export interface PrepareResult {
  key: string;
  status: FullJobStatus;
  duration?: number;
}

/** Enqueue a full-track preparation (deduplicated). Instant "done" on cache hit. */
export async function prepareFull(artist: string, title: string, duration?: number): Promise<PrepareResult> {
  const key = fullKeyOf(artist, title);
  if (await hasCachedFull(key)) {
    return { key, status: "done" };
  }
  const existing = reg.jobs.get(key);
  if (existing && (existing.status === "queued" || existing.status === "running")) {
    return { key, status: existing.status };
  }
  // a previous failed attempt can be retried
  const job: FullJob = {
    key,
    status: "queued",
    createdAt: Date.now(),
    artist,
    title,
    expected: duration && duration > 0 ? Math.round(duration) : undefined,
  };
  reg.jobs.set(key, job);
  reg.queue.push(key);
  pump();
  return { key, status: job.status };
}

export function getJob(key: string): FullJob | null {
  if (!/^[0-9a-f]{40}$/.test(key)) return null;
  const j = reg.jobs.get(key);
  return j ? { ...j } : null;
}

/** Absolute path of a finished file ("" when absent). */
export async function finishedFile(key: string): Promise<string> {
  const p = mp3Path(key);
  if (!p) return "";
  try {
    await fs.access(p);
    return p;
  } catch {
    return "";
  }
}

/** Open a byte range of the finished MP3 for streaming (web ReadableStream). */
export async function openRange(
  key: string,
  start: number,
  end: number
): Promise<{ stream: ReadableStream<Uint8Array> } | null> {
  const p = mp3Path(key);
  if (!p) return null;
  try {
    await fs.access(p);
    const node = createReadStream(p, { start, end });
    return { stream: Readable.toWeb(node) as ReadableStream<Uint8Array> };
  } catch {
    return null;
  }
}

export async function fileSize(key: string): Promise<number> {
  const p = mp3Path(key);
  if (!p) return 0;
  try {
    return (await fs.stat(p)).size;
  } catch {
    return 0;
  }
}
