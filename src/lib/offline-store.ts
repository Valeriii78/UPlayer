"use client";

/**
 * Offline storage: saved tracks live as playable blobs.
 * Mirrors the original app's offline feature («Сохранить офлайн», storage
 * quota display, protected from auto-cleanup). Only direct-URL sources can
 * be saved (audius/jamendo/deezer-preview/itunes/radio recordings); HLS and
 * the YouTube iframe cannot be captured as a file.
 *
 * Two backends, tried in order (either alone is enough):
 *   1) IndexedDB «uplayer-offline» (primary, best capacity)
 *   2) Cache Storage «uplayer-offline-v1» (fallback — some Telegram webviews
 *      restrict IndexedDB entirely, which read as «оффлайн не качается»)
 * Records are merged in offlineList(), so a track saved via either backend
 * shows up in Библиотека → Офлайн.
 */

import { Track } from "@/lib/types";

const DB_NAME = "uplayer-offline";
const STORE = "tracks";
const VERSION = 1;
const CACHE_NAME = "uplayer-offline-v1";
const CACHE_PREFIX = "/__uplayer_offline/";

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

// --- Cache Storage backend --------------------------------------------------

function cacheStore(): Promise<Cache> {
  if (typeof caches === "undefined") return Promise.reject(new Error("no cache api"));
  return caches.open(CACHE_NAME);
}

function cacheUrl(id: string): string {
  return `${CACHE_PREFIX}${encodeURIComponent(id)}`;
}

function cachePut(rec: OfflineRecord): Promise<void> {
  return cacheStore().then((c) => {
    const meta = JSON.stringify({ track: rec.track, size: rec.size, savedAt: rec.savedAt });
    const res = new Response(rec.blob, {
      headers: {
        "Content-Type": rec.blob.type || "audio/mpeg",
        "Content-Length": String(rec.size),
        // header values must be latin-1 — encode the JSON payload
        "X-UPlayer-Offline-Meta": encodeURIComponent(meta),
      },
    });
    return c.put(cacheUrl(rec.id), res).then(() => undefined);
  });
}

async function cacheGetRecord(id: string): Promise<OfflineRecord | null> {
  try {
    const c = await cacheStore();
    const res = await c.match(cacheUrl(id));
    if (!res) return null;
    const metaRaw = res.headers.get("X-UPlayer-Offline-Meta") ?? "";
    const meta = JSON.parse(decodeURIComponent(metaRaw)) as {
      track: OfflineRecord["track"];
      size: number;
      savedAt: number;
    };
    const blob = await res.blob();
    return { id, track: meta.track, blob, size: meta.size ?? blob.size, savedAt: meta.savedAt ?? 0 };
  } catch {
    return null;
  }
}

async function cacheList(): Promise<OfflineRecord[]> {
  try {
    const c = await cacheStore();
    const keys = await c.keys();
    const out: OfflineRecord[] = [];
    for (const req of keys) {
      const url = new URL(req.url);
      if (!url.pathname.startsWith(CACHE_PREFIX)) continue;
      const id = decodeURIComponent(url.pathname.slice(CACHE_PREFIX.length));
      const rec = await cacheGetRecord(id);
      if (rec) out.push(rec);
    }
    return out;
  } catch {
    return [];
  }
}

// --- Public API (unchanged surface) -----------------------------------------

export interface OfflineEntry {
  track: Track;
  size: number;
  savedAt: number;
}

export async function offlineList(): Promise<OfflineEntry[]> {
  let rows: OfflineRecord[] = [];
  try {
    rows = await tx<OfflineRecord[]>("readonly", (s) => s.getAll() as IDBRequest<OfflineRecord[]>);
  } catch {
    rows = [];
  }
  try {
    const cached = await cacheList();
    const seen = new Set(rows.map((r) => r.id));
    rows = [...rows, ...cached.filter((r) => !seen.has(r.id))];
  } catch {
    // cache backend unavailable — IndexedDB data still served
  }
  return rows
    .sort((a, b) => b.savedAt - a.savedAt)
    .map((r) => ({
      track: { ...r.track, streamUrl: null } as unknown as Track,
      size: r.size,
      savedAt: r.savedAt,
    }));
}

export async function offlineHas(id: string): Promise<boolean> {
  try {
    const n = await tx<number>("readonly", (s) => s.count(IDBKeyRange.only(id)) as IDBRequest<number>);
    if (n > 0) return true;
  } catch {
    // fall through to the cache backend
  }
  try {
    const c = await cacheStore();
    const hit = await c.match(cacheUrl(id));
    return Boolean(hit);
  } catch {
    return false;
  }
}

export async function offlineGetBlob(id: string): Promise<Blob | null> {
  try {
    const rec = await tx<OfflineRecord | undefined>("readonly", (s) => s.get(id) as IDBRequest<OfflineRecord | undefined>);
    if (rec?.blob) return rec.blob;
  } catch {
    // fall through
  }
  const rec = await cacheGetRecord(id);
  return rec?.blob ?? null;
}

/** Download the audio bytes and store them; returns the saved size. */
export async function offlineSave(track: Track): Promise<number> {
  if (!track.streamUrl) throw new Error("no-stream-url");

  // Preferred path: same-origin /api/download proxy. The original direct
  // fetch from the browser often dies on CORS (Audius content-node redirect
  // chains, jamendo storage, dzcdn, …); same-origin never does.
  const name = `${track.artist} — ${track.title}`.replace(/[\\/:*?"<>|]+/g, "").slice(0, 80).trim();
  // the streamUrl can be relative (Audius rows: /api/audius/v1/tracks/{id}/stream)
  // — the proxy resolves relative urls itself, but pass an absolute one so the
  // legacy direct fetch below also works
  const streamAbs = new URL(track.streamUrl, window.location.origin).toString();
  const proxyUrl =
    `/api/download?url=${encodeURIComponent(streamAbs)}` +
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

  let persisted = false;
  try {
    await tx("readwrite", (s) => s.put(rec) as unknown as IDBRequest<IDBValidKey>);
    persisted = true;
  } catch {
    // IndexedDB unavailable/restricted — Cache Storage fallback below
  }
  if (!persisted) {
    await cachePut(rec); // throws if both backends fail → caller shows the error toast
  }
  return blob.size;
}

export async function offlineRemove(id: string): Promise<void> {
  try {
    await tx("readwrite", (s) => s.delete(id) as unknown as IDBRequest<undefined>);
  } catch {
    // ignore — remove from the other backend anyway
  }
  try {
    const c = await cacheStore();
    await c.delete(cacheUrl(id));
  } catch {
    // nothing more we can do
  }
}

export async function offlineClear(): Promise<void> {
  try {
    await tx("readwrite", (s) => s.clear() as unknown as IDBRequest<undefined>);
  } catch {
    // ignore
  }
  try {
    const c = await cacheStore();
    const keys = await c.keys();
    await Promise.all(
      keys
        .filter((k) => new URL(k.url).pathname.startsWith(CACHE_PREFIX))
        .map((k) => c.delete(k))
    );
  } catch {
    // ignore
  }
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
