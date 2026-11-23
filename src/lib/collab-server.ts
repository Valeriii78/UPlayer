import { Track } from "@/lib/types";

/**
 * Collaborative playlists («Совместные плейлисты» из оригинала), по образцу
 * listen-together комнат: in-memory store на сервере, клиенты опрашивают
 * снимок и синхронизируются по номеру ревизии. Любой участник может добавлять
 * и удалять треки; владелец может убрать участника или закрыть совместный
 * доступ. Никакой websocket-инфраструктуры — обычный polling.
 */

export interface CollabParticipant {
  id: string;
  name: string;
  joinedAt: number;
}

export interface CollabSnapshot {
  code: string;
  name: string;
  owner: string;
  ownerName: string;
  rev: number;
  tracks: Track[];
  participants: CollabParticipant[];
  closed?: boolean;
}

interface CollabPlaylist {
  code: string;
  name: string;
  tracks: Track[];
  owner: string;
  ownerName: string;
  participants: Map<string, CollabParticipant>;
  /** bumped on every accepted change — clients sync on this number */
  rev: number;
  createdAt: number;
  updatedAt: number;
  closed: boolean;
}

const MAX_TRACKS = 300;
const MAX_PARTICIPANTS = 50;
const TTL_MS = 24 * 60 * 60 * 1000; // 24 часа бездействия

// survive dev-server module reloads
const store = globalThis as unknown as { __volnaCollab?: Map<string, CollabPlaylist> };
const collabs: Map<string, CollabPlaylist> = store.__volnaCollab ?? new Map();
store.__volnaCollab = collabs;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newCode(): string {
  let code = "";
  do {
    code = Array.from({ length: 6 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
  } while (collabs.has(code));
  return code;
}

function purge(): void {
  const now = Date.now();
  for (const [code, pl] of collabs) {
    if (pl.closed || now - pl.updatedAt > TTL_MS) collabs.delete(code);
  }
}

function touch(pl: CollabPlaylist, id: string, name: string): void {
  const existing = pl.participants.get(id);
  if (existing) {
    existing.name = name || existing.name;
  } else if (pl.participants.size < MAX_PARTICIPANTS) {
    pl.participants.set(id, { id, name: name || "Гость", joinedAt: Date.now() });
  }
}

function snapshot(pl: CollabPlaylist): CollabSnapshot {
  return {
    code: pl.code,
    name: pl.name,
    owner: pl.owner,
    ownerName: pl.ownerName,
    rev: pl.rev,
    tracks: pl.tracks,
    participants: [...pl.participants.values()].sort((a, b) => a.joinedAt - b.joinedAt),
    closed: pl.closed || undefined,
  };
}

export function createCollab(name: string, tracks: Track[], userId: string, userName: string): CollabSnapshot {
  purge();
  const pl: CollabPlaylist = {
    code: newCode(),
    name: (name || "Совместный плейлист").slice(0, 80),
    tracks: tracks.slice(0, MAX_TRACKS),
    owner: userId,
    ownerName: userName || "Гость",
    participants: new Map(),
    rev: 1,
    createdAt: Date.now(),
    updatedAt: Date.now(),
    closed: false,
  };
  touch(pl, userId, userName);
  collabs.set(pl.code, pl);
  return snapshot(pl);
}

export function getCollab(code: string, userId?: string, userName?: string): CollabSnapshot | null {
  purge();
  const pl = collabs.get(code.toUpperCase());
  if (!pl || pl.closed) return null;
  if (userId) touch(pl, userId, userName ?? "Гость");
  return snapshot(pl);
}

export type CollabAction = "join" | "push" | "leave" | "kick" | "close" | "rename";

/**
 * Apply a change. `push` is last-writer-wins: the client sends its full
 * track list, the server accepts it and bumps rev — everyone else picks the
 * new list up on the next poll. Owner-only: kick/close.
 */
export function applyCollab(
  code: string,
  action: CollabAction,
  userId: string,
  userName: string,
  payload: { tracks?: Track[]; name?: string; target?: string } = {}
): CollabSnapshot | null {
  purge();
  const pl = collabs.get(code.toUpperCase());
  if (!pl || pl.closed) return null;

  const isOwner = userId === pl.owner;
  switch (action) {
    case "join": {
      // registers the caller as a participant; no revision bump
      pl.updatedAt = Date.now();
      break;
    }
    case "push": {
      if (Array.isArray(payload.tracks)) {
        pl.tracks = payload.tracks.slice(0, MAX_TRACKS);
      }
      if (typeof payload.name === "string" && payload.name.trim()) {
        pl.name = payload.name.trim().slice(0, 80);
      }
      pl.rev += 1;
      pl.updatedAt = Date.now();
      break;
    }
    case "rename": {
      if (!payload.name?.trim()) break;
      pl.name = payload.name.trim().slice(0, 80);
      pl.rev += 1;
      pl.updatedAt = Date.now();
      break;
    }
    case "leave": {
      pl.participants.delete(userId);
      pl.updatedAt = Date.now();
      break;
    }
    case "kick": {
      if (!isOwner || !payload.target) break;
      pl.participants.delete(payload.target);
      pl.rev += 1;
      pl.updatedAt = Date.now();
      break;
    }
    case "close": {
      if (!isOwner) break;
      pl.closed = true;
      pl.updatedAt = Date.now();
      break;
    }
    default:
      break;
  }
  // everyone except "leave"/"close" keeps the caller in the participant list
  if (action !== "leave" && !pl.closed) touch(pl, userId, userName);
  return pl.closed && action !== "close" ? null : snapshot(pl);
}
