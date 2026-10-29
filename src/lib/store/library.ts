"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { Track } from "@/lib/types";
import { hapticSuccess } from "@/lib/telegram";

/**
 * Personal music library: likes, skips and taste weights.
 * Persisted in localStorage; feeds the "Моя волна" adaptive algorithm.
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

  isLiked: (trackId: string) => boolean;
  wasSkipped: (trackId: string) => boolean;
  toggleLike: (track: Track) => void;
  registerSkip: (track: Track) => void;
  registerPlay: (track: Track) => void;
}

const MAX_LIKES = 500;
const MAX_HISTORY = 60;
const WEIGHT_LIMIT = 6;

function bump(weights: Record<string, number>, key: string, delta: number): void {
  if (!key) return;
  const next = Math.max(-WEIGHT_LIMIT, Math.min(WEIGHT_LIMIT, (weights[key] ?? 0) + delta));
  if (next === 0) delete weights[key];
  else weights[key] = next;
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
        set({ history, totalPlays: state.totalPlays + 1 });
      },
    }),
    {
      name: "volna-library",
      version: 1,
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
