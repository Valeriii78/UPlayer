import { Track } from "@/lib/types";
import { kvGet, kvSet, kvSetIfAbsent } from "@/lib/room-store";

/**
 * Collaborative playlists («Совместные плейлисты» из оригинала), по образцу
 * listen-together комнат: клиенты опрашивают снимок и синхронизируются по
 * номеру ревизии. Любой участник может добавлять и удалять треки; владелец
 * может убрать участника или закрыть совместный доступ. Никакой
 * websocket-инфраструктуры — обычный polling.
 *
 * State lives in the KV layer (Upstash Redis REST when configured, otherwise
 * an in-memory Map for single-instance deployments) — see room-store.ts.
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
const TTL_S = 24 * 60 * 60; // 24 часа бездействия, обновляется при каждой записи
const CLOSED_TTL_S = 10 * 60;

const collabKey = (code: string) => `uplayer:collab:${code}`;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode(): string {
  return Array.from({ length: 6 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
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

/* --------------------------- load / save (KV) --------------------------- */

function serialize(pl: CollabPlaylist): string {
  return JSON.stringify({ ...pl, participants: [...pl.participants.values()] });
}

function deserialize(raw: string): CollabPlaylist | null {
  try {
    const parsed = JSON.parse(raw) as Omit<CollabPlaylist, "participants"> & { participants: CollabParticipant[] };
    if (!parsed?.code) return null;
    return { ...parsed, participants: new Map((parsed.participants ?? []).map((p) => [p.id, p])) };
  } catch {
    return null;
  }
}

async function loadCollab(code: string): Promise<CollabPlaylist | null> {
  const raw = await kvGet(collabKey(code.toUpperCase()));
  return raw ? deserialize(raw) : null;
}

async function saveCollab(pl: CollabPlaylist): Promise<void> {
  pl.updatedAt = Date.now();
  await kvSet(collabKey(pl.code), serialize(pl), pl.closed ? CLOSED_TTL_S : TTL_S);
}

/* ------------------------------- actions ------------------------------- */

export async function createCollab(
  name: string,
  tracks: Track[],
  userId: string,
  userName: string
): Promise<CollabSnapshot> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    const pl: CollabPlaylist = {
      code,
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
    const ok = await kvSetIfAbsent(collabKey(code), serialize(pl), TTL_S);
    if (ok) return snapshot(pl);
  }
  throw new Error("could not allocate a collab code");
}

export async function getCollab(code: string, userId?: string, userName?: string): Promise<CollabSnapshot | null> {
  const pl = await loadCollab(code);
  if (!pl || pl.closed) return null;
  if (userId) touch(pl, userId, userName ?? "Гость");
  await saveCollab(pl);
  return snapshot(pl);
}

export type CollabAction = "join" | "push" | "leave" | "kick" | "close" | "rename";

/**
 * Apply a change. `push` is last-writer-wins: the client sends its full
 * track list, the server accepts it and bumps rev — everyone else picks the
 * new list up on the next poll. Owner-only: kick/close.
 */
export async function applyCollab(
  code: string,
  action: CollabAction,
  userId: string,
  userName: string,
  payload: { tracks?: Track[]; name?: string; target?: string } = {}
): Promise<CollabSnapshot | null> {
  const pl = await loadCollab(code);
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
  const result = pl.closed && action !== "close" ? null : snapshot(pl);
  await saveCollab(pl);
  return result;
}
