"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Flame, Globe, History, Play, RefreshCcw, RadioTower, Sparkles, Trophy, Users } from "lucide-react";
import { Track } from "@/lib/types";
import { AUDIUS_GENRES, fetchTrending, fetchUnderground, genreLabel } from "@/lib/audius-client";
import { topStations } from "@/lib/radio-client";
import { TrackRow } from "@/components/uplayer/track-row";
import { Artwork } from "@/components/uplayer/artwork";
import { AdSlot } from "@/components/uplayer/ad-slot";
import { Skeleton } from "@/components/ui/skeleton";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { doneCount, useAchievements } from "@/lib/achievements";
import { getTgUser, haptic } from "@/lib/telegram";
import { useT } from "@/lib/i18n";
import { LANG_COUNTRY, resolveLang, useSettings } from "@/lib/store/settings";
import { useMounted } from "@/lib/use-mounted";
import { cn } from "@/lib/utils";

type TimeRange = "week" | "month" | "year";

const TIME_KEYS = ["period_week", "period_month", "period_year"] as const;
const TIME_RANGES: TimeRange[] = ["week", "month", "year"];

const CHIP_GENRES = AUDIUS_GENRES.slice(0, 12);

const COUNTRIES: Array<{ code: string; flag: string; name: string; nameUk?: string }> = [
  { code: "ua", flag: "🇺🇦", name: "Україна" },
  { code: "ru", flag: "🇷🇺", name: "Россия", nameUk: "Росія" },
  { code: "us", flag: "🇺🇸", name: "USA" },
  { code: "gb", flag: "🇬🇧", name: "UK" },
  { code: "de", flag: "🇩🇪", name: "Deutschland" },
  { code: "pl", flag: "🇵🇱", name: "Polska" },
  { code: "fr", flag: "🇫🇷", name: "France" },
  { code: "es", flag: "🇪🇸", name: "España" },
  { code: "it", flag: "🇮🇹", name: "Italia" },
  { code: "tr", flag: "🇹🇷", name: "Türkiye" },
  { code: "kz", flag: "🇰🇿", name: "Қазақстан" },
  { code: "by", flag: "🇧🇾", name: "Беларусь", nameUk: "Білорусь" },
  { code: "az", flag: "🇦🇿", name: "Azərbaycan" },
];

export function HomeTab({ onOpenWave, onOpenProfile }: { onOpenWave: () => void; onOpenProfile: () => void }) {
  const t = useT();
  const [time, setTime] = useState<TimeRange>("week");
  const [genre, setGenre] = useState<string | null>(null);
  const [tracks, setTracks] = useState<Track[]>([]);
  const [fresh, setFresh] = useState<Track[]>([]);
  const [stations, setStations] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  // hydration guard: server and first client paint render identical defaults,
  // real persisted/Telegram values kick in after mount
  const mounted = useMounted();
  // real per-country tops (Apple charts) — honest data, no inventions.
  // The storefront follows the interface language (from Telegram) unless the
  // user picks a specific country — the choice is remembered.
  const settings = useSettings();
  const uiLang = resolveLang(settings);
  const autoCountry = mounted ? LANG_COUNTRY[uiLang] : "ru";
  const chartCountry = mounted ? settings.chartCountry : "auto";
  const country = chartCountry === "auto" ? autoCountry : chartCountry;
  const [countryTracks, setCountryTracks] = useState<Track[]>([]);
  const [countryLoading, setCountryLoading] = useState(true);
  const [chartUpdated, setChartUpdated] = useState<string | null>(null);
  const countrySeq = useRef(0);

  const playTrack = usePlayer((s) => s.playTrack);
  const setRoomOpen = usePlayer((s) => s.setRoomOpen);

  // «Главная» из оригинала: приветствие по времени суток + имя из Telegram,
  // «Продолжить слушать», ярлыки (Слушать вместе · серия · достижения),
  // «Недавнее». Всё локальное, без новых API.
  const lib = useLibrary();
  const achievements = useAchievements();
  const achDone = doneCount(achievements);
  const [greeting, setGreeting] = useState<string | null>(null);
  const [firstName, setFirstName] = useState<string>("");
  useEffect(() => {
    const h = new Date().getHours();
    const key =
      h >= 5 && h < 12
        ? "home_greeting_morning"
        : h >= 12 && h < 18
          ? "home_greeting_day"
          : h >= 18 && h < 23
            ? "home_greeting_evening"
            : "home_greeting_night";
    setGreeting(t(key));
    const name = getTgUser()?.name ?? "";
    setFirstName(name.split(/\s+/)[0] ?? "");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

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
      if (chart.length === 0) setError(t("empty_chart"));
    } catch {
      setError(t("load_failed"));
    } finally {
      setLoading(false);
    }
  }, [t]);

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

  // real per-country chart feed (cached server-side for an hour)
  useEffect(() => {
    if (!mounted) return;
    if (country === "world") {
      setCountryTracks([]);
      setChartUpdated(null);
      setCountryLoading(false);
      return;
    }
    let cancelled = false;
    const seq = ++countrySeq.current;
    setCountryLoading(true);
    fetch(`/api/apple/chart?country=${country}&limit=20&v=3`)
      .then((r) => (r.ok ? r.json() : { tracks: [] }))
      .then((j: { tracks?: Track[]; updated?: string | null }) => {
        if (cancelled || seq !== countrySeq.current) return;
        setCountryTracks(j.tracks ?? []);
        setChartUpdated(j.updated ?? null);
        setCountryLoading(false);
      })
      .catch(() => {
        if (!cancelled && seq === countrySeq.current) {
          setCountryTracks([]);
          setChartUpdated(null);
          setCountryLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [country, mounted]);

  const heroQueue = useMemo(() => tracks.slice(0, 20), [tracks]);
  const startWave = () => {
    haptic("medium");
    onOpenWave();
  };

  return (
    <div className="space-y-6 px-4 pb-4">
      {/* Приветствие по времени суток + имя — как в оригинале */}
      {greeting && (
        <p className="px-1 text-[15px] font-medium text-white/70" aria-live="polite">
          {greeting}
          {firstName ? <span className="text-white">, {firstName}</span> : null}
          <span className="text-white/50"> 👋</span>
        </p>
      )}

      {/* Hero: Мой поток */}
      <section aria-label="Мой поток">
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
                <Sparkles className="h-3.5 w-3.5" /> {t("hero_kicker")}
              </p>
              <h2 className="font-display mt-2 text-[26px] font-bold leading-none text-white">
                {t("hero_title")}
              </h2>
              <p className="mt-2 max-w-[220px] text-[13px] leading-snug text-white/80">
                {t("hero_sub")}
              </p>
            </div>
            <span className="flex h-14 w-14 shrink-0 items-center justify-center rounded-full bg-white text-black shadow-lg">
              <Play className="h-6 w-6 translate-x-[2px]" fill="currentColor" />
            </span>
          </div>
        </button>
      </section>

      {/* Продолжить слушать — последняя композиция из истории */}
      {mounted && lib.history[0] && (
        <section aria-label={t("home_continue")}>
          <h2 className="mb-3 flex items-center gap-2 text-[17px] font-semibold text-white">
            <History className="h-5 w-5 text-amber-300" />
            {t("home_continue")}
          </h2>
          <button
            type="button"
            onClick={() => {
              haptic("medium");
              playTrack(lib.history[0], lib.history);
            }}
            className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3 text-left transition-colors hover:bg-white/[0.06]"
          >
            <Artwork
              src={lib.history[0].artworkSmall}
              alt={lib.history[0].title}
              rounded="rounded-xl"
              className="h-14 w-14 shrink-0"
            />
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[14.5px] font-semibold text-white">{lib.history[0].title}</span>
              <span className="block truncate text-[12.5px] text-white/45">{lib.history[0].artist}</span>
            </span>
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-violet-500 to-blue-500 text-white">
              <Play className="h-4 w-4 translate-x-[1px]" fill="currentColor" />
            </span>
          </button>

          {/* Ярлыки-состояния: слушать вместе · серия · достижения */}
          <div className="scrollbar-none -mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-0.5">
            <GenreChip
              active={false}
              onClick={() => setRoomOpen(true)}
              label={`👥 ${t("listen_together")}`}
            />
            <GenreChip
              active={false}
              onClick={onOpenProfile}
              label={`🔥 ${t("home_streak").replace("{n}", String(lib.streakDays))}`}
            />
            <GenreChip
              active={false}
              onClick={onOpenProfile}
              label={`🏆 ${t("profile_achievements")} ${achDone}/${achievements.length}`}
            />
          </div>
        </section>
      )}

      {/* ad slot — первый экран, сразу после героя (премиум-инвентарь:
          у оригинала промо стояло ПЕРЕД секцией популярной музыки,
          а не в самом низу ленты) */}
      <AdSlot slot="home-feed" />

      {/* Топы по странам — официальные чарты Apple, сразу после героя.
          Страна по умолчанию следует за языком Telegram, выбор запоминается. */}
      <section aria-label={t("home_by_country")}>
        <h2 className="flex items-center gap-2 text-[17px] font-semibold text-white">
          <Globe className="h-5 w-5 text-sky-400" />
          {t("home_by_country")}
        </h2>
        <p className="mb-3 mt-0.5 text-[12px] text-white/35">
          {chartUpdated
            ? t("home_chart_updated").replace(
                "{date}",
                new Intl.DateTimeFormat(uiLang === "en" ? "en-GB" : uiLang, {
                  day: "numeric",
                  month: "short",
                }).format(new Date(chartUpdated))
              )
            : t("home_country_source")}
        </p>
        <div className="scrollbar-none -mx-4 mb-3 flex gap-2 overflow-x-auto px-4 pb-1">
          <GenreChip
            active={chartCountry === "auto"}
            onClick={() => settings.setChartCountry("auto")}
            label={`🌐 ${t("home_country_auto")}: ${COUNTRIES.find((c) => c.code === autoCountry)?.flag ?? ""}`}
          />
          <GenreChip active={country === "world"} onClick={() => settings.setChartCountry("world")} label={`🌍 ${t("home_country_global")}`} />
          {COUNTRIES.map((c) => (
            <GenreChip
              key={c.code}
              active={chartCountry !== "auto" && country === c.code}
              onClick={() => settings.setChartCountry(c.code)}
              label={`${c.flag} ${uiLang === "uk" && c.nameUk ? c.nameUk : c.name}`}
            />
          ))}
        </div>
        {country === "world" ? (
          <div className="space-y-0.5">
            {tracks.slice(0, 10).map((track, i) => (
              <TrackRow key={track.id} track={track} queue={tracks} rank={i + 1} />
            ))}
          </div>
        ) : countryLoading ? (
          <div className="space-y-2">
            {Array.from({ length: 6 }).map((_, i) => (
              <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                <Skeleton className="h-12 w-12 rounded-xl bg-white/[0.06]" />
                <div className="flex-1 space-y-2">
                  <Skeleton className="h-3.5 w-3/5 bg-white/[0.06]" />
                  <Skeleton className="h-3 w-2/5 bg-white/[0.04]" />
                </div>
              </div>
            ))}
          </div>
        ) : countryTracks.length > 0 ? (
          <div className="space-y-0.5">
            {countryTracks.map((track, i) => (
              <TrackRow key={track.id} track={track} queue={countryTracks} rank={i + 1} />
            ))}
          </div>
        ) : (
          <p className="rounded-2xl border border-white/[0.06] bg-white/[0.03] px-5 py-6 text-center text-[13px] text-white/45">
            {t("load_failed")}
          </p>
        )}
      </section>

      {/* Time range toggle */}
      <section aria-label="Период чарта" className="flex items-center justify-between gap-3">
        <h2 className="flex items-center gap-2 text-[17px] font-semibold text-white">
          <Flame className="h-5 w-5 text-violet-400" />
          {t("chart")}
        </h2>
        <div className="flex rounded-full border border-white/10 bg-white/[0.04] p-0.5">
          {TIME_RANGES.map((tr, i) => (
            <button
              key={tr}
              type="button"
              onClick={() => {
                haptic("light");
                setTime(tr);
              }}
              className={cn(
                "rounded-full px-3 py-1.5 text-[12px] font-medium transition-colors",
                time === tr ? "bg-white text-black" : "text-white/50 hover:text-white/80"
              )}
            >
              {t(TIME_KEYS[i])}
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
              <RefreshCcw className="h-4 w-4" /> {t("refresh")}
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
            {t("home_new")}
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

      {/* Недавнее — история прослушиваний, как в оригинале */}
      {mounted && lib.history.length > 1 && (
        <section aria-label={t("home_recent")}>
          <h2 className="mb-3 flex items-center gap-2 text-[17px] font-semibold text-white">
            <History className="h-5 w-5 text-sky-300" />
            {t("home_recent")}
          </h2>
          <div className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 pb-2">
            {lib.history.slice(1, 11).map((track) => (
              <button
                key={`recent-${track.id}`}
                type="button"
                onClick={() => playTrack(track, lib.history.slice(1, 11))}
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
            {t("home_radio")}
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
        </section>
      )}

      {/* ad slot under the feed, as in the original (hidden until enabled) */}
      <AdSlot slot="home-bottom" />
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
