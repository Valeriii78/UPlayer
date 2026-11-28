"use client";

import { create } from "zustand";
import { createJSONStorage, persist } from "zustand/middleware";
import { renamedKeyStorage } from "@/lib/persist-storage";
import { Track } from "@/lib/types";
import { pushCollab } from "@/lib/collab-client";
import { CollabSnapshot } from "@/lib/collab-server";

/**
 * Local playlists (no account needed): create, rename, add/remove tracks,
 * reorder, delete. Persisted in localStorage. The import flow (playlist
 * links and «Artist — Title» lists) lands here too.
 *
 * Collaborative mode (совместные плейлисты): a playlist carries optional
 * collab metadata — server code, ownership flag and the last seen revision.
 * Every local edit of a shared playlist is auto-pushed to the server
 * (debounced), and the tab polls the server for other participants' edits.
 */

export interface CollabMeta {
  /** server share code */
  code: string;
  /** true when this device created the share */
  host: boolean;
  /** last revision seen from the server */
  rev: number;
}

export interface Playlist {
  id: string;
  name: string;
  createdAt: number;
  tracks: Track[];
  collab?: CollabMeta;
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
  /** attach/detach collab metadata (join / start sharing / leave) */
  setCollab: (id: string, collab: CollabMeta | null) => void;
  /** apply a remote snapshot: tracks + rev (and the server name if renamed) */
  applyCollabSnapshot: (snap: CollabSnapshot) => void;
}

function uid(): string {
  return `pl_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 7)}`;
}

// --- collab sync ---------------------------------------------------------------
// One in-flight/debounced push per playlist id; suppressed while a remote
// snapshot is being applied so we never echo our own pull back to the server.

const pushTimers = new Map<string, ReturnType<typeof setTimeout>>();
let applyingRemote = false;

function schedulePush(playlistId: string): void {
  const pl = usePlaylists.getState().playlists.find((p) => p.id === playlistId);
  if (!pl?.collab) return;
  const existing = pushTimers.get(playlistId);
  if (existing) clearTimeout(existing);
  pushTimers.set(
    playlistId,
    setTimeout(() => {
      pushTimers.delete(playlistId);
      const current = usePlaylists.getState().playlists.find((p) => p.id === playlistId);
      if (!current?.collab) return;
      void pushCollab(current.collab.code, current.tracks, current.name)
        .then((snap) => {
          if (snap && !applyingRemote) {
            usePlaylists.getState().applyCollabSnapshot(snap);
          }
        })
        .catch(() => undefined);
    }, 900)
  );
}

function afterEdit(set: PlaylistsStateSet, get: PlaylistsStateGet, id: string, mutate: (list: Playlist[]) => Playlist[]): void {
  set({ playlists: mutate(get().playlists) });
  schedulePush(id);
}

type PlaylistsStateSet = (partial: Partial<{ playlists: Playlist[] }>) => void;
type PlaylistsStateGet = () => { playlists: Playlist[] };

export const usePlaylists = create<PlaylistsState>()(
  persist(
    (set, get) => ({
      playlists: [],

      create: (name) => {
        const pl: Playlist = { id: uid(), name: name.trim() || "Плейлист", createdAt: Date.now(), tracks: [] };
        set({ playlists: [pl, ...get().playlists] });
        return pl;
      },

      remove: (id) => {
        const pl = get().playlists.find((p) => p.id === id);
        if (pl?.collab) {
          const timer = pushTimers.get(id);
          if (timer) clearTimeout(timer);
          pushTimers.delete(id);
        }
        set({ playlists: get().playlists.filter((p) => p.id !== id) });
      },

      rename: (id, name) =>
        set({
          playlists: get().playlists.map((p) => (p.id === id ? { ...p, name: name.trim() || p.name } : p)),
        }),

      addTrack: (id, track) => {
        const pl = get().playlists.find((p) => p.id === id);
        if (!pl) return false;
        if (pl.tracks.some((t) => t.id === track.id)) return false;
        afterEdit(set, get, id, (list) => list.map((p) => (p.id === id ? { ...p, tracks: [...p.tracks, track] } : p)));
        return true;
      },

      removeTrack: (id, trackId) =>
        afterEdit(set, get, id, (list) =>
          list.map((p) => (p.id === id ? { ...p, tracks: p.tracks.filter((t) => t.id !== trackId) } : p))
        ),

      reorder: (id, trackIds) =>
        afterEdit(set, get, id, (list) =>
          list.map((p) => {
            if (p.id !== id) return p;
            const byId = new Map(p.tracks.map((t) => [t.id, t] as const));
            const next = trackIds.map((tid) => byId.get(tid)).filter((t): t is Track => Boolean(t));
            for (const t of p.tracks) if (!trackIds.includes(t.id)) next.push(t);
            return { ...p, tracks: next };
          })
        ),

      setTracks: (id, tracks) => afterEdit(set, get, id, (list) => list.map((p) => (p.id === id ? { ...p, tracks } : p))),

      containingPlaylist: (trackId) => get().playlists.find((p) => p.tracks.some((t) => t.id === trackId)) ?? null,

      setCollab: (id, collab) =>
        set({
          playlists: get().playlists.map((p) => (p.id === id ? { ...p, collab: collab ?? undefined } : p)),
        }),

      applyCollabSnapshot: (snap) => {
        applyingRemote = true;
        try {
          set({
            playlists: get().playlists.map((p) => {
              if (p.collab?.code !== snap.code) return p;
              const host = p.collab.host;
              return {
                ...p,
                tracks: snap.tracks,
                name: snap.name || p.name,
                collab: { code: snap.code, host, rev: snap.rev },
              };
            }),
          });
        } finally {
          applyingRemote = false;
        }
      },
    }),
    { name: "uplayer-playlists", storage: createJSONStorage(() => renamedKeyStorage("uplayer-playlists", ["volna-playlists"])), version: 1 }
  )
);
