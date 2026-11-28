"use client";

import { RoomAction, RoomSnapshot } from "@/lib/room-protocol";
import { getTgUser } from "@/lib/telegram";

/** Client access to the listen-together room API + local user identity. */

export interface RoomUser {
  id: string;
  name: string;
}

const ID_KEY = "uplayer-room-user";
const ID_KEY_LEGACY = "volna-room-user";

/** Stable per-browser identity used to attribute queue adds and dedupe users. */
export function getRoomUser(): RoomUser {
  if (typeof window === "undefined") return { id: "ssr", name: "Гость" };
  try {
    const raw =
      window.localStorage.getItem(ID_KEY) ?? window.localStorage.getItem(ID_KEY_LEGACY);
    if (raw) {
      const parsed = JSON.parse(raw) as RoomUser;
      if (parsed?.id) return parsed;
    }
  } catch {
    // corrupted storage — recreate
  }
  const tg = getTgUser();
  const user: RoomUser = {
    id: tg?.id ? `tg:${tg.id}` : `web:${Math.random().toString(36).slice(2, 10)}${Date.now().toString(36)}`,
    name: tg?.name ?? "Гость",
  };
  try {
    window.localStorage.setItem(ID_KEY, JSON.stringify(user));
  } catch {
    // private mode — keep in-memory only
  }
  return user;
}

export async function createRoom(name: string): Promise<RoomSnapshot> {
  const me = getRoomUser();
  const res = await fetch("/api/rooms", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name, host: me.name, hostId: me.id }),
  });
  if (!res.ok) throw new Error("create failed");
  const data = (await res.json()) as { snapshot: RoomSnapshot };
  return data.snapshot;
}

export async function fetchSnapshot(code: string): Promise<RoomSnapshot | null> {
  const me = getRoomUser();
  const res = await fetch(
    `/api/rooms/${encodeURIComponent(code)}?u=${encodeURIComponent(me.id)}&name=${encodeURIComponent(me.name)}`,
    { cache: "no-store" }
  );
  if (!res.ok) return null;
  const data = (await res.json()) as { snapshot: RoomSnapshot };
  return data.snapshot;
}

export async function sendAction(code: string, action: RoomAction): Promise<RoomSnapshot | null> {
  const me = getRoomUser();
  const res = await fetch(`/api/rooms/${encodeURIComponent(code)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ userId: me.id, name: me.name, action }),
  });
  if (!res.ok) return null;
  const data = (await res.json()) as { snapshot: RoomSnapshot };
  return data.snapshot;
}
