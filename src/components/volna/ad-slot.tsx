"use client";

import { useEffect, useState } from "react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Ad slot — the monetization infrastructure from the original («Реклама»
 * label + iframe creative served by /api/ads?slot=…). Disabled until
 * NEXT_PUBLIC_ADS_ENABLED=1; renders nothing otherwise, so the layout is
 * ready for real creatives later.
 */

interface AdCreative {
  frameUrl?: string;
  imageUrl?: string;
  linkUrl?: string;
  text?: string;
}

export function AdSlot({
  slot,
  className,
}: {
  slot: "library" | "player" | "search" | "home-feed" | "home-bottom";
  className?: string;
}) {
  const t = useT();
  const [creative, setCreative] = useState<AdCreative | null>(null);

  useEffect(() => {
    if (process.env.NEXT_PUBLIC_ADS_ENABLED !== "1") return;
    let cancelled = false;
    void fetch(`/api/ads?slot=${slot}`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : null))
      .then((j: { creative?: AdCreative } | null) => {
        if (!cancelled && j?.creative && (j.creative.frameUrl || j.creative.imageUrl)) {
          setCreative(j.creative);
        }
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [slot]);

  if (!creative) return null;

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
