"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Loader2 } from "lucide-react";
import { fetchLyrics, LrcRecord, LyricLine, parseLrc } from "@/lib/lrclib";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

/**
 * Lyrics sheet — «Текст», like the original. Synced (LRC) lyrics follow the
 * playback position; plain lyrics just scroll. Source label: LRCLIB.
 */
export function LyricsSheet({
  open,
  onClose,
  track,
  progress,
}: {
  open: boolean;
  onClose: () => void;
  track: { title: string; artist: string; duration: number } | null;
  progress: number;
}) {
  const t = useT();
  const [data, setData] = useState<{
    key: string;
    lines: LyricLine[] | null;
    plain: string | null;
    instrumental: boolean;
    source: string | null;
    loading: boolean;
  } | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const lineRefs = useRef<Array<HTMLParagraphElement | null>>([]);

  const reqKey = track ? `${track.artist}|${track.title}|${Math.round(track.duration || 0)}` : "";
  const fresh = data?.key === reqKey && reqKey !== "";

  // keep the latest track in a ref: the full player re-renders on every
  // timeupdate, producing a NEW track object each time — an effect keyed on
  // the object would re-run ~4 times a second, cancelling its own fetches
  // before any of them could land (endless «…» spinner — «текстов нет»)
  const trackRef = useRef(track);
  trackRef.current = track;

  useEffect(() => {
    const track = trackRef.current;
    if (!open || !track || !reqKey) return;
    const key = reqKey;
    let cancelled = false;
    void fetchLyrics(track.artist, track.title, track.duration || undefined)
      .then((rec) => {
        if (cancelled) return;
        const src = (rec as (LrcRecord & { source?: string }) | null)?.source ?? null;
        if (!rec || rec.instrumental) {
          setData({ key, lines: null, plain: null, instrumental: Boolean(rec?.instrumental), source: src, loading: false });
        } else if (rec.syncedLyrics) {
          setData({ key, lines: parseLrc(rec.syncedLyrics), plain: null, instrumental: false, source: src, loading: false });
        } else if (rec.plainLyrics) {
          setData({ key, lines: null, plain: rec.plainLyrics, instrumental: false, source: src, loading: false });
        } else {
          setData({ key, lines: null, plain: null, instrumental: false, source: src, loading: false });
        }
      })
      .catch(() => {
        if (!cancelled) setData({ key, lines: null, plain: null, instrumental: false, source: null, loading: false });
      });
    return () => {
      cancelled = true;
    };
  }, [open, reqKey]);

  const activeIdx = useMemo(() => {
    const lines = fresh ? data?.lines ?? null : null;
    if (!lines?.length) return -1;
    let idx = -1;
    for (let i = 0; i < lines.length; i += 1) {
      if (lines[i].time <= progress) idx = i;
      else break;
    }
    return idx;
  }, [data, fresh, progress]);

  useEffect(() => {
    if (activeIdx < 0 || !data?.lines?.length) return;
    const el = lineRefs.current[activeIdx];
    el?.scrollIntoView({ behavior: "smooth", block: "center" });
  }, [activeIdx, data]);

  const sourceLabel =
    data?.source && data.source !== "lrclib"
      ? `${t("lyrics_source").replace(/LRCLIB.*/i, "").trim()} ${data.source}`.trim()
      : t("lyrics_source");

  if (!open) return null;

  return (
    <div className="absolute inset-0 z-[52] flex flex-col bg-[#0B0B0F]/97 backdrop-blur-xl" role="dialog" aria-label={t("act_lyrics")}>
      <div className="flex items-center justify-between px-5 pb-2 pt-4">
        <div className="min-w-0">
          <p className="truncate text-[15px] font-semibold text-white">{track?.title}</p>
          <p className="truncate text-[12px] text-white/45">{track?.artist}</p>
        </div>
        <button
          type="button"
          aria-label="Закрыть текст"
          onClick={onClose}
          className="rounded-full border border-white/[0.08] bg-white/[0.05] px-3.5 py-1.5 text-[12px] text-white/70"
        >
          Готово
        </button>
      </div>

      <div ref={listRef} className="uplayer-scroll flex-1 overflow-y-auto px-6 pb-10 pt-4">
        {!fresh && (
          <div className="flex items-center justify-center gap-2 py-16 text-[13px] text-white/45">
            <Loader2 className="h-4 w-4 animate-spin" />
            ...
          </div>
        )}

        {fresh && data?.instrumental && (
          <p className="py-16 text-center text-[14px] text-white/50">Инструментальная композиция</p>
        )}

        {fresh && !data?.lines && !data?.plain && !data?.instrumental && (
          <div className="py-16 text-center">
            <p className="text-[14px] text-white/50">{t("lyrics_empty")}</p>
            <p className="mt-1 text-[11.5px] text-white/30">{t("lyrics_source")}</p>
          </div>
        )}

        {fresh && data?.lines && (
          <div className="space-y-3.5 py-6">
            {data.lines.map((l, i) => (
              <p
                key={`${l.time}-${i}`}
                ref={(el) => {
                  lineRefs.current[i] = el;
                }}
                className={cn(
                  "text-[19px] font-semibold leading-snug transition-colors duration-300",
                  i === activeIdx ? "text-white" : i < activeIdx ? "text-white/35" : "text-white/55"
                )}
              >
                {l.text || "·"}
              </p>
            ))}
            <p className="pt-4 text-center text-[11px] text-white/25">{sourceLabel}</p>
          </div>
        )}

        {fresh && data?.plain && (
          <div className="space-y-3 py-6">
            {data.plain.split("\n").map((l, i) => (
              <p key={i} className="text-[16px] leading-relaxed text-white/70">
                {l || "\u00A0"}
              </p>
            ))}
            <p className="pt-4 text-center text-[11px] text-white/25">{sourceLabel}</p>
          </div>
        )}
      </div>
    </div>
  );
}
