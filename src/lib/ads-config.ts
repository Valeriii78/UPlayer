import { readFileSync, statSync } from "fs";
import path from "path";

/**
 * Ad placements config — the monetization inventory of the app.
 *
 * The editable source of truth is /ads.config.json in the repo root: the
 * admin panel (/admin) commits changes to it through the GitHub API, Vercel
 * rebuilds, and the new creatives go live — no code edits needed. Static
 * constants below are only the emergency fallback for a deployment without
 * the config file.
 *
 * Rotation: among the ENABLED creatives of a slot, index = day % length.
 *
 * Client gate: slots render unless NEXT_PUBLIC_ADS_ENABLED is exactly "0".
 */

export type AdSlotName = "library" | "player" | "search" | "home-feed" | "home-bottom";

export type AdLang = "ru" | "uk" | "en";

export interface AdCreative {
  kind: "donate" | "image" | "frame";
  title?: string;
  text?: string;
  cta?: string;
  linkUrl?: string;
  imageUrl?: string;
  frameUrl?: string;
}

export interface SupportTexts {
  title?: string;
  text?: string;
  cta?: string;
}

export interface AdsConfig {
  slots: Partial<Record<AdSlotName, (AdCreative & { enabled?: boolean })[]>>;
  support: {
    enabled?: boolean;
    linkUrl?: string;
    texts?: Partial<Record<AdLang, SupportTexts>>;
  };
}

export const ADS_SLOTS: readonly AdSlotName[] = [
  "library",
  "player",
  "search",
  "home-feed",
  "home-bottom",
];

/* ---------------- runtime config (repo file /admin edits) ---------------- */

let runtimeCache: { config: AdsConfig | null; mtime: number } | null = null;

function runtimeCandidates(): string[] {
  return [
    path.join(process.cwd(), "ads.config.json"),
    path.join(process.cwd(), "..", "ads.config.json"), // standalone cwd
  ];
}

/** Reads /ads.config.json; cached by file mtime so admin commits (git pull
 *  locally / rebuild on Vercel) pick up instantly without a restart. */
function loadRuntimeConfig(): AdsConfig | null {
  try {
    const file = runtimeCandidates().find((p) => {
      try {
        return statSync(p).isFile();
      } catch {
        return false;
      }
    });
    if (!file) return runtimeCache?.config ?? null;
    const mtime = statSync(file).mtimeMs;
    if (runtimeCache && runtimeCache.mtime === mtime) return runtimeCache.config;
    const parsed = JSON.parse(readFileSync(file, "utf8")) as AdsConfig;
    const config = parsed && typeof parsed === "object" ? parsed : { slots: {}, support: {} };
    runtimeCache = { config, mtime };
    return config;
  } catch {
    return runtimeCache?.config ?? null;
  }
}

/* ---------------- static emergency fallback ---------------- */

const HOUSE_AD: AdCreative & { enabled?: boolean } = {
  kind: "frame",
  frameUrl: "/ads/u-player-house.html",
  title: "U-Player — Твоя музыка. Твой поток.",
  linkUrl: "https://github.com/Valeriii78/UPlayer",
};

const FALLBACK_SLOTS: Partial<Record<AdSlotName, (AdCreative & { enabled?: boolean })[]>> = {
  "home-feed": [HOUSE_AD],
  "home-bottom": [HOUSE_AD],
  player: [HOUSE_AD],
};

/** Slots that fall back to the project-support banner. */
const DONATE_SLOTS: ReadonlySet<AdSlotName> = new Set(["home-feed", "home-bottom", "player"]);

export function normalizeLang(value: string | null): AdLang {
  const v = (value ?? "").toLowerCase();
  if (v.startsWith("uk")) return "uk";
  if (v.startsWith("ru")) return "ru";
  return "en";
}

/**
 * Creative for a slot: an enabled creative from /ads.config.json (day-based
 * rotation), else the support banner with the admin's overrides, else null.
 */
export function creativeForSlot(slot: AdSlotName, lang: AdLang, now = Date.now()): AdCreative | null {
  const cfg = loadRuntimeConfig();
  const list = (cfg?.slots?.[slot] ?? FALLBACK_SLOTS[slot] ?? []).filter((c) => c.enabled !== false);
  if (list.length > 0) {
    const hit = list[Math.floor(now / 86_400_000) % list.length];
    return {
      kind: hit.kind,
      title: hit.title,
      text: hit.text,
      cta: hit.cta,
      linkUrl: hit.linkUrl,
      imageUrl: hit.imageUrl,
      frameUrl: hit.frameUrl,
    };
  }
  // support banner — admin can disable it or override texts per language
  if (!DONATE_SLOTS.has(slot)) return null;
  const support = cfg?.support;
  if (support && support.enabled === false) return null;
  const texts = support?.texts?.[lang];
  return {
    kind: "donate",
    linkUrl: support?.linkUrl || "/donate",
    title: texts?.title || undefined,
    text: texts?.text || undefined,
    cta: texts?.cta || undefined,
  };
}

/** Raw config for the admin panel (unfiltered). */
export function currentAdsConfig(): AdsConfig {
  return loadRuntimeConfig() ?? { slots: {}, support: { enabled: true, linkUrl: "/donate", texts: {} } };
}
