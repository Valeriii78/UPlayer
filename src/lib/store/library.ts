"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { renamedKeyStorage } from "@/lib/persist-storage";
import { Track } from "@/lib/types";
import { hapticSuccess } from "@/lib/telegram";

/**
 * Personal music library: likes, skips, taste weights and gamification stats.
 * Persisted in localStorage; feeds the "Мой поток" adaptive algorithm.
 *
 * Algorithm model (client-side, no account needed):
 *  - liking a track boosts its genre (+2) and artist (+3)
 *  - skipping early penalizes genre (-1.5) and artist (-2.5)
 *  - weights are clamped to [-6, +6] so taste can change over time
 */
interface LibraryState {
  likes: Track[];
  likeIds: Record<string, true>;
  skipped: Record<string, number>; // trackId -> skippedAt (ms)
  genreWeights: Record<string, number>;
  artistWeights: Record<string, number>;
  totalPlays: number;
  history: Track[]; // recently played, capped

  // gamification stats
  listenSeconds: number;
  artistsPlayed: Record<string, true>;
  stationsPlayed: Record<string, true>;
  streakDays: number;
  lastListenDay: string; // YYYY-MM-DD
  monthKey: string; // YYYY-MM
  monthPlays: number;
  monthSeconds: number;
  relaxMinutes: number;
  mixesLaunched: number;
  waveSessions: number;
  roomJoined: boolean;

  isLiked: (trackId: string) => boolean;
  wasSkipped: (trackId: string) => boolean;
  toggleLike: (track: Track) => void;
  registerSkip: (track: Track) => void;
  registerPlay: (track: Track) => void;
  registerListen: (seconds: number) => void;
  registerStation: (stationId: string) => void;
  registerMix: () => void;
  registerWave: () => void;
  registerRelax: (minutes: number) => void;
  markRoom: () => void;
}

const MAX_LIKES = 500;
const MAX_HISTORY = 60;
const WEIGHT_LIMIT = 6;

function todayKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function monthKey(d = new Date()): string {
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}`;
}

function bump(weights: Record<string, number>, key: string, delta: number): void {
  if (!key) return;
  const next = Math.max(-WEIGHT_LIMIT, Math.min(WEIGHT_LIMIT, (weights[key] ?? 0) + delta));
  if (next === 0) delete weights[key];
  else weights[key] = next;
}

/** yesterday in local time (for streak chaining) */
function yesterdayKey(): string {
  const d = new Date();
  d.setDate(d.getDate() - 1);
  return todayKey(d);
}

export const useLibrary = create<LibraryState>()(
  persist(
    (set, get) => ({
      likes: [],
      likeIds: {},
      skipped: {},
      genreWeights: {},
      artistWeights: {},
      totalPlays: 0,
      history: [],

      listenSeconds: 0,
      artistsPlayed: {},
      stationsPlayed: {},
      streakDays: 0,
      lastListenDay: "",
      monthKey: monthKey(),
      monthPlays: 0,
      monthSeconds: 0,
      relaxMinutes: 0,
      mixesLaunched: 0,
      waveSessions: 0,
      roomJoined: false,

      isLiked: (trackId) => Boolean(get().likeIds[trackId]),

      wasSkipped: (trackId) => Boolean(get().skipped[trackId]),

      toggleLike: (track) => {
        const state = get();
        if (state.likeIds[track.id]) {
          const likeIds = { ...state.likeIds };
          delete likeIds[track.id];
          const genreWeights = { ...state.genreWeights };
          const artistWeights = { ...state.artistWeights };
          // removing a like slightly cools the taste profile
          bump(genreWeights, track.genre ?? "", -1);
          bump(artistWeights, track.artistId, -1.5);
          set({
            likeIds,
            likes: state.likes.filter((t) => t.id !== track.id),
            genreWeights,
            artistWeights,
          });
          return;
        }

        const genreWeights = { ...state.genreWeights };
        const artistWeights = { ...state.artistWeights };
        bump(genreWeights, track.genre ?? "", 2);
        bump(artistWeights, track.artistId, 3);

        const skipped = { ...state.skipped };
        delete skipped[track.id];

        set({
          likeIds: { ...state.likeIds, [track.id]: true },
          likes: [track, ...state.likes].slice(0, MAX_LIKES),
          genreWeights,
          artistWeights,
          skipped,
        });
        hapticSuccess();
      },

      registerSkip: (track) => {
        const state = get();
        if (state.likeIds[track.id]) return; // don't punish liked artists
        const genreWeights = { ...state.genreWeights };
        const artistWeights = { ...state.artistWeights };
        bump(genreWeights, track.genre ?? "", -1.5);
        bump(artistWeights, track.artistId, -2.5);
        set({
          skipped: { ...state.skipped, [track.id]: Date.now() },
          genreWeights,
          artistWeights,
        });
      },

      registerPlay: (track) => {
        const state = get();
        const history = [track, ...state.history.filter((t) => t.id !== track.id)].slice(0, MAX_HISTORY);

        // streak: yesterday -> +1, today -> keep, older -> restart
        const today = todayKey();
        let { streakDays } = state;
        if (state.lastListenDay !== today) {
          streakDays = state.lastListenDay === yesterdayKey() ? state.streakDays + 1 : 1;
        }

        // monthly counters roll over by calendar month
        const mk = monthKey();
        const monthPlays = state.monthKey === mk ? state.monthPlays + 1 : 1;

        set({
          history,
          totalPlays: state.totalPlays + 1,
          artistsPlayed: track.artist && track.artist !== "Неизвестный исполнитель"
            ? { ...state.artistsPlayed, [track.artist]: true }
            : state.artistsPlayed,
          streakDays,
          lastListenDay: today,
          monthKey: mk,
          monthPlays,
        });
      },

      registerListen: (seconds) => {
        if (!seconds || seconds <= 0) return;
        const state = get();
        const mk = monthKey();
        set({
          listenSeconds: state.listenSeconds + seconds,
          monthSeconds: state.monthKey === mk ? state.monthSeconds + seconds : seconds,
          monthKey: mk,
        });
      },

      registerStation: (stationId) => {
        if (!stationId) return;
        set({ stationsPlayed: { ...get().stationsPlayed, [stationId]: true } });
      },

      registerMix: () => set({ mixesLaunched: get().mixesLaunched + 1 }),

      registerWave: () => set({ waveSessions: get().waveSessions + 1 }),

      registerRelax: (minutes) => {
        if (!minutes || minutes <= 0) return;
        set({ relaxMinutes: get().relaxMinutes + minutes });
      },

      markRoom: () => {
        if (get().roomJoined) return;
        set({ roomJoined: true });
      },
    }),
    {
      name: "uplayer-library",
      storage: createJSONStorage(() => renamedKeyStorage("uplayer-library", ["volna-library"])),
      version: 2,
      migrate: (persisted) => {
        const p = (persisted ?? {}) as Partial<LibraryState>;
        return {
          ...p,
          listenSeconds: p.listenSeconds ?? 0,
          artistsPlayed: p.artistsPlayed ?? {},
          stationsPlayed: p.stationsPlayed ?? {},
          streakDays: p.streakDays ?? 0,
          lastListenDay: p.lastListenDay ?? "",
          monthKey: p.monthKey ?? monthKey(),
          monthPlays: p.monthPlays ?? 0,
          monthSeconds: p.monthSeconds ?? 0,
          relaxMinutes: p.relaxMinutes ?? 0,
          mixesLaunched: p.mixesLaunched ?? 0,
          waveSessions: p.waveSessions ?? 0,
          roomJoined: p.roomJoined ?? false,
        } as LibraryState;
      },
    }
  )
);

/** Selectors */
export const selectLikeCount = (s: LibraryState) => s.likes.length;

export const selectTopGenres = (s: LibraryState, n = 3): string[] =>
  Object.entries(s.genreWeights)
    .filter(([g]) => g.length > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([g]) => g);

export const selectTopArtists = (s: LibraryState, n = 2): string[] =>
  Object.entries(s.artistWeights)
    .filter(([id]) => id.length > 0)
    .sort((a, b) => b[1] - a[1])
    .slice(0, n)
    .map(([id]) => id);
