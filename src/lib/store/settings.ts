"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Lang = "ru" | "en" | "az";
export type ThemeChoice = "telegram" | "dark" | "light";

interface SettingsState {
  theme: ThemeChoice;
  lang: "auto" | Lang;
  /** language detected from Telegram (or navigator), set once on mount */
  detectedLang: Lang;
  autoplay: boolean;
  hidePreviews: boolean;

  setTheme: (t: ThemeChoice) => void;
  setLang: (l: "auto" | Lang) => void;
  setDetectedLang: (l: Lang) => void;
  setAutoplay: (v: boolean) => void;
  setHidePreviews: (v: boolean) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      theme: "telegram",
      lang: "auto",
      detectedLang: "ru",
      autoplay: true,
      hidePreviews: false,

      setTheme: (theme) => set({ theme }),
      setLang: (lang) => set({ lang }),
      setDetectedLang: (detectedLang) => set({ detectedLang }),
      setAutoplay: (autoplay) => set({ autoplay }),
      setHidePreviews: (hidePreviews) => set({ hidePreviews }),
    }),
    {
      name: "volna-settings",
      version: 1,
    }
  )
);

/** Effective language: explicit choice, else what Telegram/browser reports. */
export function resolveLang(s: Pick<SettingsState, "lang" | "detectedLang">): Lang {
  return s.lang === "auto" ? s.detectedLang : s.lang;
}

/** Effective theme: explicit choice, else Telegram color scheme (dark by default). */
export function resolveTheme(
  theme: ThemeChoice,
  tgScheme: "dark" | "light" | null
): "dark" | "light" {
  if (theme === "telegram") return tgScheme ?? "dark";
  return theme;
}
