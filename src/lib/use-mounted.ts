"use client";

import { useSyncExternalStore } from "react";

const emptySubscribe = () => () => {};

/**
 * True after the first client render, false on the server and during the
 * hydration pass. Use it to gate UI that depends on persisted stores —
 * the server render and the hydration pass then produce identical HTML.
 */
export function useMounted(): boolean {
  return useSyncExternalStore(
    emptySubscribe,
    () => true,
    () => false
  );
}
