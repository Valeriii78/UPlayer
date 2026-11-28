"use client";

import { Heart, Pause, Play, SkipForward } from "lucide-react";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { Artwork } from "@/components/uplayer/artwork";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

export function MiniPlayer() {
  const current = usePlayer((s) => s.current);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const progress = usePlayer((s) => s.progress);
  const duration = usePlayer((s) => s.duration);
  const toggle = usePlayer((s) => s.toggle);
  const next = usePlayer((s) => s.next);
  const setExpanded = usePlayer((s) => s.setExpanded);

  const liked = useLibrary((s) => (current ? Boolean(s.likeIds[current.id]) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);

  if (!current) return null;

  const pct = duration > 0 ? Math.min(100, (progress / duration) * 100) : 0;

  return (
    <div className="absolute inset-x-0 bottom-[56px] z-30 px-3 pb-2">
      <div className="relative mx-auto max-w-[496px] overflow-hidden rounded-2xl border border-white/[0.08] bg-[#17151F]/95 shadow-[0_-8px_40px_rgba(0,0,0,0.5)] backdrop-blur-xl">
        {/* progress line */}
        <div className="absolute inset-x-0 top-0 h-[2px] bg-white/[0.06]">
          <div
            className="h-full bg-gradient-to-r from-violet-400 to-blue-400 transition-[width] duration-500"
            style={{ width: `${pct}%` }}
          />
        </div>

        <div className="flex items-center gap-3 px-3 py-2.5">
          {/* info → opens full player */}
          <button
            type="button"
            onClick={() => setExpanded(true)}
            aria-label="Открыть плеер"
            className="flex min-w-0 flex-1 items-center gap-3 text-left focus-visible:outline-none"
          >
            <Artwork src={current.artworkSmall} alt="" decorative rounded="rounded-xl" className="h-11 w-11" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-[14px] font-medium leading-tight text-white">{current.title}</p>
              <p className="truncate text-[12px] leading-tight text-white/45">{current.artist}</p>
            </div>
          </button>

          <button
            type="button"
            aria-label={liked ? "Убрать из избранного" : "В избранное"}
            onClick={() => toggleLike(current)}
            className="shrink-0 p-1.5 focus-visible:outline-none"
          >
            <Heart
              className={cn("h-5 w-5 transition-all", liked ? "scale-105 text-violet-400 fill-violet-400" : "text-white/50")}
              fill={liked ? "currentColor" : "none"}
            />
          </button>

          <button
            type="button"
            aria-label={isPlaying ? "Пауза" : "Играть"}
            onClick={() => {
              haptic("light");
              toggle();
            }}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-blue-500 text-white transition-transform active:scale-90"
          >
            {isPlaying ? <Pause className="h-5 w-5" fill="currentColor" /> : <Play className="h-5 w-5 translate-x-[1px]" fill="currentColor" />}
          </button>

          <button
            type="button"
            aria-label="Следующий трек"
            onClick={() => {
              haptic("light");
              next();
            }}
            className="shrink-0 p-1.5 text-white/50 transition-colors hover:text-white focus-visible:outline-none"
          >
            <SkipForward className="h-5 w-5" fill="currentColor" />
          </button>
        </div>
      </div>
    </div>
  );
}
