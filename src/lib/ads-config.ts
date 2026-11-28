/**
 * Ad placements config — the monetization inventory of the app.
 *
 * Until a real advertiser/network is connected, the slots carry the project's
 * own «support the project» creative (see the /donate page). To sell a
 * placement later, add an entry to REAL_CREATIVES below (kind "image" or
 * "frame") — it takes priority over the donate fallback.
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

/* Real creatives per slot — rotation is day-based: index = day % list.length.
 * The house creative is the project's own self-promo banner (black + #EED202,
 * Russian copy, /public/ads/u-player-house.html). Replace it with an
 * advertiser entry when a real campaign is sold — it wins over the fallback. */
const HOUSE_AD: AdCreative = {
  kind: "frame",
  frameUrl: "/ads/u-player-house.html",
  title: "U-Player — Твоя музыка. Твой поток.",
  linkUrl: "https://github.com/Valeriii78/UPlayer",
};

const REAL_CREATIVES: Partial<Record<AdSlotName, AdCreative[]>> = {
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
 * Creative for a slot: a real ad when configured, else the support banner.
 * Donate texts live in the i18n dictionaries (ad_support_*) so the card
 * always speaks the app language — the API only ships the kind + link.
 */
export function creativeForSlot(slot: AdSlotName, lang: AdLang, now = Date.now()): AdCreative | null {
  const real = REAL_CREATIVES[slot];
  if (real && real.length > 0) {
    return real[Math.floor(now / 86_400_000) % real.length];
  }
  if (!DONATE_SLOTS.has(slot)) return null;
  void lang; // used by future server-side creatives
  return {
    kind: "donate",
    linkUrl: "/donate",
  };
}
