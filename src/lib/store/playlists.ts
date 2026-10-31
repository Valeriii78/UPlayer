"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";
import { Track } from "@/lib/types";

/**
 * Local playlists (no account needed): create, rename, add/remove tracks,
 * reorder, delete. Persisted in localStorage. The import flow (playlist
 * links and «Artist — Title» lists) lands here too.
 */

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  tracks: Track[];
}

interface PlaylistsState {
  playlists: Playlist[];

  create: (name: string) => Playlist;
  remove: (id: string) => void;
  rename: (id: string, name: string) => void;
  addTrack: (id: string, track: Track) => boolean; // false when already inside
  removeTrack: (id: string, trackId: string) => void;
  reorder: (id: string, trackIds: string[]) => void;
  setTracks: (id: string, tracks: Track[]) => void;
  containingPlaylist: (trackId: string) => Playlist | null;
}

function uid(): string {
  return `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

export const usePlaylists = create<PlaylistsState>()(
  persist(
    (set, get) => ({
      playlists: [],

      create: (name) => {
        const pl: Playlist = { id: uid(), name: name.trim() || "Плейлист", createdAt: Date.now(), tracks: [] };
        set({ playlists: [pl, ...get().playlists] });
        return pl;
      },

      remove: (id) => set({ playlists: get().playlists.filter((p) => p.id !== id) }),

      rename: (id, name) =>
        set({
          playlists: get().playlists.map((p) => (p.id === id ? { ...p, name: name.trim() || p.name } : p)),
        }),

      addTrack: (id, track) => {
        const pl = get().playlists.find((p) => p.id === id);
        if (!pl) return false;
        if (pl.tracks.some((t) => t.id === track.id)) return false;
        set({
          playlists: get().playlists.map((p) => (p.id === id ? { ...p, tracks: [...p.tracks, track] } : p)),
        });
        return true;
      },

      removeTrack: (id, trackId) =>
        set({
          playlists: get().playlists.map((p) =>
            p.id === id ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : p
          ),
        }),

      reorder: (id, trackIds) =>
        set({
          playlists: get().playlists.map((p) => {
            if (p.id !== id) return p;
            const byId = new Map(p.tracks.map((t) => [t.id, t] as const));
            const next = trackIds.map((tid) => byId.get(tid)).filter((t): t is Track => Boolean(t));
            for (const t of p.tracks) if (!trackIds.includes(t.id)) next.push(t);
            return { ...p, tracks: next };
          }),
        }),

      setTracks: (id, tracks) =>
        set({
          playlists: get().playlists.map((p) => (p.id === id ? { ...p, tracks } : p)),
        }),

      containingPlaylist: (trackId) => get().playlists.find((p) => p.tracks.some((t) => t.id === trackId)) ?? null,
    }),
    { name: "volna-playlists", version: 1 }
  )
);
