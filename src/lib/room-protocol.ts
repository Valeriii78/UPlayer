import { Track } from "@/lib/types";

/** Shared room protocol between the API routes and the client. */

export type RoomActionType =
  | "join"
  | "leave"
  | "heartbeat"
  | "play"
  | "pause"
  | "next"
  | "prev"
  | "seek"
  | "addTrack"
  | "playAt"
  | "removeTrack"
  | "close";

export interface RoomAction {
  type: RoomActionType;
  /** seconds — for seek/play/pause */
  position?: number;
  /** for next: dedupe when several clients report the track ended at once */
  fromTrackId?: string;
  /** for addTrack */
  track?: Track;
  /** for playAt / removeTrack */
  index?: number;
}

export interface RoomEntry {
  track: Track;
  by: string;
}

export interface RoomPlayerState {
  track: Track | null;
  isPlaying: boolean;
  /** seconds into the track at `updatedAt` */
  position: number;
  updatedAt: number;
  by: string;
}

export interface RoomUser {
  id: string;
  name: string;
  lastSeen: number;
}

export interface RoomSnapshot {
  code: string;
  name: string;
  host: string;
  /** id of the host user — close-room rights are checked against it */
  hostId: string;
  version: number;
  player: RoomPlayerState;
  queue: RoomEntry[];
  users: Array<{ id: string; name: string }>;
  closed?: boolean;
}

export function expectedPosition(player: RoomPlayerState, now = Date.now()): number {
  if (!player.track) return 0;
  if (!player.isPlaying) return player.position;
  const drift = (now - player.updatedAt) / 1000;
  return player.position + Math.max(0, drift);
}
