"use client";

import { useEffect, useState } from "react";
import { Heart, X } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Ad slot — the monetization infrastructure from the original («Реклама»
 * label + creative served by /api/ads?slot=…). Enabled unless
 * NEXT_PUBLIC_ADS_ENABLED=0. With no real advertiser configured the API
 * returns the project-support banner (kind "donate") rendered as a card;
 * image/frame creatives render as before. Dismiss hides the slot for the
 * current session.
 */

interface AdCreative {
  kind?: "donate" | "image" | "frame";
  frameUrl?: string;
  imageUrl?: string;
  linkUrl?: string;
  title?: string;
  text?: string;
  cta?: string;
}

const DISMISS_KEY = "uplayer-ad-dismiss";

export function AdSlot({
  slot,
  className,
}: {
  slot: "library" | "player" | "search" | "home-feed" | "home-bottom";
  className?: string;
}) {
  const t = useT();
  const [creative, setCreative] = useState<AdCreative | null>(null);
  const [dismissed, setDismissed] = useState(false);

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_ADS_ENABLED === "0") return;
    try {
      if (window.sessionStorage.getItem(`${DISMISS_KEY}:${slot}`)) {
        setDismissed(true);
        return;
      }
    } catch {
      // private mode — ignore
    }
    let cancelled = false;
    void fetch(`/api/ads?slot=${slot}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { creative?: AdCreative } | null) => {
        if (!cancelled && j?.creative) setCreative(j.creative);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [slot]);

  const dismiss = () => {
    setDismissed(true);
    try {
      window.sessionStorage.setItem(`${DISMISS_KEY}:${slot}`, "1");
    } catch {
      // private mode — session-only dismiss still works in memory
    }
  };

  if (!creative || dismissed) return null;

  // project-support banner (no real advertiser configured yet)
  if (creative.kind === "donate") {
    return (
      <div
        className={cn(
          "relative overflow-hidden rounded-xl border border-violet-500/20 bg-gradient-to-br from-violet-500/[0.14] via-blue-500/[0.08] to-transparent",
          className
        )}
        aria-label={t("ad_support_title")}
      >
        <button
          type="button"
          onClick={dismiss}
          aria-label="Скрыть / Приховати"
          className="absolute right-1.5 top-1.5 z-10 rounded-full p-1 text-white/30 transition-colors hover:text-white/70"
        >
          <X className="h-3.5 w-3.5" />
        </button>
        <a href={creative.linkUrl ?? "/donate"} className="block px-3.5 py-3">
          <div className="flex items-center gap-2">
            <span className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-blue-500">
              <Heart className="h-3.5 w-3.5 text-white" fill="currentColor" />
            </span>
            <p className="text-[13px] font-semibold text-white">{creative.title ?? t("ad_support_title")}</p>
          </div>
          <p className="mt-1.5 pr-5 text-[12px] leading-snug text-white/55">{creative.text ?? t("ad_support_text")}</p>
          <span className="mt-2.5 inline-flex h-8 items-center rounded-full bg-white/[0.09] px-4 text-[12.5px] font-semibold text-white transition-colors hover:bg-white/[0.15]">
            {creative.cta ?? t("ad_support_cta")} →
          </span>
        </a>
      </div>
    );
  }

  // real ad creative — labeled «Реклама» as in the original
  return (
    <div className={cn("overflow-hidden rounded-xl border border-white/[0.06] bg-white/[0.03]", className)}>
      <div className="flex items-center justify-between px-2.5 pt-1.5">
        <span className="text-[9.5px] font-semibold uppercase tracking-[0.16em] text-white/30">
          {t("ad_label")}
        </span>
      </div>
      {creative.frameUrl ? (
        <iframe
          src={creative.frameUrl}
          title={t("ad_label")}
          scrolling="no"
          className="h-[90px] w-full border-0"
          sandbox="allow-scripts allow-same-origin allow-popups allow-popups-to-escape-sandbox"
        />
      ) : (
        <a
          href={creative.linkUrl ?? "#"}
          target="_blank"
          rel="noreferrer nofollow sponsored"
          className="block"
        >
          {creative.imageUrl && (
            <img src={creative.imageUrl} alt={t("ad_label")} className="h-[90px] w-full object-cover" />
          )}
          {creative.text && <p className="px-2.5 py-1.5 text-[12px] text-white/60">{creative.text}</p>}
        </a>
      )}
    </div>
  );
}
