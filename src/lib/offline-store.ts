"use client";

/**
 * Offline storage: saved tracks live in IndexedDB as playable blobs.
 * Mirrors the original app's offline feature («Сохранить офлайн», storage
 * quota display, protected from auto-cleanup). Only direct-URL sources can
 * be saved (audius/jamendo/deezer-preview/itunes/radio recordings); HLS and
 * the YouTube iframe cannot be captured as a file.
 */

import { Track } from "@/lib/types";

const DB_NAME = "volna-offline";
const STORE = "tracks";
const VERSION = 1;

interface OfflineRecord {
  id: string;
  track: Omit<Track, "streamUrl"> & { streamUrl: string | null };
  blob: Blob;
  size: number;
  savedAt: number;
}

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, VERSION);
    req.onupgradeneeded = () => {
      const d = req.result;
      if (!d.objectStoreNames.contains(STORE)) {
        const os = d.createObjectStore(STORE, { keyPath: "id" });
        os.createIndex("savedAt", "savedAt");
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error ?? new Error("IndexedDB open failed"));
  });
}

function tx<T>(mode: IDBTransactionMode, run: (store: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return openDb().then(
    (d) =>
      new Promise<T>((resolve, reject) => {
        const t = d.transaction(STORE, mode);
        const req = run(t.objectStore(STORE));
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error ?? new Error("IndexedDB request failed"));
      })
  );
}

export interface OfflineEntry {
  track: Track;
  size: number;
  savedAt: number;
}

export async function offlineList(): Promise<OfflineEntry[]> {
  try {
    const rows = await tx<OfflineRecord[]>("readonly", (s) => s.getAll() as IDBRequest<OfflineRecord[]>);
    return rows
      .sort((a, b) => b.savedAt - a.savedAt)
      .map((r) => ({
        track: { ...r.track, streamUrl: null } as unknown as Track,
        size: r.size,
        savedAt: r.savedAt,
      }));
  } catch {
    return [];
  }
}

export async function offlineHas(id: string): Promise<boolean> {
  try {
    const n = await tx<number>("readonly", (s) => s.count(IDBKeyRange.only(id)) as IDBRequest<number>);
    return n > 0;
  } catch {
    return false;
  }
}

export async function offlineGetBlob(id: string): Promise<Blob | null> {
  try {
    const rec = await tx<OfflineRecord | undefined>("readonly", (s) => s.get(id) as IDBRequest<OfflineRecord | undefined>);
    return rec?.blob ?? null;
  } catch {
    return null;
  }
}

/** Download the audio bytes and store them; returns the saved size. */
export async function offlineSave(track: Track): Promise<number> {
  if (!track.streamUrl) throw new Error("no-stream-url");

  // Preferred path: same-origin /api/download proxy. The original direct
  // fetch from the browser often dies on CORS (Audius content-node redirect
  // chains, jamendo storage, dzcdn, …); same-origin never does.
  const name = `${track.artist} — ${track.title}`.replace(/[\\/:*?"<>|]+/g, "").slice(0, 80).trim();
  const proxyUrl =
    `/api/download?url=${encodeURIComponent(track.streamUrl)}` +
    (name ? `&name=${encodeURIComponent(name || "track")}` : "");

  let res: Response | null = null;
  try {
    const viaProxy = await fetch(proxyUrl);
    if (viaProxy.ok) res = viaProxy;
  } catch {
    // proxy unreachable — fall through to the legacy direct fetch
  }

  if (!res) {
    res = await fetch(track.streamUrl, { mode: "cors" }); // legacy path, kept intact
  }
  if (!res.ok) throw new Error(`fetch failed: ${res.status}`);
  const blob = await res.blob();
  if (blob.size === 0) throw new Error("empty blob");

  const rec: OfflineRecord = {
    id: track.id,
    track: { ...track, streamUrl: null } as unknown as Track,
    blob,
    size: blob.size,
    savedAt: Date.now(),
  };
  await tx("readwrite", (s) => s.put(rec) as unknown as IDBRequest<IDBValidKey>);
  return blob.size;
}

export async function offlineRemove(id: string): Promise<void> {
  await tx("readwrite", (s) => s.delete(id) as unknown as IDBRequest<undefined>);
}

export async function offlineClear(): Promise<void> {
  await tx("readwrite", (s) => s.clear() as unknown as IDBRequest<undefined>);
}

export async function offlineQuota(): Promise<{ usage: number; quota: number } | null> {
  try {
    if (!navigator.storage?.estimate) return null;
    const e = await navigator.storage.estimate();
    return { usage: e.usage ?? 0, quota: e.quota ?? 0 };
  } catch {
    return null;
  }
}

/** Playback URL for a saved track (object URL, short-lived). */
export async function offlinePlayUrl(track: Track): Promise<string | null> {
  const blob = await offlineGetBlob(track.id);
  if (!blob) return null;
  const type = blob.type || "audio/mpeg";
  return URL.createObjectURL(new Blob([blob], { type }));
}
