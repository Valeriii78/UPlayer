"use client";

import { useEffect, useRef, useState } from "react";
import { Loader2, Search, SearchX } from "lucide-react";
import { Track, TrackSource } from "@/lib/types";
import { AUDIUS_GENRES, fetchTrending, searchTracks, genreLabel } from "@/lib/audius-client";
import { archivePopular, searchArchive } from "@/lib/archive-client";
import { TrackRow } from "@/components/volna/track-row";
import { Skeleton } from "@/components/ui/skeleton";
import { haptic } from "@/lib/telegram";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [...AUDIUS_GENRES.slice(0, 6), "lofi beats", "summer mix"];

const SOURCES: Array<{ id: TrackSource; label: string }> = [
  { id: "audius", label: "Audius" },
  { id: "archive", label: "Архив" },
];

export function SearchTab() {
  const [source, setSource] = useState<TrackSource>("audius");
  const [raw, setRaw] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Track[]>([]);
  const [fallback, setFallback] = useState<{ source: TrackSource; tracks: Track[] }>({
    source: "audius",
    tracks: [],
  });
  const [loading, setLoading] = useState(false);
  const [notFound, setNotFound] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // debounce raw -> run the search inside a timer callback (no sync setState in effects)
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
      const request = source === "archive" ? searchArchive(q, 40) : searchTracks(q, 40);
      request
        .then((tracks) => {
          if (controller.signal.aborted) return;
          setResults(tracks);
          setNotFound(tracks.length === 0);
        })
        .catch(() => {
          if (!controller.signal.aborted) setNotFound(true);
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 400);
    return () => {
      clearTimeout(t);
    };
  }, [raw, source]);

  // load source-specific suggestions (shown when input is empty)
  useEffect(() => {
    let cancelled = false;
    const request = source === "archive" ? archivePopular(12) : fetchTrending({ limit: 10 });
    request
      .then((tracks) => !cancelled && setFallback({ source, tracks }))
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [source]);

  const showSuggestions = !query;

  return (
    <div className="space-y-5 px-4 pb-4">
      {/* source switcher */}
      <div className="flex items-center gap-3">
        <span className="shrink-0 text-[11px] font-semibold uppercase tracking-[0.16em] text-white/35">Источник</span>
        <div className="flex flex-1 rounded-full border border-white/10 bg-white/[0.04] p-0.5" role="tablist" aria-label="Источник музыки">
          {SOURCES.map((s) => (
            <button
              key={s.id}
              type="button"
              role="tab"
              aria-selected={source === s.id}
              onClick={() => {
                haptic("light");
                setSource(s.id);
              }}
              className={cn(
                "h-8 flex-1 rounded-full text-[12.5px] font-medium transition-colors",
                source === s.id ? "bg-white text-black" : "text-white/50 hover:text-white/85"
              )}
            >
              {s.label}
            </button>
          ))}
        </div>
      </div>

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
                  {AUDIUS_GENRES.includes(s as (typeof AUDIUS_GENRES)[number])
                    ? genreLabel(s)
                    : s}
                </button>
              ))}
            </div>
          </section>

          <section aria-label="Сейчас слушают">
            <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-white/40">
              {source === "audius" ? "Сейчас в топе" : "Популярное в архиве"}
            </h3>
            {fallback.source === source && fallback.tracks.length > 0 ? (
              <div className="space-y-0.5">
                {fallback.tracks.map((track) => (
                  <TrackRow key={track.id} track={track} queue={fallback.tracks} />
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
          <p className="max-w-[280px] text-[13px] leading-snug text-white/40">
            {source === "audius"
              ? "Попробуйте изменить запрос или проверить раскладку — поиск работает по всему каталогу Audius"
              : "Попробуйте изменить запрос — поиск идёт по свободным коллекциям Internet Archive (netlabels, живые концерты, свободная музыка)"}
          </p>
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
