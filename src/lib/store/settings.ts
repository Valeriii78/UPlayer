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
        // v1 stored a "theme" choice; the light theme produced unreadable
        // contrast, so the app is a single dark theme now — drop the key.
        // Defensive: always return a complete data state, never throw.
        try {
          const s = ((persisted ?? {}) as Record<string, unknown>);
          return {
            lang: s.lang === "en" || s.lang === "az" || s.lang === "ru" ? s.lang : "auto",
            detectedLang: s.detectedLang === "en" || s.detectedLang === "az" ? s.detectedLang : "ru",
            chartCountry: typeof s.chartCountry === "string" ? s.chartCountry : "auto",
            autoplay: s.autoplay !== false,
            hidePreviews: s.hidePreviews === true,
          } as SettingsState;
        } catch {
          return { lang: "auto", detectedLang: "ru", chartCountry: "auto", autoplay: true, hidePreviews: false } as SettingsState;
        }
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
