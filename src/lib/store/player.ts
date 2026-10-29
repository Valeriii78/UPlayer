"use client";

import { create } from "zustand";
import { Track } from "@/lib/types";
import { useLibrary } from "@/lib/store/library";
import { haptic } from "@/lib/telegram";

/**
 * Global audio player built on a single HTMLAudioElement singleton.
 * Handles queue, repeat, shuffle, seeking and error recovery.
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

  playTrack: (track: Track, queue?: Track[]) => void;
  playQueueAt: (queue: Track[], index: number) => void;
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
}

// ---------------------------------------------------------------------------
// Audio engine singleton (client only)
// ---------------------------------------------------------------------------
type Listener = () => void;

let audio: HTMLAudioElement | null = null;
let engineBound = false;
const pending: Array<(a: HTMLAudioElement) => void> = [];
const notify: Listener[] = [];

function getAudio(): HTMLAudioElement | null {
  if (typeof window === "undefined") return null;
  if (!audio) {
    audio = new Audio();
    audio.preload = "auto";
    // NOTE: no crossOrigin — the stream redirects to a CDN that does not send
    // CORS headers, and we do not analyse samples via Web Audio API.
    (window as unknown as { __volnaAudio?: HTMLAudioElement }).__volnaAudio = audio;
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

function bindEngine(
  get: () => PlayerState,
  set: (partial: Partial<PlayerState>) => void
): void {
  if (engineBound) return;
  engineBound = true;

  onAudioReady((a) => {
    a.addEventListener("timeupdate", () => {
      set({ progress: a.currentTime });
    });
    a.addEventListener("durationchange", () => {
      if (Number.isFinite(a.duration)) set({ duration: a.duration });
    });
    a.addEventListener("play", () => set({ isPlaying: true, error: null }));
    a.addEventListener("pause", () => set({ isPlaying: false }));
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

  const audioOf = () => getAudio();

  const startCurrent = (track: Track) => {
    const a = audioOf();
    if (!a) return;
    set({ current: track, progress: 0, duration: track.duration || 0, error: null });
    a.src = track.streamUrl;
    a.volume = get().volume;
    void a.play().catch(() => {
      // autoplay rejection — wait for user gesture; keep track loaded
      set({ isPlaying: false });
    });
    useLibrary.getState().registerPlay(track);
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

    toggle: () => {
      const a = audioOf();
      const s = get();
      if (!a || !s.current) return;
      haptic("light");
      if (a.paused) {
        void a.play().catch(() => set({ isPlaying: false }));
      } else {
        a.pause();
      }
    },

    next: (auto = false) => {
      const s = get();
      if (!s.queue.length) return;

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
        // loop the queue when it ends organically
        const t = s.queue[0];
        set({ index: 0 });
        if (t) startCurrent(t);
        return;
      }
      const t = s.queue[nextIndex];
      set({ index: nextIndex });
      if (t) startCurrent(t);
    },

    prev: () => {
      const s = get();
      const a = audioOf();
      if (a && a.currentTime > 4) {
        a.currentTime = 0;
        return;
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
      if (!a || !Number.isFinite(seconds)) return;
      a.currentTime = seconds;
      set({ progress: seconds });
    },

    setVolume: (v) => {
      const a = audioOf();
      const clamped = Math.max(0, Math.min(1, v));
      if (a) a.volume = clamped;
      set({ volume: clamped });
    },

    toggleRepeat: () => set((s) => ({ repeat: !s.repeat })),
    toggleShuffle: () => set((s) => ({ shuffle: !s.shuffle })),
    setExpanded: (open) => set({ expanded: open }),
    setProgress: (seconds) => set({ progress: seconds }),
    setDuration: (seconds) => set({ duration: seconds }),
    setPlaying: (playing) => set({ isPlaying: playing }),
    setError: (message) => set({ error: message }),
  };
});
