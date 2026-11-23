"use client";

import { Track } from "@/lib/types";
import { getRoomUser } from "@/lib/room-client";
import { CollabSnapshot } from "@/lib/collab-server";

/**
 * Client side of collaborative playlists. The server keeps the authoritative
 * copy; this module is thin RPC + polling helpers, the state itself lives in
 * the playlists store (src/lib/store/playlists.ts).
 */

async function call(
  body: Record<string, unknown>
): Promise<CollabSnapshot | null> {
  const res = await fetch("/api/playlists/collab", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
  });
  if (!res.ok) return null;
  const j = (await res.json()) as { snapshot?: CollabSnapshot };
  return j.snapshot ?? null;
}

export async function createCollabPlaylist(
  name: string,
  tracks: Track[]
): Promise<CollabSnapshot | null> {
  const me = getRoomUser();
  return call({ action: "create", name, tracks, userId: me.id, userName: me.name });
}

export async function joinByCode(code: string): Promise<CollabSnapshot | null> {
  const me = getRoomUser();
  return call({ action: "join", code, userId: me.id, userName: me.name });
}

/** Server-side heartbeat + refresh: registers the user, returns the fresh snapshot. */
export async function pollCollab(code: string): Promise<CollabSnapshot | null> {
  const me = getRoomUser();
  try {
    const res = await fetch(
      `/api/playlists/collab?code=${encodeURIComponent(code)}&u=${encodeURIComponent(me.id)}&name=${encodeURIComponent(me.name)}`,
      { cache: "no-store" }
    );
    if (!res.ok) return null;
    const j = (await res.json()) as { snapshot?: CollabSnapshot };
    return j.snapshot ?? null;
  } catch {
    return null;
  }
}

/** Push the full local state (last-writer-wins). */
export async function pushCollab(
  code: string,
  tracks: Track[],
  name?: string
): Promise<CollabSnapshot | null> {
  const me = getRoomUser();
  return call({ action: "push", code, tracks, name, userId: me.id, userName: me.name });
}

export async function leaveCollab(code: string): Promise<void> {
  const me = getRoomUser();
  await call({ action: "leave", code, userId: me.id, userName: me.name }).catch(() => undefined);
}

export async function kickCollab(code: string, target: string): Promise<CollabSnapshot | null> {
  const me = getRoomUser();
  return call({ action: "kick", code, target, userId: me.id, userName: me.name });
}

export async function closeCollab(code: string): Promise<CollabSnapshot | null> {
  const me = getRoomUser();
  return call({ action: "close", code, userId: me.id, userName: me.name });
}
