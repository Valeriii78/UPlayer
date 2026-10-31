"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Lang = "ru" | "en" | "az";

interface SettingsState {
  lang: "auto" | Lang;
  /** language detected from Telegram / navigator, set once on mount */
  detectedLang: Lang;
  /** chart storefront: "auto" follows the UI language, else ISO country code */
  chartCountry: "auto" | string;
  autoplay: boolean;
  hidePreviews: boolean;

  setLang: (l: "auto" | Lang) => void;
  setDetectedLang: (l: Lang) => void;
  setChartCountry: (c: "auto" | string) => void;
  setAutoplay: (v: boolean) => void;
  setHidePreviews: (v: boolean) => void;
}

export const useSettings = create<SettingsState>()(
  persist(
    (set) => ({
      lang: "auto",
      detectedLang: "ru",
      chartCountry: "auto",
      autoplay: true,
      hidePreviews: false,

      setLang: (lang) => set({ lang }),
      setDetectedLang: (detectedLang) => set({ detectedLang }),
      setChartCountry: (chartCountry) => set({ chartCountry }),
      setAutoplay: (autoplay) => set({ autoplay }),
      setHidePreviews: (hidePreviews) => set({ hidePreviews }),
    }),
    {
      name: "volna-settings",
      version: 2,
      // v1 stored a "theme" choice; the light theme produced unreadable
      // contrast, so the app is a single dark theme now — drop the key.
      migrate: (persisted) => {
        const s = { ...((persisted ?? {}) as Record<string, unknown>) };
        delete s.theme;
        return s as unknown as SettingsState;
      },
    }
  )
);

/** Effective language: explicit choice, else what Telegram/browser reports. */
export function resolveLang(s: Pick<SettingsState, "lang" | "detectedLang">): Lang {
  return s.lang === "auto" ? s.detectedLang : s.lang;
}

/** Chart storefront for the UI language when the user has not picked one. */
export const LANG_COUNTRY: Record<Lang, string> = {
  ru: "ru",
  en: "us",
  az: "az",
};
