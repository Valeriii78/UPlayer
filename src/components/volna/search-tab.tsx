"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search, SearchX } from "lucide-react";
import { Track } from "@/lib/types";
import { AUDIUS_GENRES, fetchTrending, searchTracks, genreLabel } from "@/lib/audius-client";
import { archivePopular, searchArchive } from "@/lib/archive-client";
import { jamendoPopular, probeJamendo, searchJamendo } from "@/lib/jamendo-client";
import { probeSoundCloud, searchSoundCloud, soundCloudPopular } from "@/lib/soundcloud-client";
import { deezerChart, probeDeezer, searchDeezer } from "@/lib/deezer-client";
import { probeYoutube, searchYoutube } from "@/lib/youtube-client";
import { TrackRow } from "@/components/volna/track-row";
import { Skeleton } from "@/components/ui/skeleton";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [...AUDIUS_GENRES.slice(0, 6), "lofi beats", "summer mix"];

const EMPTY_HINT =
  "Попробуйте изменить запрос или проверить раскладку — поиск идёт сразу по всем каталогам";

/**
 * Sources are intentionally invisible in the UI: the user types one query and
 * gets a single merged list. Availability probes only decide which catalogs
 * join the search under the hood.
 */
function mergeBatches(batches: Track[][], limit = 60): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  const keyOf = (t: Track) =>
    `${t.title.toLowerCase().replace(/\s+/g, " ")}|${t.artist.toLowerCase().replace(/\s+/g, " ")}`;
  const unknownArtist = (t: Track) =>
    t.artist === "Неизвестный исполнитель" || t.artist === "Unknown" || t.artist === "";

  const max = Math.max(0, ...batches.map((b) => b.length));
  for (let i = 0; i < max; i += 1) {
    for (const batch of batches) {
      const t = batch[i];
      if (!t) continue;
      const idKey = `${t.source}:${t.id}`;
      const fuzzyKey = unknownArtist(t) ? null : keyOf(t);
      if (seen.has(idKey) || (fuzzyKey && seen.has(fuzzyKey))) continue;
      seen.add(idKey);
      if (fuzzyKey) seen.add(fuzzyKey);
      out.push(t);
      if (out.length >= limit) return out;
    }
  }
  return out;
}

export function SearchTab() {
  const [jamendoOn, setJamendoOn] = useState(false);
  const [scOn, setScOn] = useState(false);
  const [dzOn, setDzOn] = useState(false);
  const [ytOn, setYtOn] = useState(false);
  const [raw, setRaw] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Track[]>([]);
  const [fallback, setFallback] = useState<Track[]>([]);
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Runtime availability probes: SoundCloud discovers its client id, Deezer
  // checks reachability, YouTube needs a configured Piped server. None of
  // this is surfaced to the user — it only widens the hidden catalog.
  useEffect(() => {
    let cancelled = false;
    probeJamendo().then((on) => !cancelled && setJamendoOn(on)).catch(() => undefined);
    probeSoundCloud().then((on) => !cancelled && setScOn(on)).catch(() => undefined);
    probeDeezer().then((on) => !cancelled && setDzOn(on)).catch(() => undefined);
    probeYoutube().then((on) => !cancelled && setYtOn(on)).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, []);

  // debounce raw -> run the unified search inside a timer callback (no sync setState in effects)
  useEffect(() => {
    const t = setTimeout(() => {
      const q = raw.trim();
      setQuery(q);
      if (!q) {
        setResults([]);
        setNotFound(false);
        setLoading(false);
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      // order matters: full-track sources first, 30-sec previews and niche archives last
      const requests: Array<Promise<Track[]>> = [
        searchTracks(q, 30),
        ...(scOn ? [searchSoundCloud(q, 25)] : []),
        ...(ytOn ? [searchYoutube(q, 25)] : []),
        ...(jamendoOn ? [searchJamendo(q, 20)] : []),
        ...(dzOn ? [searchDeezer(q, 25)] : []),
        searchArchive(q, 12),
      ];
      Promise.allSettled(requests)
        .then((settled) => {
          if (controller.signal.aborted) return;
          const batches = settled.map((r) => (r.status === "fulfilled" ? r.value : []));
          const merged = mergeBatches(batches);
          setResults(merged);
          setNotFound(merged.length === 0);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 400);
    return () => {
      clearTimeout(t);
    };
  }, [raw, scOn, ytOn, jamendoOn, dzOn]);

  // popular picks shown when the input is empty — merged across live sources
  useEffect(() => {
    let cancelled = false;
    const requests: Array<Promise<Track[]>> = [
      fetchTrending({ limit: 12 }),
      ...(scOn ? [soundCloudPopular(10)] : []),
      ...(ytOn ? [searchYoutube("top hits", 10)] : []),
      ...(jamendoOn ? [jamendoPopular(10)] : []),
      ...(dzOn ? [deezerChart(10)] : []),
      archivePopular(10),
    ];
    Promise.allSettled(requests)
      .then((settled) => {
        if (cancelled) return;
        const batches = settled.map((r) => (r.status === "fulfilled" ? r.value : []));
        setFallback(mergeBatches(batches, 30));
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [scOn, ytOn, jamendoOn, dzOn]);

  const showSuggestions = !query;

  return (
    <div className="space-y-5 px-4 pb-4">
      <div className="relative">
        <Search className="pointer-events-none absolute left-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 text-white/35" />
        <input
          ref={inputRef}
          type="search"
          inputMode="search"
          value={raw}
          onChange={(e) => setRaw(e.target.value)}
          placeholder="Трек, артист или жанр…"
          aria-label="Поиск музыки"
          className={cn(
            "h-12 w-full rounded-2xl border border-white/[0.08] bg-white/[0.05] pl-11 pr-11 text-[15px] text-white",
            "placeholder:text-white/30 focus:outline-none focus:border-violet-500/60 focus:bg-white/[0.07]",
            "transition-colors [&::-webkit-search-cancel-button]:hidden"
          )}
        />
        {loading && (
          <Loader2 className="absolute right-4 top-1/2 h-[18px] w-[18px] -translate-y-1/2 animate-spin text-violet-400" />
        )}
      </div>

      {showSuggestions && (
        <>
          <section aria-label="Популярные запросы">
            <h3 className="mb-2.5 text-[13px] font-semibold uppercase tracking-wider text-white/40">
              Популярные запросы
            </h3>
            <div className="flex flex-wrap gap-2">
              {SUGGESTIONS.map((s) => (
                <button
                  key={s}
                  type="button"
                  onClick={() => {
                    haptic("light");
                    setRaw(s);
                  }}
                  className="rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[12.5px] text-white/60 transition-colors hover:text-white"
                >
                  {AUDIUS_GENRES.includes(s as (typeof AUDIUS_GENRES)[number]) ? genreLabel(s) : s}
                </button>
              ))}
            </div>
          </section>

          <section aria-label="Сейчас слушают">
            <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-white/40">
              Популярно сейчас
            </h3>
            {fallback.length > 0 ? (
              <div className="space-y-0.5">
                {fallback.map((track) => (
                  <TrackRow key={track.id} track={track} queue={fallback} />
                ))}
              </div>
            ) : (
              <div className="space-y-2">
                {Array.from({ length: 5 }).map((_, i) => (
                  <div key={i} className="flex items-center gap-3 px-3 py-2.5">
                    <Skeleton className="h-12 w-12 rounded-xl bg-white/[0.06]" />
                    <div className="flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-1/2 bg-white/[0.06]" />
                      <Skeleton className="h-3 w-1/3 bg-white/[0.04]" />
                    </div>
                  </div>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      {!showSuggestions && notFound && !loading && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-6 py-12 text-center">
          <SearchX className="h-8 w-8 text-white/25" />
          <p className="text-[15px] font-medium text-white/70">Ничего не найдено</p>
          <p className="max-w-[280px] text-[13px] leading-snug text-white/40">{EMPTY_HINT}</p>
        </div>
      )}

      {!showSuggestions && (
        <section aria-label="Результаты поиска" className="space-y-0.5">
          {results.map((track) => (
            <TrackRow key={track.id} track={track} queue={results} />
          ))}
        </section>
      )}
    </div>
  );
}
