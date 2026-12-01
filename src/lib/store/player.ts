"use client";

import { create } from "zustand";
import { Track } from "@/lib/types";
import { fetchTrending, searchTracks } from "@/lib/audius-client";
import { searchSoundCloud } from "@/lib/soundcloud-client";
import { resolveArchivePlayback } from "@/lib/archive-client";
import { YtController, getYtController } from "@/lib/yt-embed";
import { useLibrary } from "@/lib/store/library";
import { useSettings } from "@/lib/store/settings";
import { RoomAction } from "@/lib/room-protocol";
import { haptic } from "@/lib/telegram";
import {
  audioUrlOf,
  fullTrackEligible,
  pollFullTrack,
  prepareFullTrack,
  type PrepareResponse,
} from "@/lib/fulltrack";

/**
 * Global audio player built on two interchangeable backends:
 *  - a single HTMLAudioElement singleton (direct URLs, HLS via hls.js);
 *  - the official YouTube IFrame player (hidden) for source: "youtube" —
 *    the same approach the original app uses («встроенный плеер»), it works
 *    in any browser/webview without server-side audio extraction.
 * Handles queue, repeat, shuffle, seeking and error recovery.
 * Archive tracks resolve their direct MP3 URL lazily right before playback.
 */
interface PlayerState {
  current: Track | null;
  queue: Track[];
  index: number;
  isPlaying: boolean;
  progress: number;
  duration: number;
  volume: number;
  repeat: boolean;
  shuffle: boolean;
  expanded: boolean;
  error: string | null;
  /** server-side full-track render (yt-dlp) is being prepared for the current track */
  fullPreparing: boolean;
  /** the server-side full file is cached — playback already uses it / download can */
  fullReady: boolean;

  // listen-together room mode: controls are routed to the room instead of the local queue
  roomCode: string | null;
  roomOpen: boolean;
  roomSend: ((action: RoomAction) => void) | null;
  // sleep timer (stop playback) / delayed start (begin playback)
  sleepStopAt: number | null;
  sleepStartAt: number | null;

  playTrack: (track: Track, queue?: Track[]) => void;
  playQueueAt: (queue: Track[], index: number) => void;
  /** room snapshot arrived: play the authoritative track at the given position */
  playRoomTrack: (track: Track, position: number, queue: Track[], index: number) => void;
  /** replace everything after the current track with a new mix (current keeps playing) */
  extendQueueAfterCurrent: (pool: Track[]) => void;
  /** drag-and-drop reorder by track ids; current track keeps playing */
  reorderQueue: (ids: string[]) => void;
  /** drop one track from the queue (the playing track is protected) */
  removeFromQueue: (id: string) => void;
  toggle: () => void;
  next: (auto?: boolean) => void;
  prev: () => void;
  seek: (seconds: number) => void;
  setVolume: (v: number) => void;
  toggleRepeat: () => void;
  toggleShuffle: () => void;
  setExpanded: (open: boolean) => void;
  setProgress: (seconds: number) => void;
  setDuration: (seconds: number) => void;
  setPlaying: (playing: boolean) => void;
  setError: (message: string | null) => void;
  setRoomControl: (code: string | null, send: ((action: RoomAction) => void) | null) => void;
  setRoomOpen: (open: boolean) => void;
  setSleepStop: (minutes: number | null) => void;
  setSleepStart: (minutes: number | null) => void;
  /** delayed start at an exact wall-clock moment (alarm HH:MM) */
  setSleepStartAt: (ts: number | null) => void;
  /** stop playback at an exact wall-clock moment (HH:MM) */
  setSleepStopAt: (ts: number | null) => void;
  /** sleep timer: pause BOTH backends (YouTube iframe + HTML audio) */
  pauseForTimer: () => void;
  /** alarm/delayed start: resume current, restart the queue, or boot a fallback mix */
  startForTimer: () => void;
}

// ---------------------------------------------------------------------------
// Audio engine singleton (client only)
// ---------------------------------------------------------------------------
type Listener = () => void;

let audio: HTMLAudioElement | null = null;
let engineBound = false;
const pending: Array<(a: HTMLAudioElement) => void> = [];
const notify: Listener[] = [];

// --- HLS (SoundCloud) ------------------------------------------------------
interface HlsLike {
  destroy: () => void;
}
let hlsInstance: HlsLike | null = null;

function destroyHls(): void {
  if (hlsInstance) {
    try {
      hlsInstance.destroy();
    } catch {
      // already destroyed
    }
    hlsInstance = null;
  }
}

/**
 * Load a track URL into the audio element.
 * Regular sources get a plain `src`; SoundCloud playlists are fed through
 * hls.js (lazy chunk import, only downloaded on the first SC track).
 */
/** Significant words of a title, normalized — used to verify that a full-track
 *  search hit is really the requested song, not just a look-alike. */
function titleWords(s: string): string[] {
  return s
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, " ")
    .split(" ")
    .filter((w) => w.length >= 2);
}

/** A catalog (preview-only) row may only be replaced by a full-track hit that
 *  is REALLY the same song: duration must match the chart metadata (±5 s) and
 *  the hit's own title must mention the requested title. A blind «first search
 *  result» once started a completely different song — never again. */
function strictHit(found: Track[], want: number, title: string): Track | undefined {
  if (!(want > 0) || !title) return undefined; // nothing to verify against — refuse to guess
  const words = titleWords(title);
  if (!words.length) return undefined;
  return found.find((f) => {
    if (!f.streamUrl || f.live) return false;
    const d = f.duration ?? 0;
    if (!d || Math.abs(d - want) > 5) return false;
    const hw = titleWords(f.title ?? "");
    return words.some((w) => hw.includes(w));
  });
}

/** A finished server render may only replace the track when the REAL length
 *  of the file corresponds to the song metadata (±8% like the YouTube gate,
 *  ≥6 s slack). A cover / remix / «best hits mix» that slipped through the
 *  search would otherwise start right after «полная версия готовится…». */
function renderDurationOk(want: number | undefined, got: number | undefined): boolean {
  if (!want || want <= 0 || !got || got <= 0) return true; // nothing to compare — don't guess
  return Math.abs(got - want) <= Math.max(6, want * 0.08);
}

async function loadIntoAudio(a: HTMLAudioElement, track: Track, url: string): Promise<void> {
  destroyHls();

  const needsHls = track.source === "soundcloud";
  if (!needsHls) {
    a.src = url;
    return;
  }

  // Safari / iOS play m3u8 natively
  if (a.canPlayType("application/vnd.apple.mpegurl")) {
    a.src = url;
    return;
  }

  // detach any plain source before MSE takes over
  a.removeAttribute("src");
  a.load();

  const mod = await import("hls.js");
  const Hls = mod.default;
  if (!Hls.isSupported()) {
    // last-ditch: let the browser try whatever it can
    a.src = url;
    return;
  }

  const inst = new Hls({ enableWorker: true, maxBufferLength: 30 });
  hlsInstance = inst;
  inst.attachMedia(a);
  inst.loadSource(url);

  await new Promise<void>((resolve) => {
    let settled = false;
    const finish = () => {
      if (!settled) {
        settled = true;
        resolve();
      }
    };
    inst.on(Hls.Events.MANIFEST_PARSED, finish);
    inst.on(Hls.Events.ERROR, (_evt, data) => {
      if (data.fatal) {
        destroyHls();
        // route through the existing error handler (auto-skip)
        a.dispatchEvent(new Event("error"));
        finish();
      }
    });
    // never hang the queue on a stalled manifest
    setTimeout(finish, 12000);
  });
}

function getAudio(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
    // NOTE: no crossOrigin — the stream redirects to a CDN that does not send
    // CORS headers, and we do not analyse samples via Web Audio API.
    (window as unknown as { __uplayerAudio?: HTMLAudioElement }).__uplayerAudio = audio;
    // resolve any queued consumers (store bound before hydration)
    while (pending.length) pending.shift()?.(audio);
  }
  return audio;
}

/** Subscribe so the store can bind engine listeners exactly once. */
export function onAudioReady(cb: (a: HTMLAudioElement) => void): void {
  const a = getAudio();
  if (a) cb(a);
  else pending.push(cb);
}

// --- Media Session (lock screen / notification controls) --------------------

function setMediaMetadata(track: Track | null): void {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  try {
    if (!track || typeof MediaMetadata === "undefined") {
      navigator.mediaSession.metadata = null;
      return;
    }
    const art = track.artworkLarge || track.artworkSmall || undefined;
    navigator.mediaSession.metadata = new MediaMetadata({
      title: track.title || "UPlayer",
      artist: track.artist || "",
      album: track.album || "UPlayer",
      artwork: art ? [{ src: art, sizes: "512x512", type: "image/jpeg" }] : [],
    });
  } catch {
    /* non-fatal */
  }
}

function setMediaPlaybackState(state: "playing" | "paused"): void {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  try {
    navigator.mediaSession.playbackState = state;
  } catch {
    /* non-fatal */
  }
}

function resumeActiveBackend(): void {
  const s = usePlayer.getState();
  if (s.current?.source === "youtube") {
    try {
      ytOf()?.play();
    } catch {
      /* not created yet */
    }
  } else {
    void getAudio()?.play().catch(() => undefined);
  }
}

/** Lock-screen buttons (bluetooth headsets, Telegram player surface). */
function bindMediaSessionHandlers(): void {
  if (typeof navigator === "undefined" || !("mediaSession" in navigator)) return;
  const guard = (fn: () => void) => () => {
    try {
      fn();
    } catch {
      /* non-fatal */
    }
  };
  try {
    navigator.mediaSession.setActionHandler(
      "play",
      guard(() => resumeActiveBackend())
    );
    navigator.mediaSession.setActionHandler(
      "pause",
      guard(() => {
        const s = usePlayer.getState();
        if (s.current?.source === "youtube") ytOf()?.pause();
        else getAudio()?.pause();
      })
    );
    navigator.mediaSession.setActionHandler(
      "previoustrack",
      guard(() => usePlayer.getState().prev())
    );
    navigator.mediaSession.setActionHandler(
      "nexttrack",
      guard(() => usePlayer.getState().next(true))
    );
    navigator.mediaSession.setActionHandler(
      "seekto",
      guard(() => {
        /* fine seeking stays in-app; lock screen keeps play/pause/skip */
      })
    );
  } catch {
    /* unsupported action — fine */
  }
}

/** Telegram (esp. iOS) freezes the webview on minimize and media stops.
 *  Remember that we WERE playing and resume the active backend the moment
 *  the app becomes visible again — the user never asked to pause. */
function bindVisibilityResume(): void {
  if (typeof document === "undefined") return;
  let resumeOnVisible = false;
  document.addEventListener("visibilitychange", () => {
    const s = usePlayer.getState();
    if (document.visibilityState === "hidden") {
      resumeOnVisible = s.isPlaying;
      return;
    }
    if (resumeOnVisible && !s.isPlaying && s.current && !s.sleepStopAt) {
      resumeOnVisible = false;
      resumeActiveBackend();
    } else {
      resumeOnVisible = false;
    }
  });
}

// --- YouTube IFrame backend (lazy: never touched during SSR) ---------------
let ytCtl: YtController | null = null;

function ytOf(): YtController | null {
  if (typeof window === "undefined") return null;
  if (!ytCtl) {
    try {
      ytCtl = getYtController();
    } catch {
      return null;
    }
  }
  return ytCtl;
}

function bindEngine(
  get: () => PlayerState,
  set: (partial: Partial<PlayerState>) => void
): void {
  if (engineBound) return;
  engineBound = true;
  let lastListenFlush = Date.now();

  onAudioReady((a) => {
    a.addEventListener("timeupdate", () => {
      set({ progress: a.currentTime });
      // gamification: accumulate real listening time, flush every 5 seconds
      const now = Date.now();
      if (now - lastListenFlush >= 5000) {
        const delta = Math.min(10, (now - lastListenFlush) / 1000);
        lastListenFlush = now;
        if (delta > 0 && !a.paused) useLibrary.getState().registerListen(delta);
      }
    });
    a.addEventListener("durationchange", () => {
      if (Number.isFinite(a.duration)) set({ duration: a.duration });
    });
    a.addEventListener("play", () => {
      set({ isPlaying: true, error: null });
      setMediaPlaybackState("playing");
    });
    a.addEventListener("pause", () => {
      set({ isPlaying: false });
      setMediaPlaybackState("paused");
    });
    a.addEventListener("error", () => {
      set({ isPlaying: false, error: "Не удалось загрузить трек" });
      // auto-advance after a beat so the wave never stalls
      setTimeout(() => {
        const s = get();
        if (s.error && s.current) s.next(true);
      }, 2500);
    });
    a.addEventListener("ended", () => {
      const s = get();
      if (s.repeat && s.current) {
        a.currentTime = 0;
        void a.play();
      } else {
        s.next(true);
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Store
// ---------------------------------------------------------------------------
export const usePlayer = create<PlayerState>()((set, get) => {
  bindEngine(get, (p) => set(p));

  // YouTube IFrame backend: mirror the audio element events (client only)
  const yt = ytOf();
  if (yt) {
    let ytListenAt = 0;
    yt.onState = (st) => {
      if (st === "playing") {
        const now = Date.now();
        if (ytListenAt > 0) {
          const delta = Math.min(10, (now - ytListenAt) / 1000);
          if (delta > 0) useLibrary.getState().registerListen(delta);
        }
        ytListenAt = now;
        const patch: Partial<PlayerState> = { isPlaying: true, error: null, progress: yt.position() };
        const d = yt.duration();
        if (d > 0) patch.duration = d;
        set(patch);
        setMediaPlaybackState("playing");
      } else if (st === "paused") {
        ytListenAt = 0;
        set({ isPlaying: false });
        setMediaPlaybackState("paused");
      } else if (st === "ended") {
        ytListenAt = 0;
        const s = get();
        if (s.repeat && s.current) {
          yt.seek(0);
          yt.play();
        } else {
          s.next(true);
        }
      } else if (st === "error") {
        ytListenAt = 0;
        const s = get();
        const failed = s.current;
        // the embed refused (blocked video / region / bad match) — the row the
        // user actually asked for must still play: 1) a verified full match
        // from our own sources, 2) WAIT for its server render (the job has
        // been cooking since the resolve started), and only after both fail
        // move on. Skipping straight to the next track made the queue play
        // «что-то другое» instead of the requested song.
        if (failed?.title && failed.artist && failed.source !== "radio" && !failed.live) {
          void (async () => {
            try {
              const found = await searchTracks(`${failed.artist} ${failed.title}`, 5);
              const hit = strictHit(found, failed.duration ?? 0, failed.title ?? "");
              if (hit && usePlayer.getState().current?.id === failed.id) {
                const upgraded: Track = {
                  ...failed,
                  source: hit.source,
                  nativeId: hit.nativeId ?? failed.nativeId,
                  streamUrl: hit.streamUrl,
                  duration: hit.duration || failed.duration,
                  previewOnly: false,
                  previewFallback: undefined,
                };
                const queue = s.queue.map((t) => (t.id === upgraded.id ? upgraded : t));
                const index = Math.max(0, queue.findIndex((t) => t.id === upgraded.id));
                set({ current: upgraded, queue, index, error: null });
                startCurrent(upgraded);
                return;
              }
            } catch {
              /* fall through to the render wait */
            }
            try {
              const prep = await prepareFullTrack(
                failed.artist,
                failed.title,
                failed.duration ?? undefined
              );
              const poll = prep ? await pollFullTrack(prep.key, 90_000) : null;
              if (
                poll?.outcome === "done" &&
                renderDurationOk(failed.duration ?? undefined, poll.duration) &&
                usePlayer.getState().current?.id === failed.id
              ) {
                const rendered: Track = {
                  ...failed,
                  streamUrl: audioUrlOf(prep.key),
                  previewOnly: false,
                  previewFallback: undefined,
                  previewFrom: failed.source,
                };
                const queue = s.queue.map((t) => (t.id === rendered.id ? rendered : t));
                const index = Math.max(0, queue.findIndex((t) => t.id === rendered.id));
                set({ current: rendered, queue, index, error: null, fullReady: true });
                startCurrent(rendered);
                return;
              }
            } catch {
              /* fall through to error + next */
            }
            set({ isPlaying: false, error: "Не удалось загрузить трек" });
            setTimeout(() => {
              const st2 = get();
              if (st2.error && st2.current) st2.next(true);
            }, 2500);
          })();
          return;
        }
        set({ isPlaying: false, error: "Не удалось загрузить трек" });
        setTimeout(() => {
          const s = get();
          if (s.error && s.current) s.next(true);
        }, 2500);
      }
    };
  }

  const audioOf = () => getAudio();

  /** Server render finished: mark availability and, when the 30-second
   *  preview is on the plain audio element, swap to the full MP3 in place
   *  (position is preserved). Never interrupts the YouTube iframe — it is
   *  already playing the full song. */
  const onFullReady = (track: Track, key: string, viaAudio: boolean, realDuration?: number) => {
    const s = usePlayer.getState();
    if (s.current?.id !== track.id) return; // the user moved on
    // a wrong render (cover / remix / mix) must never start playing —
    // keep whatever is on now instead
    if (!renderDurationOk(track.duration ?? undefined, realDuration)) {
      set({ fullPreparing: false });
      return;
    }
    set({ fullPreparing: false, fullReady: true });
    if (!viaAudio) return;
    const a = audioOf();
    if (!a || !a.currentSrc) return;
    const pos = Number.isFinite(a.currentTime) ? a.currentTime : 0;
    const wasPlaying = !a.paused;
    try {
      a.src = audioUrlOf(key);
      a.addEventListener(
        "loadedmetadata",
        () => {
          try {
            if (pos > 0.5) a.currentTime = pos;
          } catch {
            /* not seekable — start from the top */
          }
        },
        { once: true }
      );
      if (wasPlaying) void a.play().catch(() => set({ isPlaying: false }));
    } catch {
      /* keep the preview playing */
    }
  };

  /** Queue the server-side render for the current track and swap seamlessly
   *  when it lands (the «Веб» provider from the original bot). */
  const scheduleFullUpgrade = (track: Track, viaAudio: boolean) => {
    if (!fullTrackEligible(track)) return;
    // already a real file (Audius / Archive / server MP3) — nothing to render
    if (track.previewOnly === false && track.source !== "youtube") return;
    void (async () => {
      const prep = await prepareFullTrack(track.artist, track.title, track.duration ?? undefined);
      if (!prep) return;
      if (prep.status === "done") {
        onFullReady(track, prep.key, viaAudio, prep.duration);
        return;
      }
      if (prep.status === "failed") {
        set({ fullPreparing: false });
        return;
      }
      set({ fullPreparing: true });
      const poll = await pollFullTrack(prep.key, 150_000);
      if (poll.outcome === "done") onFullReady(track, prep.key, viaAudio, poll.duration);
      else set({ fullPreparing: false });
    })();
  };

  const ytUpgradeCache = new Map<string, Track | null>();

  /** Archive tracks have no direct URL until we ask /api/archive/metadata.
   *  Preview-only rows (Apple charts, Deezer search — 30-second clips) are
   *  upgraded to a FULL track; the chain is exhaustive before anything may
   *  skip: 0) server-rendered MP3 (instant on cache hit), 1) Audius full
   *  match (duration-aware, direct URL), 2) SoundCloud full match (the same
   *  catalog the render uses first — works from datacenter IPs), 3) embedded
   *  YouTube player via /match, 4) WAIT for the server render (yt-dlp:
   *  scsearch → ytsearch) under the «полная версия готовится» badge. The
   *  30-second preview is FORBIDDEN as a final track; only when every step
   *  above fails does the row get skipped with a message. */
  const ensurePlayable = async (track: Track): Promise<Track> => {
    // 30-second previews get resolved to the full song instead
    const upgradeable =
      (track.source === "itunes" || track.source === "deezer") &&
      track.title &&
      track.artist &&
      track.artist !== "Неизвестный исполнитель" &&
      track.previewOnly !== false &&
      !track.noUpgrade;
    // server-side full MP3 («Веб»): one deduplicated job per track, kicked
    // off right away — an already-cached file returns instantly; otherwise
    // the render cooks in parallel with the quick lookups below and we WAIT
    // for it at the end instead of giving up early
    let renderJob: PrepareResponse | null = null;
    if (upgradeable) {
      renderJob = await prepareFullTrack(
        track.artist,
        track.title,
        track.duration ?? undefined
      ).catch(() => null);
      if (renderJob?.status === "done") {
        return {
          ...track,
          streamUrl: audioUrlOf(renderJob.key),
          previewOnly: false,
          previewFallback: track.streamUrl || undefined,
          previewFrom: track.source,
        };
      }
    }
    // FULL sources first: our own catalog (Audius…) serves a direct
    // full-length URL that plays reliably in any webview — but ONLY a
    // verified match may start (duration ±5 s AND the title must really
    // correspond); an unverified «first search result» played a different
    // song, so now an unverified candidate is simply skipped
    if (upgradeable && track.title) {
      const found = await searchTracks(`${track.artist} ${track.title}`, 5).catch(() => [] as Track[]);
      const hit = strictHit(found, track.duration ?? 0, track.title);
      if (hit) {
        return {
          ...track,
          source: hit.source,
          nativeId: hit.nativeId ?? track.nativeId,
          streamUrl: hit.streamUrl,
          duration: hit.duration || track.duration,
          previewOnly: false,
          previewFallback: track.streamUrl || undefined,
          previewFrom: track.source,
        };
      }
    }
    // SoundCloud full match — the same catalog the server render tries first
    // (scsearch works from datacenter IPs); HLS playback is supported. Same
    // strict verification as Audius: duration ±5 s, title correspondence —
    // no blind guessing
    if (upgradeable && track.title) {
      const found = await searchSoundCloud(`${track.artist} ${track.title}`, 6).catch(
        () => [] as Track[]
      );
      const hit = strictHit(found, track.duration ?? 0, track.title);
      if (hit) {
        return {
          ...track,
          source: hit.source,
          nativeId: hit.nativeId ?? track.nativeId,
          streamUrl: hit.streamUrl,
          duration: hit.duration || track.duration,
          previewOnly: false,
          previewFallback: track.streamUrl || undefined,
          previewFrom: track.source,
        };
      }
    }
    // the YouTube embed is the full-track fallback (covers what Audius lacks)
    if (upgradeable) {
      const key = `${track.artist}|${track.title}`.toLowerCase();
      if (ytUpgradeCache.has(key)) {
        const cached = ytUpgradeCache.get(key)!;
        if (cached) return cached;
      } else {
        try {
          const r = await fetch(
            `/api/youtube/match?artist=${encodeURIComponent(track.artist)}&title=${encodeURIComponent(track.title)}&duration=${track.duration ?? 0}`
          );
          if (r.ok) {
            const j = (await r.json()) as { videoId?: string | null; duration?: number | null };
            if (j.videoId) {
              const upgraded: Track = {
                ...track,
                source: "youtube",
                nativeId: String(j.videoId),
                streamUrl: "",
                duration: j.duration || track.duration,
                previewOnly: false,
                previewFallback: track.streamUrl || undefined,
                previewFrom: track.source,
              };
              ytUpgradeCache.set(key, upgraded);
              return upgraded;
            }
            ytUpgradeCache.set(key, null);
          }
        } catch {
          // network hiccup — fall through to Audius / preview
        }
      }
    }

    // regular full sources (audius / soundcloud / radio…) play what they gave
    if (track.streamUrl && !upgradeable) return track;
    // nothing instant worked — WAIT for the server render that has been
    // cooking since the top of this function (yt-dlp: SoundCloud first, then
    // YouTube — works where Piped mirrors fail), under the
    // «полная версия готовится» badge. Never a 30-second clip.
    if (upgradeable && renderJob) {
      const poll = await pollFullTrack(renderJob.key, 100_000);
      if (poll.outcome === "done" && renderDurationOk(track.duration ?? undefined, poll.duration)) {
        return {
          ...track,
          streamUrl: audioUrlOf(renderJob.key),
          previewOnly: false,
          previewFrom: track.source,
        };
      }
    }
    // every full source failed — keep the 30-second fragment of the
    // REQUESTED song instead of skipping to something else: a right-but-
    // short playback beats «включаю следующий» and beats a wrong song
    if (upgradeable) return track;
    if (track.source === "archive" && track.archiveIdentifier) {
      const info = await resolveArchivePlayback(track.archiveIdentifier);
      return { ...track, streamUrl: info.streamUrl, duration: info.duration || track.duration };
    }
    return track;
  };

  /** YouTube IFrame backend — plays the FULL track in the user's browser,
   *  no server-side extraction involved (same as the original bot). */
  const playViaYt = (track: Track, seekTo = 0) => {
    const a = audioOf();
    if (a) {
      try {
        a.pause();
      } catch {
        /* nothing loaded */
      }
      a.removeAttribute("src");
    }
    const yt = ytOf();
    if (!yt) {
      set({ isPlaying: false, error: "Плеер недоступен" });
      return;
    }
    void (async () => {
      try {
        await yt.load(track.nativeId!, true);
      } catch {
        set({ isPlaying: false, error: "Не удалось открыть YouTube-плеер" });
        setTimeout(() => {
          const s = get();
          if (s.error && s.current?.id === track.id) s.next(true);
        }, 2500);
        return;
      }
      if (usePlayer.getState().current?.id !== track.id) return;
      yt.setVolume(get().volume);
      if (seekTo > 0) yt.seek(seekTo);
      yt.play();
      set({ isPlaying: true });
    })();
  };

  /**
   * Queue auto-extension: when the playing track is the LAST one in the queue
   * (or the queue is just this single track), quietly fetch more songs by the
   * same artist in the background and append them. Without this, a one-track
   * queue ended organically → «loop the queue» replayed the SAME song forever,
   * which users read as «композиции на повторе, а не следующая».
   */
  let extendingFor: string | null = null;
  const autoExtendQueue = (track: Track) => {
    const s = get();
    // rooms manage their own queue; radio stations have no artist catalog
    if (s.roomSend || track.source === "radio") return;
    const name = track.artist;
    if (!name || name === "YouTube" || name === "Неизвестный исполнитель") return;
    const isLast = s.queue.length <= 1 || s.index >= s.queue.length - 1;
    if (!isLast || extendingFor === track.id) return;
    extendingFor = track.id;
    void (async () => {
      try {
        const { findArtistTracks } = await import("@/lib/artist-tracks");
        // preferredSource "deezer" — the SAME key/order the artist card and
        // the «АВТОР» radio use, so all three entry points share one catalog
        const pool = await findArtistTracks(name, {
          limit: 40,
          preferredSource: "deezer",
        });
        const st = usePlayer.getState();
        // the user moved on or the room took over while we were searching
        if (st.current?.id !== track.id || st.roomSend) return;
        const queued = new Set(st.queue.map((t) => t.id));
        const fresh = pool.filter((t) => t.id !== track.id && !queued.has(t.id));
        if (fresh.length) st.extendQueueAfterCurrent(fresh);
      } catch {
        // best-effort: the queue just stays short
      } finally {
        if (extendingFor === track.id) extendingFor = null;
      }
    })();
  };

  const startCurrent = (track: Track, seekTo = 0) => {
    set({
      current: track,
      progress: 0,
      duration: track.duration || 0,
      error: null,
      fullPreparing: false,
      fullReady: false,
    });
    // lock screen / notification: title, artist, artwork (Telegram surface too)
    setMediaMetadata(track);
    useLibrary.getState().registerPlay(track);
    // keep the queue alive: never dead-end on the last/only track
    autoExtendQueue(track);

    // YouTube rides the IFrame player — no server extraction involved
    if (track.source === "youtube" && track.nativeId) {
      // render a server-side MP3 copy in the background (downloads / reliability)
      scheduleFullUpgrade(track, false);
      playViaYt(track, seekTo);
      return;
    }

    // switching to a regular source — silence the hidden YouTube player
    const activeYt = ytOf();
    if (activeYt) {
      try {
        activeYt.pause();
      } catch {
        /* not created yet */
      }
    }

    void (async () => {
      const a = audioOf();
      if (!a) return;
      let playable: Track;
      try {
        playable = await ensurePlayable(track);
      } catch {
        set({ isPlaying: false, error: "Не удалось получить ссылку на трек" });
        setTimeout(() => {
          const s = get();
          if (s.error && s.current?.id === track.id) s.next(true);
        }, 2500);
        return;
      }
      // the user may have skipped elsewhere while we were resolving
      if (usePlayer.getState().current?.id !== track.id) return;

      // a 30-second preview got upgraded to a full YouTube track
      if (
        playable.source === "youtube" &&
        playable.nativeId &&
        playable.nativeId !== track.nativeId
      ) {
        set({ current: playable, duration: playable.duration || track.duration || 0 });
        playViaYt(playable, seekTo);
        return;
      }

      await loadIntoAudio(a, playable, playable.streamUrl);
      // skipped while the HLS manifest was parsing
      if (usePlayer.getState().current?.id !== track.id) return;
      if (playable.duration) set({ duration: playable.duration });
      // the server-rendered full MP3 is playing — mark it (badge, downloads)
      if (playable !== track && playable.previewOnly === false) {
        set({ current: playable, fullReady: true });
      }
      a.volume = get().volume;

      // room sync: jump to the authoritative position once metadata is ready
      if (seekTo > 0) {
        const applySeek = () => {
          try {
            a.currentTime = seekTo;
          } catch {
            // not seekable (live) — ignore
          }
        };
        if (a.readyState >= 1) applySeek();
        else a.addEventListener("loadedmetadata", applySeek, { once: true });
      }

      void a.play().catch(() => {
        // autoplay rejection — wait for user gesture; keep track loaded
        set({ isPlaying: false });
      });

      // the «Веб» pipeline: a 30-second preview keeps playing while the
      // server renders the full MP3 — we swap in place when it is ready
      scheduleFullUpgrade(playable, true);
    })();
  };

  return {
    current: null,
    queue: [],
    index: -1,
    isPlaying: false,
    progress: 0,
    duration: 0,
    volume: 1,
    repeat: false,
    shuffle: false,
    expanded: false,
    error: null,
    fullPreparing: false,
    fullReady: false,
    roomCode: null,
    roomOpen: false,
    roomSend: null,
    sleepStopAt: null,
    sleepStartAt: null,

    playTrack: (track, queue) => {
      haptic("light");
      const q = queue && queue.length ? queue : [track];
      const idx = Math.max(0, q.findIndex((t) => t.id === track.id));
      set({ queue: q, index: idx });
      startCurrent(track);
    },

    playQueueAt: (queue, index) => {
      const track = queue[index];
      if (!track) return;
      haptic("light");
      set({ queue, index });
      startCurrent(track);
    },

    playRoomTrack: (track, position, queue, index) => {
      set({ queue, index });
      startCurrent(track, position);
    },

    extendQueueAfterCurrent: (pool) => {
      const s = get();
      const rest = pool.filter((t) => t.id !== s.current?.id);
      if (!rest.length) return;
      if (!s.current) {
        set({ queue: rest, index: 0 });
        startCurrent(rest[0]);
        return;
      }
      // keep what is playing untouched, replace everything that follows
      set({ queue: [s.current, ...rest], index: 0 });
    },

    reorderQueue: (ids) => {
      const s = get();
      if (s.queue.length < 2) return;
      const byId = new Map(s.queue.map((t) => [t.id, t] as const));
      const next = ids
        .map((id) => byId.get(id))
        .filter((t): t is Track => Boolean(t));
      if (next.length !== s.queue.length) {
        for (const t of s.queue) {
          if (!ids.includes(t.id)) next.push(t);
        }
      }
      const curId = s.current?.id;
      const newIndex = curId
        ? Math.max(0, next.findIndex((t) => t.id === curId))
        : Math.min(s.index, Math.max(0, next.length - 1));
      set({ queue: next, index: newIndex });
    },

    removeFromQueue: (id) => {
      const s = get();
      if (s.current?.id === id) return; // never drop the playing track
      const idx = s.queue.findIndex((t) => t.id === id);
      if (idx < 0) return;
      const queue = s.queue.filter((t) => t.id !== id);
      const index = idx < s.index ? s.index - 1 : s.index;
      set({ queue, index });
    },

    toggle: () => {
      const a = audioOf();
      const s = get();
      if (s.roomSend) {
        haptic("light");
        // in a room the intent goes to everyone: play or pause the shared track
        s.roomSend({ type: a && !a.paused ? "pause" : "play", position: a?.currentTime ?? 0 });
        return;
      }
      if (!s.current) return;
      haptic("light");
      if (s.current.source === "youtube") {
        const yt = ytOf();
        if (!yt) return;
        if (yt.paused()) yt.play();
        else yt.pause();
        return;
      }
      if (!a) return;
      if (a.paused) {
        void a.play().catch(() => set({ isPlaying: false }));
      } else {
        a.pause();
      }
    },

    next: (auto = false) => {
      const s = get();
      if (s.roomSend) {
        // every client fires "ended" — the server dedupes by fromTrackId
        if (!auto || s.current) s.roomSend({ type: "next", fromTrackId: s.current?.id });
        return;
      }
      if (!s.queue.length) return;
      // autoplay can be disabled in settings
      if (auto && !useSettings.getState().autoplay) {
        set({ isPlaying: false });
        return;
      }

      if (!auto && s.shuffle) {
        let rnd = s.index;
        if (s.queue.length > 1) {
          do {
            rnd = Math.floor(Math.random() * s.queue.length);
          } while (rnd === s.index);
        }
        set({ index: rnd });
        const t = s.queue[rnd];
        if (t) startCurrent(t);
        return;
      }

      const nextIndex = s.index + 1;
      if (nextIndex >= s.queue.length) {
        const t = s.queue[0];
        if (!t) return;
        if (auto && s.current && t.id === s.current.id) {
          // the queue holds ONLY the playing track — give the background
          // auto-extension a moment to append the artist's other songs
          // instead of silently replaying the same one («на повторе»)
          setTimeout(() => {
            const s2 = get();
            if (s2.current?.id !== t.id || s2.roomSend) return;
            const nxt = s2.queue[s2.index + 1];
            if (nxt && nxt.id !== t.id) {
              set({ index: s2.index + 1 });
              startCurrent(nxt);
            } else {
              // still nothing new — replay; startCurrent re-triggers the extension
              set({ index: 0 });
              startCurrent(t);
            }
          }, 1500);
          return;
        }
        // loop the queue when it ends organically
        set({ index: 0 });
        startCurrent(t);
        return;
      }
      const t = s.queue[nextIndex];
      set({ index: nextIndex });
      if (t) startCurrent(t);
    },

    prev: () => {
      const s = get();
      const a = audioOf();
      if (s.roomSend) {
        s.roomSend({ type: "prev" });
        return;
      }
      if (s.current?.source === "youtube") {
        const yt = ytOf();
        if (yt && yt.position() > 4) {
          yt.seek(0);
          return;
        }
      } else {
        const a = audioOf();
        if (a && a.currentTime > 4) {
          a.currentTime = 0;
          return;
        }
      }
      const prevIndex = s.index - 1;
      if (prevIndex < 0) {
        if (a) a.currentTime = 0;
        return;
      }
      const t = s.queue[prevIndex];
      set({ index: prevIndex });
      if (t) startCurrent(t);
    },

    seek: (seconds) => {
      const a = audioOf();
      const s = get();
      if (s.roomSend) {
        s.roomSend({ type: "seek", position: seconds });
        set({ progress: seconds });
        return;
      }
      if (s.current?.source === "youtube") {
        const yt = ytOf();
        if (yt) {
          yt.seek(seconds);
          set({ progress: seconds });
        }
        return;
      }
      if (!a || !Number.isFinite(seconds)) return;
      a.currentTime = seconds;
      set({ progress: seconds });
    },

    setVolume: (v) => {
      const clamped = Math.max(0, Math.min(1, v));
      const s = get();
      if (s.current?.source === "youtube") {
        const yt = ytOf();
        if (yt) yt.setVolume(clamped);
      } else {
        const a = audioOf();
        if (a) a.volume = clamped;
      }
      set({ volume: clamped });
    },

    toggleRepeat: () => set((s) => ({ repeat: !s.repeat })),
    toggleShuffle: () => set((s) => ({ shuffle: !s.shuffle })),
    setExpanded: (open) => set({ expanded: open }),
    setProgress: (seconds) => set({ progress: seconds }),
    setDuration: (seconds) => set({ duration: seconds }),
    setPlaying: (playing) => set({ isPlaying: playing }),
    setError: (message) => set({ error: message }),
    setRoomControl: (code, send) => set({ roomCode: code, roomSend: send }),
    setRoomOpen: (open) => set({ roomOpen: open }),
    setSleepStop: (minutes) =>
      set({ sleepStopAt: minutes ? Date.now() + minutes * 60_000 : null }),
    setSleepStart: (minutes) =>
      set({ sleepStartAt: minutes ? Date.now() + minutes * 60_000 : null }),
    setSleepStartAt: (ts) => set({ sleepStartAt: ts }),
    setSleepStopAt: (ts) => set({ sleepStopAt: ts }),

    pauseForTimer: () => {
      const s = get();
      // the YouTube iframe keeps playing on its own — silence it explicitly
      if (s.current?.source === "youtube") {
        const yt = ytOf();
        try {
          yt?.pause();
        } catch {
          /* not created yet */
        }
      }
      const a = audioOf();
      try {
        a?.pause();
      } catch {
        /* nothing loaded */
      }
      set({ isPlaying: false });
    },

    startForTimer: () => {
      const s = get();
      if (s.current) {
        if (s.current.source === "youtube") {
          const yt = ytOf();
          if (yt) {
            yt.play();
            set({ isPlaying: true });
            return;
          }
        } else {
          const a = audioOf();
          if (a) {
            void a.play().catch(() => set({ isPlaying: false }));
            return;
          }
        }
      }
      if (s.queue.length > 0) {
        s.playQueueAt(s.queue, Math.max(0, s.index));
        return;
      }
      // nothing was loaded — the alarm still has to play something:
      // boot a fresh trending mix (best-effort, silent on failure)
      void (async () => {
        try {
          const tracks = await fetchTrending({ limit: 10 });
          if (tracks.length && !usePlayer.getState().current) {
            usePlayer.getState().playTrack(tracks[0], tracks);
          }
        } catch {
          // offline — nothing to start
        }
      })();
    },
  };
});

// diagnostics/testing hook (same pattern as __uplayerAudio)
if (typeof window !== "undefined") {
  (window as unknown as { __uplayerPlayer?: typeof usePlayer }).__uplayerPlayer = usePlayer;
}

// lock-screen controls + auto-resume after Telegram backgrounds the webview
bindMediaSessionHandlers();
bindVisibilityResume();
