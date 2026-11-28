"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion, Reorder, useDragControls } from "framer-motion";
import {
  ChevronDown,
  ChevronLeft,
  Download,
  GripVertical,
  Heart,
  ListMusic,
  Loader2,
  Music4,
  Pause,
  Play,
  Repeat,
  Share2,
  Shuffle,
  SkipBack,
  SkipForward,
  Sparkles,
  Timer as TimerIcon,
  User,
  Users,
  Volume2,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { Track } from "@/lib/types";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { useArtistView } from "@/lib/store/artist-view";
import { startArtistRadio, startSimilarMix } from "@/lib/mix";
import { formatDuration } from "@/lib/format";
import { genreLabel } from "@/lib/audius-client";
import { offlineHas, offlineRemove, offlineSave } from "@/lib/offline-store";
import { Artwork } from "@/components/uplayer/artwork";
import { TimerCard } from "@/components/uplayer/timer-card";
import { LyricsSheet } from "@/components/uplayer/lyrics-sheet";
import { VersionsSheet } from "@/components/uplayer/versions-sheet";
import { AdSlot } from "@/components/uplayer/ad-slot";
import { useT } from "@/lib/i18n";
import { Slider } from "@/components/ui/slider";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

export function FullPlayer() {
  const expanded = usePlayer((s) => s.expanded);
  const setExpanded = usePlayer((s) => s.setExpanded);
  const current = usePlayer((s) => s.current);
  const queue = usePlayer((s) => s.queue);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const progress = usePlayer((s) => s.progress);
  const duration = usePlayer((s) => s.duration);
  const volume = usePlayer((s) => s.volume);
  const repeat = usePlayer((s) => s.repeat);
  const shuffle = usePlayer((s) => s.shuffle);
  const fullPreparing = usePlayer((s) => s.fullPreparing);
  const fullReady = usePlayer((s) => s.fullReady);
  const toggle = usePlayer((s) => s.toggle);
  const next = usePlayer((s) => s.next);
  const prev = usePlayer((s) => s.prev);
  const seek = usePlayer((s) => s.seek);
  const setVolume = usePlayer((s) => s.setVolume);
  const toggleRepeat = usePlayer((s) => s.toggleRepeat);
  const toggleShuffle = usePlayer((s) => s.toggleShuffle);
  const reorderQueue = usePlayer((s) => s.reorderQueue);
  const playQueueAt = usePlayer((s) => s.playQueueAt);

  const liked = useLibrary((s) => (current ? Boolean(s.likeIds[current.id]) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);

  const [queueOpen, setQueueOpen] = useState(false);
  const [timerOpen, setTimerOpen] = useState(false);
  const [lyricsOpen, setLyricsOpen] = useState(false);
  const [versionsOpen, setVersionsOpen] = useState(false);
  const [savedOffline, setSavedOffline] = useState(false);
  const [savingOffline, setSavingOffline] = useState(false);
  const [mixBusy, setMixBusy] = useState<"radio" | "similar" | null>(null);
  const t = useT();

  const setRoomOpen = usePlayer((s) => s.setRoomOpen);
  const registerMix = useLibrary((s) => s.registerMix);

  const isRadio = current?.source === "radio";
  // author radio works for EVERY music source now — the mix pipeline has a
  // Deezer branch plus the unified multi-source catalog fallback, so Deezer
  // seeds get their radio too (the pill used to be hidden for them)
  const hasAuthorRadio = !isRadio;

  // offline save availability: direct-URL sources only (no HLS, no iframe)
  const offlineCapable = Boolean(
    current &&
      current.streamUrl &&
      !current.live &&
      current.source !== "youtube" &&
      current.source !== "soundcloud" &&
      current.source !== "radio"
  );

  useEffect(() => {
    if (!current) return;
    let cancelled = false;
    void offlineHas(current.id).then((ok) => !cancelled && setSavedOffline(ok));
    return () => {
      cancelled = true;
    };
  }, [current]);

  const toggleOffline = async () => {
    if (!current) return;
    haptic("light");
    if (savedOffline) {
      try {
        await offlineRemove(current.id);
        setSavedOffline(false);
        toast.success(t("offline_removed"));
      } catch {
        toast.error(t("import_failed"));
      }
      return;
    }
    if (!offlineCapable) {
      toast.info(t("offline_unavailable"));
      return;
    }
    setSavingOffline(true);
    try {
      await offlineSave(current);
      setSavedOffline(true);
      toast.success(t("offline_saved"));
    } catch {
      toast.error(t("offline_unavailable"));
    } finally {
      setSavingOffline(false);
    }
  };

  const pct = duration > 0 ? (progress / duration) * 100 : 0;

  /** Tap the artist name → the artist card (as in the original). Opens
   *  INSTANTLY by name — the sheet itself resolves the Deezer profile (photo,
   *  fans) and falls back to name-based search when Deezer is unreachable,
   *  so the card never fails with «Исполнитель не найден». */
  const openArtistCard = () => {
    if (!current?.artist) return;
    haptic("light");
    useArtistView.getState().open({
      // a Deezer track carries the numeric artist id — pass it straight away
      id: current.source === "deezer" ? current.artistId || "" : "",
      name: current.artist,
      picture: current.source === "deezer" ? current.artworkLarge || null : null,
      fans: 0,
    });
  };

  const shareCurrent = async () => {
    if (!current) return;
    const url = current.permalink ?? (typeof window !== "undefined" ? window.location.origin : "");
    const text = `${current.title} — ${current.artist} · ${t("share_text")}`;
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: current.title, text, url });
        return;
      }
    } catch {
      return; // canceled
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast.success(t("share_copied"));
    } catch {
      // clipboard unavailable
    }
  };

  const launchRadio = async () => {
    if (!current || mixBusy) return;
    haptic("light");
    setMixBusy("radio");
    try {
      const ok = await startArtistRadio(current);
      registerMix();
      if (ok) {
        toast.success(`${t("mix_radio_toast")}: ${current.artist}`, { description: t("mix_radio_desc") });
      } else {
        toast.error(t("mix_radio_empty"));
      }
    } catch {
      toast.error(t("mix_fail"));
    } finally {
      setMixBusy(null);
    }
  };

  const launchSimilar = async () => {
    if (!current || mixBusy) return;
    haptic("light");
    setMixBusy("similar");
    try {
      const ok = await startSimilarMix(current);
      registerMix();
      if (ok) {
        toast.success(t("mix_similar_toast"), {
          description: isRadio ? t("mix_similar_desc_keep") : t("mix_similar_desc_next"),
        });
      } else {
        toast.error(isRadio ? t("mix_fail_radio") : t("mix_fail_tracks"));
      }
    } catch {
      toast.error(t("mix_fail"));
    } finally {
      setMixBusy(null);
    }
  };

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

          <div className="relative flex flex-1 flex-col px-6 pb-[max(20px,env(safe-area-inset-bottom))] pt-4">
            <div className="flex items-center justify-between">
              <button
                type="button"
                aria-label="Свернуть плеер"
                onClick={() => setExpanded(false)}
                className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-white/70 transition-colors hover:text-white"
              >
                <ChevronDown className="h-6 w-6" />
              </button>
              {/* «ИГРАЕТ» / «ПАУЗА» — as in the original */}
              <div className="flex items-center gap-2" aria-live="polite">
                {isPlaying && (
                  <span className="relative flex h-1.5 w-1.5">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-75" />
                    <span className="relative inline-flex h-1.5 w-1.5 rounded-full bg-emerald-400" />
                  </span>
                )}
                <span className="text-[11px] font-semibold uppercase tracking-[0.2em] text-white/45">
                  {isRadio ? "Поток · эфир" : isPlaying ? t("player_playing") : "Пауза"}
                </span>
              </div>
              <button
                type="button"
                aria-label={t("act_queue")}
                onClick={() => {
                  haptic("light");
                  setQueueOpen(true);
                }}
                className="flex h-10 items-center gap-1.5 rounded-full bg-white/[0.06] px-3.5 text-[12.5px] font-medium text-white/80 transition-colors hover:bg-white/[0.1]"
              >
                <ListMusic className="h-4 w-4" />
                {t("act_queue")}
              </button>
            </div>

            <div className="uplayer-scroll mt-4 flex flex-1 flex-col overflow-y-auto sm:justify-center">
              <motion.div
                animate={{ scale: isPlaying ? 1 : 0.96 }}
                transition={{ type: "spring", damping: 20, stiffness: 200 }}
                className="relative mx-auto w-full max-w-[min(64vw,270px)]"
              >
                <div
                  aria-hidden
                  className={cn(
                    "absolute -inset-5 rounded-[36px] bg-gradient-to-br from-violet-600/25 to-blue-600/25 blur-2xl transition-opacity duration-700",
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

              <div className="mt-5 flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <h2 className="font-display truncate text-[21px] font-bold leading-tight text-white">
                    {current.title}
                  </h2>
                  <p className="mt-1 truncate text-[15px] text-white/50">
                    <button
                      type="button"
                      onClick={() => void openArtistCard()}
                      className="transition-colors hover:text-white/80"
                    >
                      {current.artist}
                    </button>
                  </p>
                  {/* honest marker: only when the 30s preview is REALLY playing
                      (full-track resolution failed for this song) */}
                  {fullPreparing && (
                    <span className="mt-1.5 inline-flex items-center gap-1.5 rounded-full bg-violet-500/15 px-2 py-[2px] text-[10px] font-semibold uppercase tracking-wider text-violet-300">
                      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-violet-400" />
                      {t("full_pending")}
                    </span>
                  )}
                  {current.previewOnly && !fullPreparing && !fullReady && (
                    <span className="mt-1.5 inline-flex items-center rounded-full bg-white/[0.06] px-2 py-[2px] text-[10px] font-semibold uppercase tracking-wider text-white/40">
                      {t("preview_badge")}
                    </span>
                  )}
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

              {/* seek — hidden for live radio, replaced by a LIVE indicator */}
              {isRadio ? (
                <div
                  aria-label="Прямой эфир"
                  className="mt-5 flex items-center justify-center gap-2.5 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-3 py-3"
                >
                  <span className="relative flex h-2 w-2">
                    <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-red-500 opacity-75" />
                    <span className="relative inline-flex h-2 w-2 rounded-full bg-red-500" />
                  </span>
                  <span className="text-[12px] font-semibold uppercase tracking-[0.18em] text-white/55">
                    {t("live_now")}
                  </span>
                </div>
              ) : (
                <div className="mt-5">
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
              )}

              {/* controls */}
              <div className="mt-5 flex items-center justify-between">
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
                  className="flex h-[70px] w-[70px] items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-blue-500 text-white shadow-[0_16px_40px_-8px_rgba(109,90,230,0.7)] transition-transform active:scale-95"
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
              <div className="mt-6 hidden items-center gap-3 sm:flex">
                <Volume2 className="h-4 w-4 shrink-0 text-white/40" />
                <Slider
                  value={[Math.round(volume * 100)]}
                  max={100}
                  step={1}
                  onValueChange={([v]) => setVolume(v / 100)}
                  aria-label="Громкость"
                />
              </div>

              {/* the four card actions, as in the original:
                  Текст · Поделиться · Офлайн · Очередь */}
              <div className="mt-4 grid grid-cols-4 gap-2" role="group" aria-label="Действия с треком">
                <PlayerAction
                  icon={<ListMusic className="h-5 w-5" />}
                  label={t("act_lyrics")}
                  onClick={() => {
                    haptic("light");
                    setLyricsOpen(true);
                  }}
                />
                <PlayerAction
                  icon={<Share2 className="h-5 w-5" />}
                  label={t("act_share")}
                  onClick={() => {
                    haptic("light");
                    void shareCurrent();
                  }}
                />
                <PlayerAction
                  icon={
                    savingOffline ? (
                      <Loader2 className="h-5 w-5 animate-spin" />
                    ) : savedOffline ? (
                      <Download className="h-5 w-5 text-violet-400" />
                    ) : (
                      <Download className="h-5 w-5" />
                    )
                  }
                  label={savedOffline ? t("offline_saved") : t("act_offline")}
                  onClick={() => void toggleOffline()}
                />
                <PlayerAction
                  icon={<ListMusic className="h-5 w-5" />}
                  label={t("act_queue")}
                  onClick={() => {
                    haptic("light");
                    setQueueOpen(true);
                  }}
                />
              </div>

              {/* mixes & extras: author radio / versions / similar / together / timer */}
              <div className="mt-2.5 flex flex-wrap items-center justify-center gap-2">
                {!hasAuthorRadio ? null : (
                  <MixPill
                    icon={mixBusy === "radio" ? Loader2 : User}
                    spinning={mixBusy === "radio"}
                    label="Автор"
                    title={`Радио автора — ${current.artist}`}
                    onClick={() => void launchRadio()}
                  />
                )}
                {!isRadio && current?.title ? (
                  <MixPill
                    icon={Music4}
                    label="Версии"
                    title={t("act_versions")}
                    onClick={() => {
                      haptic("light");
                      setVersionsOpen(true);
                    }}
                  />
                ) : null}
                <MixPill
                  icon={mixBusy === "similar" ? Loader2 : Sparkles}
                  spinning={mixBusy === "similar"}
                  label={isRadio ? "Станции" : "Похожее"}
                  title={isRadio ? "Похожие станции по тегу" : "Похожий микс из похожих композиций"}
                  onClick={() => void launchSimilar()}
                />
                <button
                  type="button"
                  title={t("listen_together")}
                  aria-label={t("listen_together")}
                  onClick={() => {
                    haptic("light");
                    setRoomOpen(true);
                  }}
                  className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.05] px-3.5 text-[12px] font-medium text-white/70 transition-all hover:bg-white/[0.1] hover:text-white active:scale-95"
                >
                  <Users className="h-3.5 w-3.5" />
                  {t("listen_together")}
                </button>
                <button
                  type="button"
                  title={t("sleep_timer")}
                  aria-label={t("sleep_timer")}
                  onClick={() => {
                    haptic("light");
                    setTimerOpen(true);
                  }}
                  className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.05] px-3.5 text-[12px] font-medium text-white/70 transition-all hover:bg-white/[0.1] hover:text-white active:scale-95"
                >
                  <TimerIcon className="h-3.5 w-3.5" />
                  {t("sleep_timer")}
                </button>
              </div>

              {/* ad slot at the bottom, as in the original */}
              <AdSlot slot="player" className="mt-5" />
            </div>
          </div>

          {/* ------------------------- lyrics sheet ------------------------- */}
          <LyricsSheet
            open={lyricsOpen}
            onClose={() => setLyricsOpen(false)}
            track={current ? { title: current.title, artist: current.artist, duration: duration || current.duration } : null}
            progress={progress}
          />

          {/* ------------------------- versions sheet ------------------------- */}
          <VersionsSheet
            open={versionsOpen}
            onClose={() => setVersionsOpen(false)}
            seed={current ?? null}
          />

          {/* ------------------------- timer sheet ------------------------- */}
          <AnimatePresence>
            {timerOpen && (
              <>
                <motion.button
                  key="timer-backdrop"
                  type="button"
                  aria-label="Закрыть"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  onClick={() => setTimerOpen(false)}
                  className="absolute inset-0 z-50 cursor-default bg-black/60"
                />
                <motion.div
                  key="timer-sheet"
                  role="dialog"
                  aria-label={t("sleep_timer")}
                  initial={{ y: "100%" }}
                  animate={{ y: 0 }}
                  exit={{ y: "100%" }}
                  transition={{ type: "spring", damping: 30, stiffness: 320 }}
                  className="absolute inset-x-0 bottom-0 z-[51] mx-auto max-w-[520px] rounded-t-3xl border-t border-white/[0.08] bg-[#15131C] p-4 pb-[max(16px,env(safe-area-inset-bottom))]"
                >
                  <TimerCard compact />
                  <button
                    type="button"
                    onClick={() => setTimerOpen(false)}
                    className="mt-3 h-11 w-full rounded-2xl bg-white text-[14.5px] font-semibold text-black"
                  >
                    {t("settings_done")}
                  </button>
                </motion.div>
              </>
            )}
          </AnimatePresence>

          {/* ------------------------- queue sheet ------------------------- */}
          <AnimatePresence>
            {queueOpen && (
              <motion.div
                key="queue-sheet"
                role="dialog"
                aria-label="Очередь плейлиста"
                initial={{ x: "100%" }}
                animate={{ x: 0 }}
                exit={{ x: "100%" }}
                transition={{ type: "spring", damping: 32, stiffness: 320 }}
                className="absolute inset-0 z-50 flex flex-col bg-[#0B0B0F]"
              >
                <div className="flex items-center gap-2 border-b border-white/[0.06] px-4 py-4">
                  <button
                    type="button"
                    aria-label="Назад к плееру"
                    onClick={() => setQueueOpen(false)}
                    className="flex h-10 w-10 items-center justify-center rounded-full bg-white/[0.06] text-white/70 transition-colors hover:text-white"
                  >
                    <ChevronLeft className="h-6 w-6" />
                  </button>
                  <div className="min-w-0 flex-1">
                    <h3 className="font-display text-[17px] font-bold leading-none">Очередь</h3>
                    <p className="mt-1 text-[11px] uppercase tracking-[0.18em] text-white/35">
                      {queue.length} · тяните, чтобы поменять порядок
                    </p>
                  </div>
                </div>

                {queue.length <= 1 ? (
                  <div className="flex flex-1 flex-col items-center justify-center gap-2 px-8 text-center">
                    <ListMusic className="h-9 w-9 text-white/20" />
                    <p className="text-[14px] text-white/55">В очереди только текущий трек</p>
                    <p className="text-[12.5px] leading-snug text-white/35">
                      Запустите волну, чарт или «Похожее» — и следующая музыка появится здесь
                    </p>
                  </div>
                ) : (
                  <Reorder.Group
                    axis="y"
                    values={queue.map((t) => t.id)}
                    onReorder={reorderQueue}
                    className="uplayer-scroll flex-1 space-y-0.5 overflow-y-auto px-3 pb-10 pt-2"
                  >
                    {queue.map((track, i) => (
                      <QueueRow
                        key={track.id}
                        track={track}
                        index={i}
                        isCurrent={track.id === current.id}
                        isPlaying={isPlaying}
                        onPlay={() => {
                          haptic("light");
                          playQueueAt(queue, i);
                        }}
                        onRemove={() => {
                          haptic("light");
                          usePlayer.getState().removeFromQueue(track.id);
                        }}
                      />
                    ))}
                  </Reorder.Group>
                )}
              </motion.div>
            )}
          </AnimatePresence>
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/** Square card action (Текст / Поделиться / Офлайн / Очередь) — as in the original. */
function PlayerAction({
  icon,
  label,
  onClick,
}: {
  icon: React.ReactNode;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="flex h-[64px] flex-col items-center justify-center gap-1 rounded-2xl border border-white/[0.06] bg-white/[0.04] text-white/75 transition-all hover:bg-white/[0.08] hover:text-white active:scale-95"
    >
      {icon}
      <span className="text-[10.5px] font-medium">{label}</span>
    </button>
  );
}

function MixPill({
  icon: Icon,
  label,
  title,
  onClick,
  spinning = false,
}: {
  icon: typeof User;
  label: string;
  title: string;
  onClick: () => void;
  spinning?: boolean;
}) {
  return (
    <button
      type="button"
      title={title}
      aria-label={title}
      onClick={onClick}
      className={cn(
        "flex h-9 items-center justify-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.05] px-2",
        "text-[12px] font-medium text-white/70 transition-all hover:bg-white/[0.1] hover:text-white active:scale-95",
        "focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500/60"
      )}
    >
      <Icon className={cn("h-3.5 w-3.5", spinning && "animate-spin")} />
      <span className="max-w-[72px] truncate">{label}</span>
    </button>
  );
}

function QueueRow({
  track,
  index,
  isCurrent,
  isPlaying,
  onPlay,
  onRemove,
}: {
  track: Track;
  index: number;
  isCurrent: boolean;
  isPlaying: boolean;
  onPlay: () => void;
  onRemove: () => void;
}) {
  const dragControls = useDragControls();

  return (
    <Reorder.Item
      value={track.id}
      dragListener={false}
      dragControls={dragControls}
      whileDrag={{ scale: 1.03, backgroundColor: "rgba(124,58,237,0.14)" }}
      className={cn(
        "flex touch-pan-y items-center gap-2 rounded-2xl px-2 py-1.5",
        isCurrent ? "bg-white/[0.08]" : "bg-transparent"
      )}
    >
      <button
        type="button"
        aria-label="Переместить трек"
        onPointerDown={(e) => dragControls.start(e)}
        className="touch-none shrink-0 cursor-grab p-1 text-white/25 transition-colors hover:text-white/60 active:cursor-grabbing"
      >
        <GripVertical className="h-4 w-4" />
      </button>

      <span className="w-4 shrink-0 text-center text-[11px] tabular-nums text-white/25">{index + 1}</span>

      <button
        type="button"
        onClick={onPlay}
        className="flex min-w-0 flex-1 items-center gap-2.5 rounded-xl py-1 text-left focus-visible:outline-none"
      >
        <div className="relative shrink-0">
          <Artwork src={track.artworkSmall} alt="" decorative rounded="rounded-lg" className="h-10 w-10" />
          {isCurrent && (
            <span className="absolute inset-0 flex items-center justify-center rounded-lg bg-black/55">
              {isPlaying ? (
                <Pause className="h-4 w-4 text-white" fill="currentColor" />
              ) : (
                <Play className="h-4 w-4 translate-x-[1px] text-white" fill="currentColor" />
              )}
            </span>
          )}
        </div>
        <div className="min-w-0 flex-1">
          <p className={cn("truncate text-[13.5px] font-medium leading-tight", isCurrent ? "text-violet-300" : "text-white/90")}>
            {track.title}
          </p>
          <p className="truncate text-[12px] leading-tight text-white/40">
            {track.artist}
          </p>
        </div>
        <span className="shrink-0 text-[11px] tabular-nums text-white/30">
          {track.duration > 0 ? formatDuration(track.duration) : ""}
        </span>
      </button>

      {!isCurrent && (
        <button
          type="button"
          aria-label={`Убрать ${track.title} из очереди`}
          onClick={onRemove}
          className="shrink-0 p-1.5 text-white/25 transition-colors hover:text-white/70 focus-visible:outline-none"
        >
          <X className="h-4 w-4" />
        </button>
      )}
    </Reorder.Item>
  );
}
