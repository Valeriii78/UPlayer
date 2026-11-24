import { RoomAction, RoomEntry, RoomSnapshot, RoomUser } from "@/lib/room-protocol";
import { Track } from "@/lib/types";

/**
 * In-memory listen-together rooms (single server instance).
 * Anyone in the room can control playback — as in the original bot.
 * The server keeps the authoritative playback position; clients poll a
 * snapshot and correct local drift, so no websocket infra is required.
 */

interface Room {
  code: string;
  name: string;
  host: string;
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
const ROOM_TTL_MS = 6 * 60 * 60 * 1000; // 6 hours idle
const USER_TTL_MS = 90 * 1000;

// survive dev-server module reloads
const store = globalThis as unknown as { __volnaRooms?: Map<string, Room> };
const rooms: Map<string, Room> = store.__volnaRooms ?? new Map();
store.__volnaRooms = rooms;

const CODE_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";

function newCode(): string {
  let code = "";
  do {
    code = Array.from({ length: 5 }, () => CODE_ALPHABET[Math.floor(Math.random() * CODE_ALPHABET.length)]).join("");
  } while (rooms.has(code));
  return code;
}

function purge(): void {
  const now = Date.now();
  for (const [code, room] of rooms) {
    if (room.closed || now - room.createdAt > ROOM_TTL_MS) rooms.delete(code);
  }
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
    version: room.version,
    player: room.player,
    queue: room.queue,
    users,
    closed: room.closed || undefined,
  };
}

export function createRoom(name: string, host: string, hostId: string): RoomSnapshot {
  purge();
  const room: Room = {
    code: newCode(),
    name: name || "UPlayer",
    host: host || "Гость",
    createdAt: Date.now(),
    version: 1,
    player: { track: null, isPlaying: false, position: 0, updatedAt: Date.now(), by: "" },
    queue: [],
    users: new Map(),
    closed: false,
  };
  touchUser(room, hostId, host);
  rooms.set(room.code, room);
  return snapshot(room);
}

export function getSnapshot(code: string, userId?: string, userName?: string): RoomSnapshot | null {
  purge();
  const room = rooms.get(code.toUpperCase());
  if (!room || room.closed) return null;

  // lazy auto-advance: the authoritative clock ran past the track end
  const p = room.player;
  if (p.track && p.isPlaying) {
    const expected = p.position + (Date.now() - p.updatedAt) / 1000;
    if (p.track.duration > 0 && expected >= p.track.duration + 1) {
      advance(room);
    }
  }

  if (userId) touchUser(room, userId, userName ?? "Гость");
  return snapshot(room);
}

export function applyAction(code: string, action: RoomAction, userId: string, userName: string): RoomSnapshot | null {
  purge();
  const room = rooms.get(code.toUpperCase());
  if (!room) return null;
  if (room.closed) return snapshot(room);

  const isHost = userId && userId === [...room.users.keys()][0];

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
      if (isHost) room.closed = true;
      break;
  }

  return snapshot(room);
}
