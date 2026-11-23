"use client";

/**
 * Playlist invite deep links: «?pl=CODE» in the URL should land the user on
 * the Playlists tab AND auto-join the shared playlist. Two components need
 * the code — AppShell (switch tab) and PlaylistsTab (join) — and child
 * effects run before the parent's, while the URL may be cleaned up by the
 * first reader. So the code is captured exactly once, into a module-level
 * slot, and consumed by whoever needs it (peek = не вычитывать).
 */

let pending: string | null | undefined;

/** Read «?pl=» from the URL once, strip it from the address bar, remember it. */
export function capturePlaylistInvite(): void {
  if (pending !== undefined || typeof window === "undefined") return;
  pending = null;
  const sp = new URLSearchParams(window.location.search);
  const code = sp.get("pl");
  if (!code) return;
  pending = code.trim().toUpperCase();
  try {
    const url = new URL(window.location.href);
    url.searchParams.delete("pl");
    window.history.replaceState(null, "", url.pathname + url.search);
  } catch {
    // exotic webviews without history API — the code is still captured
  }
}

/** The captured invite code (without consuming). */
export function peekPlaylistInvite(): string | null {
  capturePlaylistInvite();
  return pending ?? null;
}

/** Consume the captured invite code. */
export function takePlaylistInvite(): string | null {
  capturePlaylistInvite();
  const code = pending ?? null;
  pending = null;
  return code;
}
