"use client";

import { AnimatePresence, motion } from "framer-motion";
import {
  ChevronDown,
  Heart,
  Pause,
  Play,
  Repeat,
  Shuffle,
  SkipBack,
  SkipForward,
  Volume2,
} from "lucide-react";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { formatDuration } from "@/lib/format";
import { genreLabel } from "@/lib/audius-client";
import { Artwork } from "@/components/volna/artwork";
import { Slider } from "@/components/ui/slider";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

export function FullPlayer() {
  const expanded = usePlayer((s) => s.expanded);
  const setExpanded = usePlayer((s) => s.setExpanded);
  const current = usePlayer((s) => s.current);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const progress = usePlayer((s) => s.progress);
  const duration = usePlayer((s) => s.duration);
  const volume = usePlayer((s) => s.volume);
  const repeat = usePlayer((s) => s.repeat);
  const shuffle = usePlayer((s) => s.shuffle);
  const toggle = usePlayer((s) => s.toggle);
  const next = usePlayer((s) => s.next);
  const prev = usePlayer((s) => s.prev);
  const seek = usePlayer((s) => s.seek);
  const setVolume = usePlayer((s) => s.setVolume);
  const toggleRepeat = usePlayer((s) => s.toggleRepeat);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);

  const liked = useLibrary((s) => (current ? Boolean(s.likeIds[current.id]) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);

  const pct = duration > 0 ? (progress / duration) * 100 : 0;

  return (
    <AnimatePresence>
      {expanded && current && (
        <motion.div
          key="full-player"
          role="dialog"
          aria-label="Полноэкранный плеер"
          initial={{ y: "100%" }}
          animate={{ y: 0 }}
          exit={{ y: "100%" }}
          transition={{ type: "spring", damping: 30, stiffness: 300 }}
          className="absolute inset-0 z-40 flex flex-col overflow-hidden bg-[#0B0B0F]"
        >
          {/* ambient artwork glow */}
          <div aria-hidden className="pointer-events-none absolute inset-0">
            {current.artworkLarge && (
              <img
                src={current.artworkLarge}
                alt=""
                className="h-full w-full scale-125 object-cover opacity-25 blur-3xl"
              />
            )}
            <div className="absolute inset-0 bg-gradient-to-b from-[#0B0B0F]/40 via-[#0B0B0F]/80 to-[#0B0B0F]" />
          </div>

          <div className="relative flex flex-1 flex-col px-6 pb-[max(24px,env(safe-area-inset-bottom))] pt-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="Свернуть плеер"
                onClick={() => setExpanded(false)}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-white/70 transition-colors hover:text-white"
              >
                <ChevronDown className="h-6 w-6" />
              </button>
              <p className="max-w-[45%] truncate text-[11px] font-semibold uppercase tracking-[0.2em] text-white/35">
                Волна · сейчас играет
              </p>
              {current.genre ? (
                <span className="max-w-[120px] truncate rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-medium text-white/60">
                  {genreLabel(current.genre)}
                </span>
              ) : (
                <span className="w-10" />
              )}
            </div>

            <div className="mt-8 flex flex-1 flex-col justify-center">
              <motion.div
                animate={{ scale: isPlaying ? 1 : 0.96 }}
                transition={{ type: "spring", damping: 20, stiffness: 200 }}
                className="relative mx-auto w-full max-w-[300px]"
              >
                <div
                  aria-hidden
                  className={cn(
                    "absolute -inset-6 rounded-[40px] bg-gradient-to-br from-violet-600/25 to-blue-600/25 blur-2xl transition-opacity duration-700",
                    isPlaying ? "opacity-100" : "opacity-30"
                  )}
                />
                <Artwork
                  src={current.artworkLarge ?? current.artworkSmall}
                  alt={current.title}
                  rounded="rounded-[24px]"
                  className="relative aspect-square w-full border border-white/[0.1] shadow-2xl"
                />
              </motion.div>

              <div className="mt-8 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="font-display truncate text-[22px] font-bold leading-tight text-white">
                    {current.title}
                  </h2>
                  <p className="mt-1 truncate text-[15px] text-white/50">{current.artist}</p>
                </div>
                <button
                  type="button"
                  aria-label={liked ? "Убрать из избранного" : "В избранное"}
                  onClick={() => toggleLike(current)}
                  className="shrink-0 p-2"
                >
                  <Heart
                    className={cn("h-7 w-7 transition-all", liked && "scale-110 text-violet-400 fill-violet-400")}
                    fill={liked ? "currentColor" : "none"}
                    strokeWidth={1.6}
                  />
                </button>
              </div>

              {/* seek */}
              <div className="mt-6">
                <Slider
                  value={[Math.min(progress, duration || 0)]}
                  max={duration || current.duration || 1}
                  step={1}
                  onValueChange={([v]) => seek(v)}
                  aria-label="Перемотка"
                  className="[&_[data-slot=slider-range]]:bg-gradient-to-r [&_[data-slot=slider-range]]:from-violet-400 [&_[data-slot=slider-range]]:to-blue-400"
                />
                <div className="mt-2 flex justify-between text-[12px] tabular-nums text-white/40">
                  <span>{formatDuration(progress)}</span>
                  <span>-{formatDuration(Math.max(0, (duration || current.duration) - progress))}</span>
                </div>
              </div>

              {/* controls */}
              <div className="mt-6 flex items-center justify-between">
                <button
                  type="button"
                  aria-label="Перемешать"
                  onClick={() => {
                    haptic("light");
                    toggleShuffle();
                  }}
                  className={cn("p-2 transition-colors", shuffle ? "text-violet-400" : "text-white/45 hover:text-white/80")}
                >
                  <Shuffle className="h-[22px] w-[22px]" />
                </button>

                <button
                  type="button"
                  aria-label="Предыдущий"
                  onClick={() => {
                    haptic("light");
                    prev();
                  }}
                  className="p-2 text-white/85 transition-transform active:scale-90"
                >
                  <SkipBack className="h-8 w-8" fill="currentColor" />
                </button>

                <button
                  type="button"
                  aria-label={isPlaying ? "Пауза" : "Играть"}
                  onClick={() => {
                    haptic("medium");
                    toggle();
                  }}
                  className="flex h-[76px] w-[76px] items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-blue-500 text-white shadow-[0_16px_40px_-8px_rgba(109,90,230,0.7)] transition-transform active:scale-95"
                >
                  {isPlaying ? (
                    <Pause className="h-9 w-9" fill="currentColor" />
                  ) : (
                    <Play className="h-9 w-9 translate-x-[2px]" fill="currentColor" />
                  )}
                </button>

                <button
                  type="button"
                  aria-label="Следующий"
                  onClick={() => {
                    haptic("light");
                    next();
                  }}
                  className="p-2 text-white/85 transition-transform active:scale-90"
                >
                  <SkipForward className="h-8 w-8" fill="currentColor" />
                </button>

                <button
                  type="button"
                  aria-label="Повтор"
                  onClick={() => {
                    haptic("light");
                    toggleRepeat();
                  }}
                  className={cn("p-2 transition-colors", repeat ? "text-violet-400" : "text-white/45 hover:text-white/80")}
                >
                  <Repeat className="h-[22px] w-[22px]" />
                </button>
              </div>

              {/* volume (desktop / wide screens) */}
              <div className="mt-8 hidden items-center gap-3 sm:flex">
                <Volume2 className="h-4 w-4 shrink-0 text-white/40" />
                <Slider
                  value={[Math.round(volume * 100)]}
                  max={100}
                  step={1}
                  onValueChange={([v]) => setVolume(v / 100)}
                  aria-label="Громкость"
                />
              </div>
            </div>
          </div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
