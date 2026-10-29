"use client";

/** Telegram Mini App bridge — every call degrades gracefully in a plain browser. */

interface TelegramWebApp {
  ready(): void;
  expand(): void;
  setHeaderColor?(color: string): void;
  setBackgroundColor?(color: string): void;
  disableVerticalSwipes?(): void;
  enableClosingConfirmation?(): void;
  colorScheme?: "dark" | "light";
  initDataUnsafe?: {
    user?: {
      id?: number;
      first_name?: string;
      last_name?: string;
      username?: string;
      photo_url?: string;
      language_code?: string;
    };
  };
  HapticFeedback?: {
    impactOccurred(style: "light" | "medium" | "heavy" | "rigid" | "soft"): void;
    notificationOccurred(type: "error" | "success" | "warning"): void;
    selectionChanged(): void;
  };
  openTelegramLink?(url: string): void;
  openLink?(url: string): void;
}

declare global {
  interface Window {
    Telegram?: { WebApp?: TelegramWebApp };
  }
}

export function initTelegram(): void {
  if (typeof window === "undefined") return;
  const tg = window.Telegram?.WebApp;
  if (!tg) return;
  try {
    tg.ready();
    tg.expand();
    tg.setHeaderColor?.("#0B0B0F");
    tg.setBackgroundColor?.("#0B0B0F");
    tg.disableVerticalSwipes?.();
  } catch {
    // non-fatal
  }
}

export function haptic(style: "light" | "medium" | "heavy" | "rigid" | "soft" = "light"): void {
  if (typeof window === "undefined") return;
  try {
    window.Telegram?.WebApp?.HapticFeedback?.impactOccurred(style);
  } catch {
    // non-fatal
  }
}

export function hapticSuccess(): void {
  if (typeof window === "undefined") return;
  try {
    window.Telegram?.WebApp?.HapticFeedback?.notificationOccurred("success");
  } catch {
    // non-fatal
  }
}

export interface TgUser {
  id: string;
  name: string;
  username: string | null;
  photoUrl: string | null;
  langCode: string | null;
}

/** Profile of the current Telegram user, or null in a plain browser. */
export function getTgUser(): TgUser | null {
  if (typeof window === "undefined") return null;
  const u = window.Telegram?.WebApp?.initDataUnsafe?.user;
  if (!u) return null;
  return {
    id: String(u.id ?? ""),
    name: [u.first_name, u.last_name].filter(Boolean).join(" ") || "Гость",
    username: u.username ?? null,
    photoUrl: u.photo_url ?? null,
    langCode: u.language_code ?? null,
  };
}

export function getTgColorScheme(): "dark" | "light" | null {
  if (typeof window === "undefined") return null;
  return window.Telegram?.WebApp?.colorScheme ?? null;
}

/** Open a link inside Telegram when possible, else a new tab. */
export function openLink(url: string): void {
  if (typeof window === "undefined") return;
  const tg = window.Telegram?.WebApp;
  try {
    if (url.startsWith("https://t.me") && tg?.openTelegramLink) {
      tg.openTelegramLink(url);
      return;
    }
    if (tg?.openLink) {
      tg.openLink(url);
      return;
    }
  } catch {
    // fall through
  }
  window.open(url, "_blank", "noopener");
}
