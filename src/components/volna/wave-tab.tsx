"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  Flame,
  Heart,
  Loader2,
  Pause,
  Play,
  RefreshCcw,
  SkipForward,
  Sparkles,
  Wand2,
  X,
} from "lucide-react";
import { Track } from "@/lib/types";
import {
  AUDIUS_GENRES,
  fetchArtistTracks,
  fetchTrending,
  fetchUnderground,
  genreLabel,
} from "@/lib/audius-client";
import { searchArchiveByCreator } from "@/lib/archive-client";
import { usePlayer } from "@/lib/store/player";
import { useLibrary, selectTopArtists, selectTopGenres } from "@/lib/store/library";
import { formatDuration } from "@/lib/format";
import { Artwork } from "@/components/volna/artwork";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

type WaveMode = "hits" | "new" | "mood";

const MODES: Array<{ id: WaveMode; label: string; icon: typeof Flame }> = [
  { id: "hits", label: "Хиты", icon: Flame },
  { id: "new", label: "Новое", icon: Sparkles },
  { id: "mood", label: "Настроение", icon: Wand2 },
];

const PAGE = 60;

// ---------------------------------------------------------------------------
// Adaptive scoring — the heart of "Моя волна"
// ---------------------------------------------------------------------------
function scoreTrack(t: Track, likeIds: Record<string, true>, genreWeights: Record<string, number>, artistWeights: Record<string, number>): number {
  let score = 0;
  // intrinsic popularity
  score += Math.log10(t.playCount + 1) * 0.6;
  score += Math.log10(t.favoriteCount + 1) * 0.9;
  // learned taste
  score += (genreWeights[t.genre ?? ""] ?? 0) * 2;
  score += (artistWeights[t.artistId] ?? 0) * 3;
  if (likeIds[t.id]) score += 4;
  if (genreWeights[t.genre ?? ""]) score += Math.random() * 1.2;
  // exploration jitter so the wave never repeats itself
  score += Math.random() * 2.2;
  return score;
}

function dedupe(tracks: Track[], seen: Set<string>): Track[] {
  const out: Track[] = [];
  for (const t of tracks) {
    if (seen.has(t.id)) continue;
    seen.add(t.id);
    out.push(t);
  }
  return out;
}

async function fetchPoolPage(mode: WaveMode, page: number): Promise<Track[]> {
  if (mode === "hits") {
    return fetchTrending({ time: "week", limit: PAGE, offset: page * PAGE });
  }
  if (mode === "new") {
    const [ug, monthly] = await Promise.all([
      page === 0 ? fetchUnderground(50) : fetchUnderground(50, page * 50),
      page === 0 ? fetchTrending({ time: "month", limit: 40 }) : Promise.resolve([]),
    ]);
    return [...ug, ...monthly].sort((a, b) => {
      const da = new Date(a.releaseDate ?? a.createdAt ?? 0).getTime();
      const db = new Date(b.releaseDate ?? b.createdAt ?? 0).getTime();
      return db - da;
    });
  }

  // mood: personalized blend of top genres + top artists + underground (+ archive likes)
  const lib = useLibrary.getState();
  const topGenres = selectTopGenres(lib, 3);
  const topArtists = selectTopArtists(lib, 2);
  const genres =
    topGenres.length > 0
      ? topGenres
      : [...AUDIUS_GENRES].sort(() => Math.random() - 0.5).slice(0, 3);

  const requests: Promise<Track[]>[] = genres.map((g) =>
    fetchTrending({ genre: g, time: page === 0 ? "week" : "month", limit: 40 })
  );
  for (const artistId of topArtists) {
    requests.push(fetchArtistTracks(artistId, 15).catch(() => []));
  }
  if (page === 0) requests.push(fetchUnderground(25).catch(() => []));

  // the second source joins the wave: creators of liked archive tracks
  if (page === 0) {
    const archiveCreators = [...new Set(lib.likes.filter((t) => t.source === "archive").map((t) => t.artist))]
      .filter((a) => a && a !== "Неизвестный исполнитель")
      .slice(0, 2);
    for (const creator of archiveCreators) {
      requests.push(searchArchiveByCreator(creator, 10).catch(() => []));
    }
  }

  const batches = await Promise.all(requests);
  return batches.flat();
}

// ---------------------------------------------------------------------------
// Component
// ---------------------------------------------------------------------------
interface WaveTabProps {
  /** incremented by AppShell when "Моя волна" is launched from the hero card */
  startSignal: number;
}

export function WaveTab({ startSignal }: WaveTabProps) {
  const [mode, setMode] = useState<WaveMode>("hits");
  const [feed, setFeed] = useState<Track[]>([]);
  const [cursor, setCursor] = useState(0);
  const [loading, setLoading] = useState(true);
  const [appending, setAppending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const pageRef = useRef(0);

  const current = feed[cursor] ?? null;

  const currentTrack = usePlayer((s) => s.current);
  const isPlaying = usePlayer((s) => s.isPlaying);
  const progress = usePlayer((s) => s.progress);
  const duration = usePlayer((s) => s.duration);
  const playTrack = usePlayer((s) => s.playTrack);
  const toggle = usePlayer((s) => s.toggle);

  const registerSkip = useLibrary((s) => s.registerSkip);
  const liked = useLibrary((s) => (current ? Boolean(s.likeIds[current.id]) : false));
  const toggleLike = useLibrary((s) => s.toggleLike);

  const seenIds = useRef<Set<string>>(new Set());
  const consumedSignal = useRef(0);

  const scorePool = useCallback((pool: Track[]): Track[] => {
    const lib = useLibrary.getState();
    const scored = pool
      .filter((t) => !lib.skipped[t.id] || lib.likeIds[t.id])
      .map((t) => ({
        t,
        s: scoreTrack(t, lib.likeIds, lib.genreWeights, lib.artistWeights),
      }))
      .sort((a, b) => b.s - a.s)
      .map((x) => x.t);
    if (scored.length < 5) {
      // nothing left after filtering skips — relax the filter
      return pool.slice();
    }
    return scored;
  }, []);

  const load = useCallback(
    async (m: WaveMode, reset: boolean) => {
      if (reset) {
        setLoading(true);
        setError(null);
        pageRef.current = 0;
        seenIds.current = new Set();
      } else {
        setAppending(true);
      }
      try {
        const page = reset ? 0 : pageRef.current + 1;
        pageRef.current = page;
        const pool = await fetchPoolPage(m, page);
        if (reset) {
          const scored = scorePool(dedupe(pool, seenIds.current));
          setFeed(scored);
          setCursor(0);
          if (scored.length === 0) setError("Не удалось собрать волну — попробуйте другой режим");
        } else {
          setFeed((prev) => [...prev, ...scorePool(dedupe(pool, seenIds.current))]);
        }
      } catch {
        if (reset) setError("Нет связи с Audius. Проверьте соединение и попробуйте снова.");
      } finally {
        setLoading(false);
        setAppending(false);
      }
    },
    [scorePool]
  );

  // initial + mode switch load
  useEffect(() => {
    seenIds.current = new Set();
    void load(mode, true);
  }, [mode]);

  // auto-start when launched from the hero card (consumes the signal exactly once)
  useEffect(() => {
    if (
      startSignal > consumedSignal.current &&
      !loading &&
      feed.length > 0
    ) {
      consumedSignal.current = startSignal;
      const first = feed[cursor] ?? feed[0];
      if (first && usePlayer.getState().current?.id !== first.id) {
        playTrack(first, feed);
      } else if (first && usePlayer.getState().current?.id === first.id) {
        toggle(); // resume what was already playing
      }
    }
  }, [startSignal, loading, feed, cursor, playTrack, toggle]);

  // keep card in sync when the player advances through the wave queue
  useEffect(() => {
    if (!currentTrack) return;
    const idx = feed.findIndex((t) => t.id === currentTrack.id);
    if (idx >= 0) setCursor((c) => (idx > c ? idx : c));
  }, [currentTrack, feed]);

  const playCard = () => {
    if (!current) return;
    if (currentTrack?.id === current.id) {
      toggle();
    } else {
      playTrack(current, feed);
    }
  };

  const skip = () => {
    haptic("medium");
    if (current) registerSkip(current);
    const nextIdx = cursor + 1;
    if (nextIdx < feed.length) {
      setCursor(nextIdx);
      playTrack(feed[nextIdx], feed);
    } else {
      void load(mode, false).then(() => {
        const pool = feed;
        if (pool[nextIdx]) {
          setCursor(nextIdx);
          playTrack(pool[nextIdx], pool);
        }
      });
    }
  };

  // preload next batch when running low
  useEffect(() => {
    if (!loading && !appending && feed.length - cursor <= 6 && feed.length >= PAGE - 5) {
      void load(mode, false);
    }
  }, [cursor, feed.length]);

  const reason = useMemo(() => {
    if (!current) return null;
    const lib = useLibrary.getState();
    const aw = lib.artistWeights[current.artistId] ?? 0;
    const gw = lib.genreWeights[current.genre ?? ""] ?? 0;
    if (aw > 0) return `Вам нравится ${current.artist}`;
    if (gw > 0) return `Тяга к жанру «${genreLabel(current.genre)}»`;
    if (mode === "new") return "Свежий релиз с Audius";
    return "Новое для вас — дайте шанс";
  }, [current, mode]);

  const isCurrentPlaying = currentTrack?.id === current?.id && isPlaying;
  const cardDuration = currentTrack?.id === current?.id && duration > 0 ? duration : current?.duration ?? 0;
  const cardProgress = currentTrack?.id === current?.id ? progress : 0;
  const pct = cardDuration > 0 ? Math.min(100, (cardProgress / cardDuration) * 100) : 0;

  const upcoming = feed.slice(cursor + 1, cursor + 6);

  return (
    <div className="space-y-5 px-4 pb-4">
      {/* Mode selector */}
      <div className="grid grid-cols-3 gap-2" role="tablist" aria-label="Режим волны">
        {MODES.map(({ id, label, icon: Icon }) => {
          const active = mode === id;
          return (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                haptic("light");
                setMode(id);
              }}
              className={cn(
                "flex min-h-[46px] items-center justify-center gap-1.5 rounded-2xl border text-[13px] font-medium transition-all focus-visible:outline-none",
                active
                  ? "border-transparent bg-gradient-to-r from-violet-500 to-blue-500 text-white shadow-[0_8px_24px_-8px_rgba(109,90,230,0.6)]"
                  : "border-white/[0.08] bg-white/[0.04] text-white/55 hover:text-white/85"
              )}
            >
              <Icon className="h-4 w-4" />
              {label}
            </button>
          );
        })}
      </div>

      {loading ? (
        <WaveSkeleton />
      ) : error ? (
        <div className="flex flex-col items-center gap-3 rounded-3xl border border-white/[0.06] bg-white/[0.03] px-6 py-12 text-center">
          <p className="text-sm text-white/60">{error}</p>
          <button
            type="button"
            onClick={() => void load(mode, true)}
            className="flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-white hover:bg-white/[0.14]"
          >
            <RefreshCcw className="h-4 w-4" /> Обновить
          </button>
        </div>
      ) : current ? (
        <>
          {/* Now on the wave */}
          <section aria-label="Текущий трек волны" className="flex flex-col items-center">
            <div className="relative w-full max-w-[340px]">
              <div
                aria-hidden
                className={cn(
                  "absolute -inset-4 rounded-[36px] bg-gradient-to-br from-violet-600/30 to-blue-600/30 blur-2xl transition-opacity duration-700",
                  isCurrentPlaying ? "opacity-100" : "opacity-40"
                )}
              />
              <Artwork
                key={current.id}
                src={current.artworkLarge ?? current.artworkSmall}
                alt={current.title}
                rounded="rounded-[28px]"
                className="relative aspect-square w-full border border-white/[0.08] shadow-2xl"
              />
            </div>

            <div className="mt-5 w-full max-w-[340px] text-center">
              <h2 className="font-display truncate text-[20px] font-bold leading-tight text-white">
                {current.title}
              </h2>
              <p className="mt-1 truncate text-[14px] text-white/50">{current.artist}</p>

              <div className="mt-3 flex flex-wrap items-center justify-center gap-1.5">
                {current.genre && (
                  <span className="rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-medium text-white/65">
                    {genreLabel(current.genre)}
                  </span>
                )}
                {current.mood && (
                  <span className="rounded-full bg-white/[0.07] px-2.5 py-1 text-[11px] font-medium text-white/65">
                    {current.mood}
                  </span>
                )}
              </div>

              {reason && (
                <p className="mt-3 flex items-center justify-center gap-1.5 text-[12px] text-violet-300/80">
                  <Sparkles className="h-3.5 w-3.5" />
                  {reason}
                </p>
              )}
            </div>

            {/* progress */}
            <div className="mt-4 w-full max-w-[340px]">
              <div className="h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                <div
                  className="h-full rounded-full bg-gradient-to-r from-violet-400 to-blue-400 transition-[width] duration-500"
                  style={{ width: `${pct}%` }}
                />
              </div>
              <div className="mt-1.5 flex justify-between text-[11px] tabular-nums text-white/35">
                <span>{formatDuration(cardProgress)}</span>
                <span>{formatDuration(cardDuration)}</span>
              </div>
            </div>

            {/* controls */}
            <div className="mt-4 flex items-center gap-7">
              <button
                type="button"
                aria-label={liked ? "Убрать лайк" : "Лайк — волна заучит ваш вкус"}
                onClick={() => current && toggleLike(current)}
                className="flex h-[52px] w-[52px] items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.05] transition-all active:scale-90"
              >
                <Heart
                  className={cn(
                    "h-[22px] w-[22px] transition-all",
                    liked ? "scale-110 text-violet-400 fill-violet-400" : "text-white/70"
                  )}
                  fill={liked ? "currentColor" : "none"}
                />
              </button>

              <button
                type="button"
                aria-label={isCurrentPlaying ? "Пауза" : "Играть"}
                onClick={playCard}
                className="flex h-[72px] w-[72px] items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-blue-500 text-white shadow-[0_12px_32px_-8px_rgba(109,90,230,0.7)] transition-transform active:scale-95"
              >
                {isCurrentPlaying ? (
                  <Pause className="h-8 w-8" fill="currentColor" />
                ) : (
                  <Play className="h-8 w-8 translate-x-[2px]" fill="currentColor" />
                )}
              </button>

              <button
                type="button"
                aria-label="Скип — волна учтёт, что не понравилось"
                onClick={skip}
                className="flex h-[52px] w-[52px] items-center justify-center rounded-full border border-white/[0.08] bg-white/[0.05] transition-all active:scale-90"
              >
                <X className="h-[22px] w-[22px] text-white/70" />
              </button>
            </div>
            <p className="mt-2.5 text-center text-[11.5px] text-white/30">
              Лайк — больше похожего · Скип — меньше такого
            </p>
          </section>

          {/* Upcoming */}
          {upcoming.length > 0 && (
            <section aria-label="Далее в волне">
              <h3 className="mb-2 flex items-center justify-between text-[13px] font-semibold uppercase tracking-wider text-white/40">
                Далее в волне
                {appending && <Loader2 className="h-3.5 w-3.5 animate-spin text-violet-400" />}
              </h3>
              <div className="space-y-0.5">
                {upcoming.map((t, i) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => {
                      haptic("light");
                      setCursor(cursor + 1 + i);
                      playTrack(t, feed);
                    }}
                    className="flex w-full items-center gap-3 rounded-2xl px-2 py-2 text-left transition-colors hover:bg-white/[0.04]"
                  >
                    <span className="w-4 shrink-0 text-center text-[11px] text-white/25 tabular-nums">
                      {i + 1}
                    </span>
                    <Artwork src={t.artworkSmall} alt="" decorative rounded="rounded-lg" className="h-10 w-10" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-[13.5px] font-medium text-white/85">{t.title}</p>
                      <p className="truncate text-[12px] text-white/40">{t.artist}</p>
                    </div>
                    <SkipForward className="h-4 w-4 shrink-0 text-white/20" />
                  </button>
                ))}
              </div>
            </section>
          )}
        </>
      ) : null}
    </div>
  );
}

function WaveSkeleton() {
  return (
    <div className="flex flex-col items-center">
      <div className="w-full max-w-[340px] animate-pulse rounded-[28px] border border-white/[0.05] bg-white/[0.04] aspect-square" />
      <div className="mt-5 h-5 w-2/3 animate-pulse rounded-full bg-white/[0.06]" />
      <div className="mt-2 h-4 w-1/3 animate-pulse rounded-full bg-white/[0.04]" />
      <div className="mt-8 h-[72px] w-[72px] animate-pulse rounded-full bg-white/[0.06]" />
    </div>
  );
}
