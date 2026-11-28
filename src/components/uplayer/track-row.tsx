"use client";

import { memo, useState } from "react";
import {
  Archive,
  AudioLines,
  Cloud,
  Disc3,
  Heart,
  MoreHorizontal,
  Pause,
  Play,
  Radio,
  Trash2,
  Youtube,
} from "lucide-react";
import { SOURCE_LABELS, Track, TrackSource } from "@/lib/types";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { formatCount, formatDuration } from "@/lib/format";
import { genreLabel } from "@/lib/audius-client";
import { Artwork } from "@/components/uplayer/artwork";
import { TrackSheet } from "@/components/uplayer/track-sheet";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

interface TrackRowProps {
  track: Track;
  queue?: Track[];
  rank?: number;
  highlight?: boolean;
  /** when set, a remove button is shown (playlist detail view) */
  onRemove?: () => void;
}

/** Compact source badge under non-Audius tracks — as in the original bot. */
const SOURCE_BADGES: Record<Exclude<TrackSource, "audius">, { icon: typeof Archive; label: string }> = {
  archive: { icon: Archive, label: SOURCE_LABELS.archive },
  radio: { icon: Radio, label: SOURCE_LABELS.radio },
  jamendo: { icon: AudioLines, label: SOURCE_LABELS.jamendo },
  soundcloud: { icon: Cloud, label: SOURCE_LABELS.soundcloud },
  deezer: { icon: Disc3, label: SOURCE_LABELS.deezer },
  youtube: { icon: Youtube, label: SOURCE_LABELS.youtube },
  itunes: { icon: Disc3, label: SOURCE_LABELS.itunes },
};

function TrackRowImpl({ track, queue, rank, highlight = false, onRemove }: TrackRowProps) {
  const current = usePlayer((s) => s.current);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const playTrack = usePlayer((s) => s.playTrack);
  const toggle = usePlayer((s) => s.toggle);

  const liked = useLibrary((s) => Boolean(s.likeIds[track.id]));
  const toggleLike = useLibrary((s) => s.toggleLike);

  const [sheetOpen, setSheetOpen] = useState(false);

  const isCurrent = current?.id === track.id;
  const playing = isCurrent && isPlaying;

  const handlePlay = () => {
    if (isCurrent) {
      toggle();
    } else {
      playTrack(track, queue);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-label={`Играть ${track.title} — ${track.artist}`}
      onClick={handlePlay}
      onKeyDown={(e) => {
        if (e.key === "Enter" || e.key === " ") {
          e.preventDefault();
          handlePlay();
        }
      }}
      className={cn(
        "group flex w-full items-center gap-3 rounded-2xl px-3 py-2.5 text-left transition-colors cursor-pointer",
        "hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500/60",
        isCurrent && "bg-white/[0.07]"
      )}
    >
      {rank !== undefined && (
        <span
          className={cn(
            "w-6 shrink-0 text-center font-display text-sm tabular-nums",
            highlight ? "text-transparent bg-clip-text bg-gradient-to-r from-violet-400 to-blue-400" : "text-white/30"
          )}
        >
          {rank}
        </span>
      )}

      <div className="relative shrink-0">
        <Artwork src={track.artworkSmall} alt="" decorative rounded="rounded-xl" className="h-12 w-12" />
        <div
          className={cn(
            "absolute inset-0 flex items-center justify-center rounded-xl bg-black/50 transition-opacity",
            playing ? "opacity-100" : "opacity-0 group-hover:opacity-100"
          )}
        >
          {playing ? (
            <Pause className="h-5 w-5 text-white" fill="currentColor" />
          ) : (
            <Play className="h-5 w-5 text-white translate-x-[1px]" fill="currentColor" />
          )}
        </div>
      </div>

      <div className="min-w-0 flex-1">
        <p
          className={cn(
            "truncate text-[15px] font-medium leading-tight",
            isCurrent ? "text-violet-300" : "text-white"
          )}
        >
          {track.title}
        </p>
        <p className="truncate text-[13px] leading-tight text-white/45 mt-0.5">
          {track.artist}
          {track.genre && !track.live ? ` · ${genreLabel(track.genre)}` : ""}
        </p>
        {/* optional album · year — only when the catalog really has an album;
            never the uploader's nickname, never the upload date */}
        {track.album && (
          <p className="truncate text-[12px] leading-tight text-white/35 mt-0.5">
            {track.album}
            {track.releaseDate?.slice(0, 4) ? ` · ${track.releaseDate.slice(0, 4)}` : ""}
          </p>
        )}
        {(track.source !== "audius" || track.previewOnly) && (
          <div className="mt-1 flex flex-wrap items-center gap-1">
            {track.source !== "audius" && (() => {
              // persisted library data can carry source values from older
              // builds ("web", …) that are not in SOURCE_BADGES — never crash,
              // fall back to the generic label instead
              const known = SOURCE_BADGES[track.source as keyof typeof SOURCE_BADGES];
              const badge =
                known ??
                {
                  icon: AudioLines,
                  label:
                    (SOURCE_LABELS as Record<string, string>)[track.source] ?? track.source,
                };
              return (
                <span className="inline-flex items-center gap-1 rounded-full bg-white/[0.06] px-1.5 py-[1px] text-[9.5px] font-semibold uppercase tracking-wider text-white/40">
                  <badge.icon className="h-2.5 w-2.5" />
                  {badge.label}
                </span>
              );
            })()}
            {/* NOTE: no static "превью 30 с" chip — catalog previews are
                upgraded to full tracks at play time; the player shows an
                honest preview tag only when the fallback really happens */}
          </div>
        )}
      </div>

      <button
        type="button"
        aria-label={liked ? "Убрать из избранного" : "В избранное"}
        onClick={(e) => {
          e.stopPropagation();
          haptic("light");
          toggleLike(track);
        }}
        className="shrink-0 p-2 text-white/35 transition-colors hover:text-white/70 focus-visible:outline-none"
      >
        <Heart
          className={cn(
            "h-[18px] w-[18px] transition-all",
            liked ? "text-violet-400 fill-violet-400 scale-110" : ""
          )}
          fill={liked ? "currentColor" : "none"}
        />
      </button>

      {onRemove && (
        <button
          type="button"
          aria-label="Убрать из плейлиста"
          onClick={(e) => {
            e.stopPropagation();
            haptic("light");
            onRemove();
          }}
          className="shrink-0 p-2 text-white/30 transition-colors hover:text-red-400 focus-visible:outline-none"
        >
          <Trash2 className="h-[18px] w-[18px]" />
        </button>
      )}

      <button
        type="button"
        aria-label="Действия с треком"
        onClick={(e) => {
          e.stopPropagation();
          haptic("light");
          setSheetOpen(true);
        }}
        className="shrink-0 p-2 -mr-1 text-white/30 transition-colors hover:text-white/80 focus-visible:outline-none"
      >
        <MoreHorizontal className="h-[18px] w-[18px]" />
      </button>

      <div className="hidden sm:flex shrink-0 w-14 flex-col items-end text-[11px] text-white/30 tabular-nums">
        <span>{track.live ? "LIVE" : formatDuration(track.duration)}</span>
        <span>{formatCount(track.playCount)} ▶</span>
      </div>
      <span className="sm:hidden shrink-0 text-[11px] text-white/30 tabular-nums w-10 text-right">
        {track.live ? "LIVE" : formatDuration(track.duration)}
      </span>

      <TrackSheet track={track} queue={queue} open={sheetOpen} onClose={() => setSheetOpen(false)} />
    </div>
  );
}

export const TrackRow = memo(TrackRowImpl);
