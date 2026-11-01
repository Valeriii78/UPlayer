"use client";

import { create } from "zustand";
import { persist } from "zustand/middleware";

export type Lang = "ru" | "en" | "az" | "uk" | "de" | "fr" | "es" | "it" | "tr";

/** Every language code the UI ships a dictionary for. */
export const LANGS: Lang[] = ["ru", "en", "az", "uk", "de", "fr", "es", "it", "tr"];

const LANG_SET = new Set<string>(LANGS);

/** Languages that gracefully fall back to the Russian UI when no exact
 *  dictionary exists (CIS region); everything else falls back to English. */
const RU_FALLBACK = new Set(["ru", "uk", "be", "kk", "uz", "ky", "az", "hy", "ka", "tg", "tk", "mo", "ab", "os", "tt", "ba", "cv", "sah"]);

/** Map a raw Telegram / navigator language code ("uk-UA", "fr", "pt-BR"…)
 *  to a supported UI language. Unknown codes: CIS → ru, rest → en. */
export function normalizeLang(raw: string | null | undefined): Lang {
  if (!raw) return "ru";
  const base = raw.toLowerCase().split("-")[0];
  if (LANG_SET.has(base)) return base as Lang;
  return RU_FALLBACK.has(base) ? "ru" : "en";
}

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
        // Defensive: always return a complete data state, never throw.
        try {
          const s = ((persisted ?? {}) as Record<string, unknown>);
          return {
            lang: s.lang === "auto" || (typeof s.lang === "string" && LANG_SET.has(s.lang)) ? s.lang : "auto",
            detectedLang: typeof s.detectedLang === "string" && LANG_SET.has(s.detectedLang) ? s.detectedLang : "ru",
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

/** Chart storefront for the UI language when the user has not picked one.
 *  The country follows the Telegram language: French UI → France charts,
 *  Ukrainian UI → Ukraine charts, and so on. */
export const LANG_COUNTRY: Record<Lang, string> = {
  ru: "ru",
  en: "us",
  az: "az",
  uk: "ua",
  de: "de",
  fr: "fr",
  es: "es",
  it: "it",
  tr: "tr",
};
