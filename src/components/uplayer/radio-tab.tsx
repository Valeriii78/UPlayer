"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import {
  CloudRain,
  Flame,
  Leaf,
  Loader2,
  Mountain,
  Music,
  Radio as RadioIcon,
  RefreshCcw,
  Volume2,
  Waves,
  Wind,
} from "lucide-react";
import { Track } from "@/lib/types";
import { radioCountries, stationsByCountry, stationsByTag, topStations } from "@/lib/radio-client";
import { RadioCountry } from "@/lib/radio";
import { TrackRow } from "@/components/uplayer/track-row";
import { TimerCard } from "@/components/uplayer/timer-card";
import { Skeleton } from "@/components/ui/skeleton";
import { useLibrary } from "@/lib/store/library";
import { usePlayer } from "@/lib/store/player";
import { resolveLang, useSettings } from "@/lib/store/settings";
import {
  RelaxScene,
  anySceneActive,
  isSceneActive,
  setSceneActive,
  setSceneVolume,
  stopAllScenes,
} from "@/lib/relax";
import { relaxMelodies } from "@/lib/relax-music";
import { useT } from "@/lib/i18n";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

const GENRE_TAGS = [
  { tag: "", key: "genre_all" },
  { tag: "pop", key: null },
  { tag: "rock", key: null },
  { tag: "dance", key: null },
  { tag: "electro", key: null },
  { tag: "lofi", key: null },
  { tag: "jazz", key: null },
  { tag: "chill", key: null },
  { tag: "hip hop", key: null },
  { tag: "classical", key: null },
  { tag: "80s", key: null },
  { tag: "90s", key: null },
  { tag: "blues", key: null },
  { tag: "reggae", key: null },
  { tag: "news", key: null },
];

const SCENES: Array<{ id: RelaxScene; labelKey: string; icon: typeof Flame }> = [
  { id: "rain", labelKey: "relax_rain", icon: CloudRain },
  { id: "thunder", labelKey: "relax_thunder", icon: CloudRain },
  { id: "fire", labelKey: "relax_fire", icon: Flame },
  { id: "waterfall", labelKey: "relax_waterfall", icon: Mountain },
  { id: "ocean", labelKey: "relax_ocean", icon: Waves },
  { id: "wind", labelKey: "relax_wind", icon: Wind },
];

type RadioMode = "stations" | "relax";

export function RadioTab() {
  const t = useT();
  const [mode, setMode] = useState<RadioMode>("stations");
  return (
    <div className="space-y-5 px-4 pb-4">
      <div className="grid grid-cols-2 gap-2" role="tablist" aria-label="Режим радио">
        {(["stations", "relax"] as RadioMode[]).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              haptic("light");
              setMode(m);
            }}
            className={cn(
              "flex min-h-[44px] items-center justify-center gap-2 rounded-2xl border text-[13px] font-medium transition-all focus-visible:outline-none",
              mode === m
                ? "border-transparent bg-gradient-to-r from-violet-500 to-blue-500 text-white shadow-[0_8px_24px_-8px_rgba(109,90,230,0.6)]"
                : "border-white/[0.08] bg-white/[0.04] text-white/55 hover:text-white/85"
            )}
          >
            {m === "stations" ? <RadioIcon className="h-4 w-4" /> : <Leaf className="h-4 w-4" />}
            {m === "stations" ? t("radio_stations") : t("radio_relax")}
          </button>
        ))}
      </div>

      {mode === "stations" ? <StationsSection /> : <RelaxSection />}

      <TimerCard />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Stations: genre chips + country filter -> up to 60 live stations
// ---------------------------------------------------------------------------
function StationsSection() {
  const t = useT();
  const [tag, setTag] = useState<string>("");
  const [country, setCountry] = useState<string>("");
  const [countries, setCountries] = useState<RadioCountry[]>([]);
  const [stations, setStations] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const registerStation = useLibrary((s) => s.registerStation);
  const current = usePlayer((s) => s.current);
  // country names follow the UI language (uk/ru, else English)
  const lang = useSettings((s) => resolveLang(s));

  useEffect(() => {
    radioCountries(lang)
      .then((c) => setCountries(c))
      .catch(() => undefined);
  }, [lang]);

  const load = useCallback(async (tagFilter: string, countryCode: string) => {
    setLoading(true);
    setError(null);
    try {
      let list: Track[];
      if (countryCode) {
        list = await stationsByCountry(countryCode, 60);
      } else if (tagFilter) {
        list = await stationsByTag(tagFilter, 60);
      } else {
        list = await topStations(60);
      }
      setStations(list);
      if (list.length === 0) setError(t("radio_empty"));
    } catch {
      setError(t("load_failed"));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(tag, country);
  }, [load, tag, country]);

  // gamification: count listened stations
  useEffect(() => {
    if (current?.source === "radio" && current.id.startsWith("radio:")) {
      registerStation(current.id);
    }
  }, [current, registerStation]);

  const countryName = useMemo(() => {
    if (!country) return null;
    return countries.find((c) => c.code === country)?.name ?? country;
  }, [country, countries]);

  return (
    <>
      <p className="text-[12.5px] leading-snug text-white/35">{t("radio_hint")}</p>

      {/* genre chips */}
      <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5">
        {GENRE_TAGS.map(({ tag: g }) => (
          <button
            key={g || "all"}
            type="button"
            onClick={() => {
              haptic("light");
              setTag(g);
            }}
            className={cn(
              "shrink-0 rounded-full border px-3.5 py-1.5 text-[12.5px] font-medium capitalize transition-colors focus-visible:outline-none",
              tag === g
                ? "border-transparent bg-gradient-to-r from-violet-500 to-blue-500 text-white"
                : "border-white/10 bg-white/[0.04] text-white/55 hover:text-white/85"
            )}
          >
            {g || t("genre_all")}
          </button>
        ))}
      </div>

      {/* country filter */}
      <div className="relative">
        <select
          value={country}
          onChange={(e) => {
            haptic("light");
            setCountry(e.target.value);
          }}
          aria-label={t("radio_countries")}
          className="h-11 w-full appearance-none rounded-2xl border border-white/[0.08] bg-white/[0.05] px-4 text-[14px] text-white focus:outline-none focus:border-violet-500/60"
        >
          <option value="" className="bg-[#15131C]">
            {t("radio_country_all")}
          </option>
          {countries.map((c) => (
            <option key={c.code} value={c.code} className="bg-[#15131C]">
              {c.name} · {c.stationcount}
            </option>
          ))}
        </select>
        <span className="pointer-events-none absolute right-4 top-1/2 -translate-y-1/2 text-white/35">▾</span>
      </div>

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
      ) : error && stations.length === 0 ? (
        <div className="flex flex-col items-center gap-3 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-6 py-10 text-center">
          <p className="text-sm text-white/60">{error}</p>
          <button
            type="button"
            onClick={() => void load(tag, country)}
            className="flex items-center gap-2 rounded-full bg-white/[0.08] px-4 py-2 text-[13px] font-medium text-white transition-colors hover:bg-white/[0.14]"
          >
            <RefreshCcw className="h-4 w-4" /> {t("refresh")}
          </button>
        </div>
      ) : (
        <section aria-label={t("radio_stations")}>
          {countryName && (
            <p className="mb-2 text-[12px] font-medium uppercase tracking-wider text-violet-300/70">
              {countryName} · {stations.length}
            </p>
          )}
          <div className="space-y-0.5">
            {stations.map((station) => (
              <TrackRow key={station.id} track={station} queue={stations} />
            ))}
          </div>
        </section>
      )}
    </>
  );
}

// ---------------------------------------------------------------------------
// Relax: synthesized nature sound mixer (Web Audio)
// ---------------------------------------------------------------------------
function RelaxSection() {
  const t = useT();
  const [, force] = useState(0);
  const [volumes, setVolumes] = useState<Record<string, number>>({});
  const registerRelax = useLibrary((s) => s.registerRelax);

  // relax gamification: +1 minute for every minute of active scenes
  useEffect(() => {
    let ticks = 0;
    const id = setInterval(() => {
      ticks += 1;
      if (ticks % 60 === 0 && anySceneActive()) registerRelax(1);
    }, 1000);
    return () => clearInterval(id);
  }, [registerRelax]);

  const toggleScene = (scene: RelaxScene) => {
    haptic("medium");
    const on = !isSceneActive(scene);
    setSceneActive(scene, on);
    if (on && volumes[scene] !== undefined) setSceneVolume(scene, volumes[scene]);
    force((x) => x + 1);
  };

  const changeVolume = (scene: RelaxScene, v: number) => {
    setVolumes((prev) => ({ ...prev, [scene]: v }));
    setSceneVolume(scene, v);
  };

  return (
    <div className="space-y-4">
      <p className="text-[12.5px] leading-snug text-white/35">{t("relax_hint")}</p>

      <div className="grid grid-cols-2 gap-2.5">
        {SCENES.map(({ id, labelKey, icon: Icon }) => {
          const on = isSceneActive(id);
          return (
            <div
              key={id}
              className={cn(
                "rounded-2xl border p-3.5 transition-colors",
                on
                  ? "border-violet-500/40 bg-gradient-to-br from-violet-500/15 to-blue-500/15"
                  : "border-white/[0.07] bg-white/[0.03]"
              )}
            >
              <button
                type="button"
                onClick={() => toggleScene(id)}
                className="flex w-full items-center gap-3 text-left focus-visible:outline-none"
                aria-pressed={on}
              >
                <span
                  className={cn(
                    "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl transition-colors",
                    on ? "bg-gradient-to-br from-violet-500 to-blue-500 text-white" : "bg-white/[0.06] text-white/50"
                  )}
                >
                  <Icon className="h-5 w-5" />
                </span>
                <span className={cn("text-[14px] font-medium", on ? "text-white" : "text-white/65")}>
                  {t(labelKey)}
                </span>
              </button>
              {on && (
                <div className="mt-3 flex items-center gap-2">
                  <Volume2 className="h-3.5 w-3.5 shrink-0 text-white/40" />
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={Math.round((volumes[id] ?? 0.8) * 100)}
                    onChange={(e) => changeVolume(id, Number(e.target.value) / 100)}
                    aria-label={`${t(labelKey)} — volume`}
                    className="h-1 w-full accent-violet-400"
                  />
                </div>
              )}
            </div>
          );
        })}
      </div>

      {anySceneActive() && (
        <button
          type="button"
          onClick={() => {
            haptic("medium");
            stopAllScenes();
            force((x) => x + 1);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-2xl border border-white/[0.08] bg-white/[0.04] py-3 text-[13.5px] font-medium text-white/70 transition-colors hover:text-white"
        >
          <Loader2 className="hidden h-4 w-4" />
          {t("relax_stop_all")}
        </button>
      )}

      <MelodiesSection />
    </div>
  );
}

// ---------------------------------------------------------------------------
// Relax melodies: real calm music (ambient / meditation / chillout / piano)
// that plays through the regular player — the «релакс-мелодии» from the spec.
// ---------------------------------------------------------------------------
function MelodiesSection() {
  const t = useT();
  const [tracks, setTracks] = useState<Track[]>([]);
  const [loading, setLoading] = useState(true);
  const [failed, setFailed] = useState(false);
  const registerRelax = useLibrary((s) => s.registerRelax);

  useEffect(() => {
    let cancelled = false;
    relaxMelodies(40)
      .then((list) => {
        if (cancelled) return;
        setTracks(list);
        setFailed(list.length === 0);
        setLoading(false);
      })
      .catch(() => {
        if (!cancelled) {
          setFailed(true);
          setLoading(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  // melodies count towards the relax gamification timer too: +1 minute for
  // every minute a melody from this list is playing (same as nature scenes)
  useEffect(() => {
    if (tracks.length === 0) return;
    const id = setInterval(() => {
      const cur = usePlayer.getState().current;
      if (cur && tracks.some((tr) => tr.id === cur.id)) registerRelax(1);
    }, 60000);
    return () => clearInterval(id);
  }, [tracks, registerRelax]);

  if (loading) {
    return (
      <div className="space-y-2">
        <SectionHeader t={t} />
        {Array.from({ length: 5 }).map((_, i) => (
          <div key={i} className="flex items-center gap-3 px-3 py-2.5">
            <Skeleton className="h-12 w-12 rounded-xl bg-white/[0.06]" />
            <div className="flex-1 space-y-2">
              <Skeleton className="h-3.5 w-3/5 bg-white/[0.06]" />
              <Skeleton className="h-3 w-2/5 bg-white/[0.04]" />
            </div>
          </div>
        ))}
      </div>
    );
  }

  if (failed) return null;

  return (
    <section aria-label={t("relax_melodies")}>
      <SectionHeader t={t} />
      {/* playing a melody silences the nature sounds — no overlapping audio */}
      <div
        className="space-y-0.5"
        onClickCapture={() => {
          if (anySceneActive()) {
            stopAllScenes();
          }
        }}
      >
        {tracks.map((track) => (
          <TrackRow key={track.id} track={track} queue={tracks} />
        ))}
      </div>
    </section>
  );
}

function SectionHeader({ t }: { t: (k: string) => string }) {
  return (
    <div className="flex items-center gap-2 pt-2">
      <Music className="h-4 w-4 text-violet-300" />
      <p className="text-[13.5px] font-semibold text-white">{t("relax_melodies")}</p>
      <p className="ml-auto text-[11.5px] text-white/35">{t("relax_melodies_hint")}</p>
    </div>
  );
}
