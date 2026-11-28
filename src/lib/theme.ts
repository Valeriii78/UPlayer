"use client";

import { useSyncExternalStore } from "react";
import { useSettings, type ThemeChoice } from "@/lib/store/settings";

type Resolved = "dark" | "light";

const THEME_EVENT = "uplayer:theme";

/** Telegram's colorScheme, cached so useResolvedTheme can react to it. */
let tgScheme: Resolved = "dark";

export function setTelegramScheme(scheme?: string): void {
  tgScheme = scheme === "light" ? "light" : "dark";
  window.dispatchEvent(new Event(THEME_EVENT));
}

function subscribe(cb: () => void): () => void {
  window.addEventListener(THEME_EVENT, cb);
  return () => window.removeEventListener(THEME_EVENT, cb);
}

/** dark/light after applying the user's choice (telegram → follow Telegram). */
export function useResolvedTheme(): Resolved {
  const choice = useSettings((s) => s.theme);
  return useSyncExternalStore(
    subscribe,
    () => (choice === "telegram" ? tgScheme : choice === "light" ? "light" : "dark"),
    () => "dark"
  );
}

/**
 * Apply the persisted theme choice once on mount: sets data-theme on <html>
 * and starts listening to Telegram's colorScheme changes.
 */
export function applyThemeChoice(): void {
  const scheme =
    (window as unknown as { Telegram?: { WebApp?: { colorScheme?: string } } }).Telegram?.WebApp
      ?.colorScheme ?? undefined;
  setTelegramScheme(scheme);
  try {
    const webApp = (window as unknown as { Telegram?: { WebApp?: { onEvent?: (e: string, cb: () => void) => void } } })
      .Telegram?.WebApp;
    webApp?.onEvent?.("themeChanged", () => {
      setTelegramScheme(
        (window as unknown as { Telegram?: { WebApp?: { colorScheme?: string } } }).Telegram?.WebApp?.colorScheme
      );
    });
  } catch {
    // plain browser — nothing to subscribe to
  }
}

export type { ThemeChoice };
