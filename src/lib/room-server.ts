import { RoomAction, RoomEntry, RoomSnapshot, RoomUser } from "@/lib/room-protocol";
import { Track } from "@/lib/types";
import { kvGet, kvSet, kvSetIfAbsent } from "@/lib/room-store";

/**
 * Listen-together rooms: the server keeps the authoritative playback state;
 * clients poll a snapshot and correct local drift, so no websocket infra is
 * required. Anyone in the room can control playback — as in the original bot.
 *
 * State lives in the KV layer (Upstash Redis REST when configured, otherwise
 * an in-memory Map for single-instance deployments) — see room-store.ts.
 * Every accepted action rewrites the room blob; polling clients re-sync.
 */

interface Room {
  code: string;
  name: string;
  host: string;
  hostId: string;
  createdAt: number;
  version: number;
  player: {
    track: Track | null;
    isPlaying: boolean;
    position: number;
    updatedAt: number;
    by: string;
  };
  queue: RoomEntry[];
  users: Map<string, RoomUser>;
  closed: boolean;
}

const MAX_QUEUE = 100;
const ROOM_TTL_S = 6 * 60 * 60; // 6 hours idle, refreshed on every write
const CLOSED_TTL_S = 10 * 60; // closed rooms linger briefly so clients see the flag
const USER_TTL_MS = 90 * 1000;

const roomKey = (code: string) => `uplayer:room:${code}`;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function randomCode(length = 5): string {
  return Array.from({ length }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
}

function touchUser(room: Room, id: string, name: string): void {
  room.users.set(id, { id, name: name || "Гость", lastSeen: Date.now() });
}

function advance(room: Room): void {
  const next = room.queue.shift();
  if (next) {
    room.player = { track: next.track, isPlaying: true, position: 0, updatedAt: Date.now(), by: next.by };
  } else {
    room.player = { track: null, isPlaying: false, position: 0, updatedAt: Date.now(), by: "" };
  }
  room.version += 1;
}

function snapshot(room: Room): RoomSnapshot {
  const now = Date.now();
  const users = [...room.users.values()]
    .filter((u) => now - u.lastSeen < USER_TTL_MS)
    .map((u) => ({ id: u.id, name: u.name }));
  return {
    code: room.code,
    name: room.name,
    host: room.host,
    hostId: room.hostId,
    version: room.version,
    player: room.player,
    queue: room.queue,
    users,
    closed: room.closed || undefined,
  };
}

/* --------------------------- load / save (KV) --------------------------- */

function serialize(room: Room): string {
  return JSON.stringify({ ...room, users: [...room.users.values()] });
}

function deserialize(raw: string): Room | null {
  try {
    const parsed = JSON.parse(raw) as Omit<Room, "users"> & { users: RoomUser[] };
    if (!parsed?.code) return null;
    return { ...parsed, users: new Map((parsed.users ?? []).map((u) => [u.id, u])) };
  } catch {
    return null;
  }
}

async function loadRoom(code: string): Promise<Room | null> {
  const raw = await kvGet(roomKey(code.toUpperCase()));
  return raw ? deserialize(raw) : null;
}

async function saveRoom(room: Room): Promise<void> {
  await kvSet(roomKey(room.code), serialize(room), room.closed ? CLOSED_TTL_S : ROOM_TTL_S);
}

/* ------------------------------- actions ------------------------------- */

export async function createRoom(name: string, host: string, hostId: string): Promise<RoomSnapshot> {
  for (let attempt = 0; attempt < 5; attempt++) {
    const code = randomCode();
    const room: Room = {
      code,
      name: name || "UPlayer",
      host: host || "Гость",
      hostId: hostId || "",
      createdAt: Date.now(),
      version: 1,
      player: { track: null, isPlaying: false, position: 0, updatedAt: Date.now(), by: "" },
      queue: [],
      users: new Map(),
      closed: false,
    };
    touchUser(room, hostId, host);
    // NX guards against two instances allocating the same code concurrently
    const ok = await kvSetIfAbsent(roomKey(code), serialize(room), ROOM_TTL_S);
    if (ok) return snapshot(room);
  }
  throw new Error("could not allocate a room code");
}

export async function getSnapshot(
  code: string,
  userId?: string,
  userName?: string
): Promise<RoomSnapshot | null> {
  const room = await loadRoom(code);
  if (!room) return null;
  if (room.closed) return snapshot(room); // let clients see the flag and leave cleanly

  // lazy auto-advance: the authoritative clock ran past the track end
  const p = room.player;
  if (p.track && p.isPlaying) {
    const expected = p.position + (Date.now() - p.updatedAt) / 1000;
    if (p.track.duration > 0 && expected >= p.track.duration + 1) {
      advance(room);
    }
  }

  if (userId) touchUser(room, userId, userName ?? "Гость");
  await saveRoom(room);
  return snapshot(room);
}

export async function applyAction(
  code: string,
  action: RoomAction,
  userId: string,
  userName: string
): Promise<RoomSnapshot | null> {
  const room = await loadRoom(code);
  if (!room) return null;
  if (room.closed) return snapshot(room);

  const isHost = Boolean(userId) && userId === room.hostId;

  switch (action.type) {
    case "join":
      touchUser(room, userId, userName);
      break;
    case "leave":
      room.users.delete(userId);
      break;
    case "heartbeat":
      touchUser(room, userId, userName);
      break;
    case "play":
      if (room.player.track) {
        room.player.isPlaying = true;
        room.player.position = action.position ?? room.player.position;
        room.player.updatedAt = Date.now();
        room.player.by = userName;
        room.version += 1;
      }
      break;
    case "pause":
      if (room.player.track) {
        room.player.isPlaying = false;
        room.player.position = action.position ?? room.player.position + (Date.now() - room.player.updatedAt) / 1000;
        room.player.updatedAt = Date.now();
        room.player.by = userName;
        room.version += 1;
      }
      break;
    case "seek":
      if (room.player.track) {
        room.player.position = Math.max(0, action.position ?? 0);
        room.player.updatedAt = Date.now();
        room.player.by = userName;
        room.version += 1;
      }
      break;
    case "next": {
      // dedupe: several clients report the same ended track
      const endedId = action.fromTrackId;
      if (endedId && room.player.track && room.player.track.id !== endedId) break;
      advance(room);
      break;
    }
    case "prev":
      if (room.player.track) {
        room.player.position = 0;
        room.player.updatedAt = Date.now();
        room.version += 1;
      }
      break;
    case "addTrack":
      if (action.track && room.queue.length < MAX_QUEUE) {
        room.queue.push({ track: action.track, by: userName });
        // first added track starts playing immediately
        if (!room.player.track) {
          room.player = {
            track: action.track,
            isPlaying: true,
            position: 0,
            updatedAt: Date.now(),
            by: userName,
          };
        } else {
          room.version += 1;
        }
      }
      break;
    case "playAt": {
      const idx = action.index ?? -1;
      const entry = room.queue[idx];
      if (entry) {
        room.queue.splice(idx, 1);
        room.player = { track: entry.track, isPlaying: true, position: 0, updatedAt: Date.now(), by: userName };
      }
      break;
    }
    case "removeTrack": {
      const idx = action.index ?? -1;
      if (idx >= 0 && idx < room.queue.length) room.queue.splice(idx, 1);
      break;
    }
    case "close":
      // keep the key briefly (CLOSED_TTL_S) so clients see the flag and leave cleanly
      if (isHost) room.closed = true;
      break;
  }

  if (room.closed && action.type !== "close") return snapshot(room);
  await saveRoom(room);
  return snapshot(room);
}
