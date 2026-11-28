"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { Loader2, Music4, X } from "lucide-react";
import { Track } from "@/lib/types";
import { findOtherVersions } from "@/lib/versions";
import { TrackRow } from "@/components/uplayer/track-row";
import { useT } from "@/lib/i18n";

/**
 * «Другие версии» — the original player's sheet: the same song in other
 * performances (covers, live versions, other catalogs). Shared by the track
 * actions sheet and the full player.
 */
export function VersionsSheet({
  open,
  onClose,
  seed,
}: {
  open: boolean;
  onClose: () => void;
  seed: Track | null;
}) {
  const t = useT();
  const [loading, setLoading] = useState(false);
  const [versions, setVersions] = useState<Track[]>([]);

  useEffect(() => {
    if (!open || !seed) return;
    setLoading(true);
    setVersions([]);
    let cancelled = false;
    findOtherVersions(seed, 14)
      .then((v) => {
        if (!cancelled) setVersions(v);
      })
      .catch(() => undefined)
      .finally(() => {
        if (!cancelled) setLoading(false);
      });
    return () => {
      cancelled = true;
    };
  }, [open, seed]);

  if (!seed) return null;

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            key="versions-backdrop"
            type="button"
            aria-label="Закрыть"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[62] cursor-default bg-black/60 backdrop-blur-sm"
          />
          <motion.div
            key="versions-sheet"
            role="dialog"
            aria-label={t("act_versions")}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 320 }}
            className="fixed inset-x-0 bottom-0 z-[63] mx-auto max-w-[520px] rounded-t-3xl border-t border-white/[0.08] bg-[#15131C] pb-[max(14px,env(safe-area-inset-bottom))]"
          >
            <div className="flex items-start gap-3 px-5 pb-2 pt-4">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-violet-300">
                <Music4 className="h-[18px] w-[18px]" />
              </span>
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px] font-semibold text-white">{t("act_versions")}</p>
                <p className="truncate text-[12.5px] text-white/45">
                  {seed.title} — {seed.artist}
                </p>
              </div>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={onClose}
                className="rounded-full bg-white/[0.06] p-2 text-white/60 transition-colors hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="uplayer-scroll max-h-[52vh] overflow-y-auto px-2 pb-2">
              {loading ? (
                <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-white/50">
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {t("versions_loading")}
                </div>
              ) : versions.length > 0 ? (
                <>
                  {versions.map((v) => (
                    <TrackRow key={v.id} track={v} queue={versions} />
                  ))}
                </>
              ) : (
                <p className="px-6 py-10 text-center text-[13px] text-white/45">{t("versions_none")}</p>
              )}
            </div>
          </motion.div>
        </>
      )}
    </AnimatePresence>
  );
}
