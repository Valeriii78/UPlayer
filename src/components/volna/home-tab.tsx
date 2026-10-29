"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { Flame, RefreshCcw, Sparkles, Play, RadioTower } from "lucide-react";
import { Track } from "@/lib/types";
import { AUDIUS_GENRES, fetchTrending, fetchUnderground, genreLabel } from "@/lib/audius-client";
import { topStations } from "@/lib/radio-client";
import { TrackRow } from "@/components/volna/track-row";
import { Artwork } from "@/components/volna/artwork";
import { Skeleton } from "@/components/ui/skeleton";
import { usePlayer } from "@/lib/store/player";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

type TimeRange = "week" | "month" | "year";

const TIME_LABELS: Record<TimeRange, string> = {
  week: "Неделя",
  month: "Месяц",
  year: "Год",
};

const CHIP_GENRES = AUDIUS_GENRES.slice(0, 12);

export function HomeTab({ onOpenWave }: { onOpenWave: () => void }) {
  const [time, setTime] = useState<TimeRange>("week");
  const [genre, setGenre] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [fresh, setFresh] = useState<Track[]>([]);
  const [stations, setStations] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const playTrack = usePlayer((s) => s.playTrack);

  const load = useCallback(async (timeRange: TimeRange, genreFilter: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const [chart, underground] = await Promise.all([
        fetchTrending({ time: timeRange, genre: genreFilter ?? undefined, limit: 30 }),
        genreFilter ? Promise.resolve([]) : fetchUnderground(14),
      ]);
      setTracks(chart);
      setFresh(underground);
      if (chart.length === 0) setError("Здесь пока пусто — попробуйте другой жанр");
    } catch {
      setError("Не удалось загрузить чарты. Проверьте соединение и попробуйте снова.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(time, genre);
  }, [load, time, genre]);

  // live radio strip — independent of the chart, never blocks the page
  useEffect(() => {
    let cancelled = false;
    topStations(12)
      .then((s) => !cancelled && setStations(s))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  const heroQueue = useMemo(() => tracks.slice(0, 20), [tracks]);
  const startWave = () => {
    haptic("medium");
    onOpenWave();
  };

  return (
    <div className="space-y-6 px-4 pb-4">
      {/* Hero: Моя волна */}
      <section aria-label="Моя волна">
        <button
          type="button"
          onClick={startWave}
          className={cn(
            "relative block w-full overflow-hidden rounded-3xl p-5 text-left",
            "bg-[radial-gradient(120%_140%_at_0%_0%,#7C3AED_0%,#4C4DDC_45%,#2563EB_100%)]",
            "shadow-[0_16px_48px_-16px_rgba(109,90,230,0.55)]",
            "transition-transform active:scale-[0.985] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-violet-400"
          )}
        >
          <div
            aria-hidden
            className="pointer-events-none absolute -right-10 -top-16 h-52 w-52 rounded-full bg-white/15 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-20 right-6 h-40 w-40 rounded-full bg-cyan-400/20 blur-3xl"
          />
          <svg
            aria-hidden
            viewBox="0 0 400 120"
            className="pointer-events-none absolute bottom-0 left-0 w-full opacity-25"
            preserveAspectRatio="none"
          >
            <path
              d="M0 80 C60 20 110 110 170 70 S 290 10 400 60 L400 120 L0 120 Z"
              fill="rgba(255,255,255,0.35)"
            />
          </svg>

          <div className="relative flex items-start justify-between gap-4">
            <div>
              <p className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.18em] text-white/75">
                <Sparkles className="h-3.5 w-3.5" /> адаптивный поток
              </p>
              <h2 className="font-display mt-2 text-[26px] font-bold leading-none text-white">
                Моя волна
              </h2>
              <p className="mt-2 max-w-[220px] text-[13px] leading-snug text-white/80">
                Бесконечный поток музыки, который подстраивается под ваши лайки
              </p>
            </div>
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white text-black shadow-lg">
              <Play className="h-6 w-6 translate-x-[2px]" fill="currentColor" />
            </span>
          </div>
        </button>
      </section>

      {/* Time range toggle */}
      <section aria-label="Период чарта" className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold text-white">
          <Flame className="h-5 w-5 text-violet-400" />
          Чарт Audius
        </h2>
        <div className="flex rounded-full border border-white/10 bg-white/[0.04] p-0.5">
          {(Object.keys(TIME_LABELS) as TimeRange[]).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => {
                haptic("light");
                setTime(t);
              }}
              className={cn(
                "rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors",
                time === t ? "bg-white text-black" : "text-white/50 hover:text-white/80"
              )}
            >
              {TIME_LABELS[t]}
            </button>
          ))}
        </div>
      </section>

      {/* Genre chips */}
      <section aria-label="Жанры">
        <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 pb-1">
          <GenreChip active={genre === null} onClick={() => setGenre(null)} label="Все" />
          {CHIP_GENRES.map((g) => (
            <GenreChip key={g} active={genre === g} onClick={() => setGenre(g)} label={genreLabel(g)} />
          ))}
        </div>
      </section>

      {/* Chart */}
      <section aria-label="Чарт треков">
        {loading ? (
          <div className="space-y-2">
            {Array.from({ length: 8 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                <Skeleton className="h-12 w-12 rounded-xl bg-white/[0.06]" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-3/5 bg-white/[0.06]" />
                  <Skeleton className="h-3 w-2/5 bg-white/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        ) : error && tracks.length === 0 ? (
          <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-6 py-10 text-center">
            <p className="text-sm text-white/60">{error}</p>
            <button
              type="button"
              onClick={() => void load(time, genre)}
              className="flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-white/[0.14]"
            >
              <RefreshCcw className="h-4 w-4" /> Обновить
            </button>
          </div>
        ) : (
          <div className="space-y-0.5">
            {tracks.map((track, i) => (
              <TrackRow
                key={track.id}
                track={track}
                queue={heroQueue}
                rank={i + 1}
                highlight={i < 3}
              />
            ))}
          </div>
        )}
      </section>

      {/* Fresh / underground */}
      {!loading && fresh.length > 0 && (
        <section aria-label="Новинки">
          <h2 className="mb-3 flex items-center gap-2 text-[17px] font-semibold text-white">
            <Sparkles className="h-5 w-5 text-blue-400" />
            Новинки · андеграунд
          </h2>
          <div className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 pb-2">
            {fresh.map((track) => (
              <button
                key={track.id}
                type="button"
                onClick={() => playTrack(track, fresh)}
                className="group w-[132px] shrink-0 text-left focus-visible:outline-none"
              >
                <div className="relative">
                  <Artwork
                    src={track.artworkSmall}
                    alt={track.title}
                    rounded="rounded-2xl"
                    className="aspect-square w-full border border-white/[0.06] transition-transform group-active:scale-[0.97]"
                  />
                  <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                    <Play className="h-7 w-7 text-white" fill="currentColor" />
                  </div>
                </div>
                <p className="mt-2 truncate text-[13px] font-medium text-white">{track.title}</p>
                <p className="truncate text-[12px] text-white/45">{track.artist}</p>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* Live radio */}
      {stations.length > 0 && (
        <section aria-label="Радио в эфире">
          <h2 className="mb-3 flex items-center gap-2 text-[17px] font-semibold text-white">
            <RadioTower className="h-5 w-5 text-emerald-400" />
            Радио в эфире
          </h2>
          <div className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 pb-2">
            {stations.map((station) => (
              <button
                key={station.id}
                type="button"
                onClick={() => playTrack(station, stations)}
                className="group w-[132px] shrink-0 text-left focus-visible:outline-none"
                title={`Слушать ${station.title} — ${station.artist}`}
              >
                <div className="relative">
                  <Artwork
                    src={station.artworkSmall}
                    alt={station.title}
                    rounded="rounded-2xl"
                    className="aspect-square w-full border border-white/[0.06] transition-transform group-active:scale-[0.97]"
                  />
                  <div className="absolute inset-0 flex items-center justify-center rounded-2xl bg-black/45 opacity-0 transition-opacity group-hover:opacity-100">
                    <Play className="h-7 w-7 text-white" fill="currentColor" />
                  </div>
                  <span className="absolute left-1.5 top-1.5 flex items-center gap-1 rounded-full bg-black/60 px-1.5 py-[2px] text-[9px] font-bold uppercase tracking-wider text-white/90 backdrop-blur-sm">
                    <span className="h-1.5 w-1.5 rounded-full bg-red-500" />
                    live
                  </span>
                </div>
                <p className="mt-2 truncate text-[13px] font-medium text-white">{station.title}</p>
                <p className="truncate text-[12px] text-white/45">{station.artist}</p>
              </button>
            ))}
          </div>
          <p className="px-1 text-[11.5px] leading-snug text-white/30">
            Третий источник — Radio Browser: тысячи живых станций, без ключей и рекламы
          </p>
        </section>
      )}
    </div>
  );
}

function GenreChip({
  label,
  active,
  onClick,
}: {
  label: string;
  active: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={() => {
        haptic("light");
        onClick();
      }}
      className={cn(
        "shrink-0 rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium transition-colors focus-visible:outline-none",
        active
          ? "border-transparent bg-gradient-to-r from-violet-500 to-blue-500 text-white"
          : "border-white/10 bg-white/[0.04] text-white/55 hover:text-white/85"
      )}
    >
      {label}
    </button>
  );
}
