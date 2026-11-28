"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ClipboardPaste, Loader2, Search, SearchX } from "lucide-react";
import { Track, TrackSource, SOURCE_LABELS } from "@/lib/types";
import { AUDIUS_GENRES, fetchTrending, searchTracks, genreLabel } from "@/lib/audius-client";
import { archivePopular, searchArchive } from "@/lib/archive-client";
import { jamendoPopular, probeJamendo, searchJamendo } from "@/lib/jamendo-client";
import { probeSoundCloud, searchSoundCloud, soundCloudPopular } from "@/lib/soundcloud-client";
import { deezerChart, searchDeezer, searchDeezerArtist } from "@/lib/deezer-client";
import { probeYoutube, searchYoutube } from "@/lib/youtube-client";
import { resolveLink } from "@/lib/resolve-link";
import { TrackRow } from "@/components/uplayer/track-row";
import { ArtistSheet, ArtistInfo } from "@/components/uplayer/artist-sheet";
import { Artwork } from "@/components/uplayer/artwork";
import { Skeleton } from "@/components/ui/skeleton";
import { haptic } from "@/lib/telegram";
import { useSettings } from "@/lib/store/settings";
import { usePlayer } from "@/lib/store/player";
import { toast } from "sonner";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

const SUGGESTIONS = [...AUDIUS_GENRES.slice(0, 6), "lofi beats", "summer mix"];
const HISTORY_KEY = "uplayer-search-history";

/**
 * One query — all connected sources. Per-source counters («Все · 31 /
 * YouTube · 22 · SoundCloud · 9») like the original, honest «Временно
 * недоступны: …» line, search history, paste-a-link and the artist card
 * (photo + monthly listeners) above the results.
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

const SOURCE_ORDER: TrackSource[] = ["youtube", "soundcloud", "audius", "deezer", "jamendo", "archive", "itunes"];

export function SearchTab() {
  const t = useT();
  const hidePreviews = useSettings((s) => s.hidePreviews);
  const playTrack = usePlayer((s) => s.playTrack);

  const [jamendoOn, setJamendoOn] = useState(false);
  const [scOn, setScOn] = useState(false);
  const [ytOn, setYtOn] = useState(false);
  const [raw, setRaw] = useState("");
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<Track[]>([]);
  const [fallback, setFallback] = useState<Track[]>([]);
  const [failed, setFailed] = useState<string[]>([]);
  const [filter, setFilter] = useState<TrackSource | "all">("all");
  const [loading, setLoading] = useState(false);
  const [history, setHistory] = useState<string[]>([]);
  const [artist, setArtist] = useState<ArtistInfo | null>(null);
  const [artistOpen, setArtistOpen] = useState(false);
  const [resolving, setResolving] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);
  const abortRef = useRef<AbortController | null>(null);

  // Runtime availability probes — decide which catalogs join the search under the hood.
  // NOTE: Deezer has no probe on purpose — api.deezer.com is called by the
  // BROWSER directly (our server IP is banned by Akamai, users' phones are
  // not), so a server-side probe would hide a source that works fine on the
  // device. If Deezer fails on the device, it honestly lands in the
  // "Временно недоступны" line instead.
  useEffect(() => {
    let cancelled = false;
    probeJamendo().then((on) => !cancelled && setJamendoOn(on)).catch(() => undefined);
    probeSoundCloud().then((on) => !cancelled && setScOn(on)).catch(() => undefined);
    probeYoutube().then((on) => !cancelled && setYtOn(on)).catch(() => undefined);
    try {
      const saved = JSON.parse(
        localStorage.getItem(HISTORY_KEY) ?? localStorage.getItem("volna-search-history") ?? "[]"
      ) as string[];
      if (Array.isArray(saved)) setHistory(saved.slice(0, 8));
    } catch {
      // ignore broken history
    }
    return () => {
      cancelled = true;
    };
  }, []);

  const rememberQuery = (q: string) => {
    setHistory((prev) => {
      const next = [q, ...prev.filter((x) => x !== q)].slice(0, 8);
      try {
        localStorage.setItem(HISTORY_KEY, JSON.stringify(next));
      } catch {
        // private mode — history stays in memory only
      }
      return next;
    });
  };

  const clearHistory = () => {
    setHistory([]);
    try {
      localStorage.removeItem(HISTORY_KEY);
    } catch {
      // ignore
    }
  };

  // debounce raw -> run the unified search inside a timer callback (no sync setState in effects)
  useEffect(() => {
    const t2 = setTimeout(() => {
      const q = raw.trim();
      setQuery(q);
      setFilter("all");
      setArtist(null);
      if (!q) {
        setResults([]);
        setFailed([]);
        setLoading(false);
        return;
      }
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;

      setLoading(true);
      // order matters: full-track sources first, 30-sec previews and niche archives last
      const entries: Array<{ id: TrackSource; label: string; run: Promise<Track[]> }> = [
        { id: "audius", label: SOURCE_LABELS.audius, run: searchTracks(q, 30) },
        ...(scOn ? [{ id: "soundcloud" as const, label: SOURCE_LABELS.soundcloud, run: searchSoundCloud(q, 25) }] : []),
        ...(ytOn ? [{ id: "youtube" as const, label: SOURCE_LABELS.youtube, run: searchYoutube(q, 25) }] : []),
        ...(jamendoOn ? [{ id: "jamendo" as const, label: SOURCE_LABELS.jamendo, run: searchJamendo(q, 20) }] : []),
        { id: "deezer", label: SOURCE_LABELS.deezer, run: searchDeezer(q, 25) },
        { id: "archive", label: SOURCE_LABELS.archive, run: searchArchive(q, 12) },
      ];
      Promise.allSettled(entries.map((e) => e.run)).then((settled) => {
        if (controller.signal.aborted) return;
        const batches: Track[][] = [];
        const failedSources: string[] = [];
        settled.forEach((r, i) => {
          const entry = entries[i];
          if (r.status === "fulfilled") {
            batches.push(r.value);
          } else {
            failedSources.push(entry.label);
          }
        });
        setResults(mergeBatches(batches));
        setFailed(failedSources);
        setLoading(false);
        if (q.length >= 2) {
          rememberQuery(q);
          // artist card above the results (Deezer: photo + monthly listeners)
          searchDeezerArtist(q)
            .then((a) => {
              if (!controller.signal.aborted && a) {
                setArtist({ id: String(a.id), name: a.name, picture: a.picture_big || a.picture_medium || null, fans: a.nb_fan });
              }
            })
            .catch(() => undefined);
        }
      });
    }, 400);
    return () => {
      clearTimeout(t2);
    };
  }, [raw, scOn, ytOn, jamendoOn]);

  // popular picks shown when the input is empty — merged across live sources
  useEffect(() => {
    let cancelled = false;
    const requests: Array<Promise<Track[]>> = [
      fetchTrending({ limit: 12 }),
      ...(scOn ? [soundCloudPopular(10)] : []),
      ...(ytOn ? [searchYoutube("top hits", 10)] : []),
      ...(jamendoOn ? [jamendoPopular(10)] : []),
      deezerChart(10),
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
  }, [scOn, ytOn, jamendoOn]);

  const pasteFromClipboard = async () => {
    haptic("light");
    setResolving(true);
    try {
      let text = "";
      try {
        text = (await navigator.clipboard.readText()).trim();
      } catch {
        toast.error(t("search_link_empty"));
        return;
      }
      if (!text) {
        toast.error(t("search_link_empty"));
        return;
      }
      const res = await resolveLink(text);
      if (res.kind === "track") {
        playTrack(res.track, [res.track]);
        toast.success(t("search_link_parsed"));
      } else if (res.kind === "tracks") {
        playTrack(res.tracks[0], res.tracks);
        toast.success(t("search_link_parsed"));
      } else if (res.kind === "playlist") {
        toast.info(t("search_link_playlist"));
      } else if (res.kind === "unsupported") {
        toast.info(t("search_link_unsupported"));
      } else {
        toast.error(t("search_link_failed"));
      }
    } finally {
      setResolving(false);
    }
  };

  const { counts, visible } = useMemo(() => {
    const counts: Array<{ id: TrackSource; n: number }> = [];
    const hide = (x: Track) => hidePreviews && x.previewOnly;
    if (query) {
      const map = new Map<TrackSource, number>();
      for (const tr of results) {
        if (hide(tr)) continue;
        map.set(tr.source, (map.get(tr.source) ?? 0) + 1);
      }
      for (const src of SOURCE_ORDER) {
        const n = map.get(src);
        if (n) counts.push({ id: src, n });
      }
      const total = counts.reduce((acc, c) => acc + c.n, 0);
      const list = filter === "all" ? results.filter((x) => !hide(x)) : results.filter((x) => x.source === filter && !hide(x));
      return { counts, visible: { total, list } };
    }
    const list = fallback.filter((x) => !hide(x));
    return { counts, visible: { total: list.length, list } };
  }, [results, fallback, filter, query, hidePreviews]);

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
          placeholder={t("search_placeholder")}
          aria-label={t("tab_search")}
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

      {/* honest per-source failure line, as in the original */}
      {query && !loading && failed.length > 0 && (
        <p className="text-[12px] leading-snug text-white/40">
          {t("search_unavailable").replace("{list}", failed.join(", "))}
        </p>
      )}

      {/* artist card — photo + monthly listeners, as in the original */}
      {query && !loading && artist && (
        <button
          type="button"
          onClick={() => {
            haptic("light");
            setArtistOpen(true);
          }}
          className="flex w-full items-center gap-4 rounded-2xl border border-white/[0.08] bg-white/[0.04] p-3 text-left transition-colors hover:bg-white/[0.07]"
        >
          <Artwork src={artist.picture} alt="" decorative rounded="rounded-full" className="h-14 w-14 shrink-0" />
          <div className="min-w-0 flex-1">
            <p className="text-[10px] font-semibold uppercase tracking-wider text-white/40">{t("search_artist")}</p>
            <p className="truncate text-[16px] font-semibold text-white">{artist.name}</p>
            {/* the mirror path has no fans count — hide the line instead of «undefined listeners» */}
            <p className="text-[12px] text-white/45">
              {artist.fans ? `${fmtFansShort(artist.fans)} ${t("artist_listeners")}` : "Deezer"}
            </p>
          </div>
        </button>
      )}

      {/* per-source counters: Все (31) · YouTube (22) · SoundCloud (9) */}
      {query && !loading && counts.length > 1 && (
        <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4 pb-0.5" role="tablist" aria-label="Фильтр источников">
          <SourceChip
            key="all"
            active={filter === "all"}
            label={t("filter_all")}
            count={visible.total}
            onClick={() => {
              haptic("light");
              setFilter("all");
            }}
          />
          {counts.map((c) => (
            <SourceChip
              key={c.id}
              active={filter === c.id}
              label={SOURCE_LABELS[c.id]}
              count={c.n}
              onClick={() => {
                haptic("light");
                setFilter(c.id);
              }}
            />
          ))}
        </div>
      )}

      {showSuggestions && (
        <>
          {/* paste-a-link, like the original's dashed button */}
          <button
            type="button"
            onClick={() => void pasteFromClipboard()}
            disabled={resolving}
            className={cn(
              "flex w-full items-center gap-3 rounded-2xl border border-dashed border-white/20 bg-white/[0.02] p-3.5 text-left",
              "transition-colors hover:border-violet-500/50 hover:bg-white/[0.04] disabled:opacity-50"
            )}
          >
            {resolving ? (
              <Loader2 className="h-5 w-5 shrink-0 animate-spin text-violet-400" />
            ) : (
              <ClipboardPaste className="h-5 w-5 shrink-0 text-white/50" />
            )}
            <span className="min-w-0">
              <span className="block truncate text-[14px] font-medium text-white/85">{t("search_paste_link")}</span>
              <span className="block truncate text-[12px] text-white/40">{t("search_paste_sub")}</span>
            </span>
          </button>

          {history.length > 0 && (
            <section aria-label={t("search_history")}>
              <div className="mb-2 flex items-center justify-between">
                <h3 className="text-[13px] font-semibold uppercase tracking-wider text-white/40">
                  {t("search_history")}
                </h3>
                <button
                  type="button"
                  onClick={clearHistory}
                  className="text-[12px] text-white/40 transition-colors hover:text-white/80"
                >
                  {t("search_history_clear")}
                </button>
              </div>
              <div className="flex flex-wrap gap-2">
                {history.map((q) => (
                  <button
                    key={q}
                    type="button"
                    onClick={() => {
                      haptic("light");
                      setRaw(q);
                    }}
                    className="rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-[12.5px] text-white/60 transition-colors hover:text-white"
                  >
                    {q}
                  </button>
                ))}
              </div>
            </section>
          )}

          <section aria-label={t("search_popular_now")}>
            <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-white/40">
              {t("search_popular_now")}
            </h3>
            {fallback.length > 0 ? (
              <div className="space-y-0.5">
                {fallback
                  .filter((x) => !(hidePreviews && x.previewOnly))
                  .map((track) => (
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

      {!showSuggestions && !loading && visible.total === 0 && (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-6 py-12 text-center">
          <SearchX className="h-8 w-8 text-white/25" />
          <p className="text-[15px] font-medium text-white/70">{t("search_nothing")}</p>
          <p className="max-w-[280px] text-[13px] leading-snug text-white/40">{t("search_hint")}</p>
        </div>
      )}

      {!showSuggestions && visible.total > 0 && (
        <section aria-label="Результаты поиска" className="space-y-0.5">
          {visible.list.map((track) => (
            <TrackRow key={track.id} track={track} queue={visible.list} />
          ))}
        </section>
      )}

      <ArtistSheet
        artist={artistOpen ? artist : null}
        onClose={() => setArtistOpen(false)}
        onOpenArtist={(a) => {
          setArtist(a);
          setArtistOpen(true);
        }}
      />
    </div>
  );
}

function fmtFansShort(n: number): string {
  if (n >= 1_000_000) {
    const v = n / 1_000_000;
    return `${v >= 10 ? Math.round(v) : v.toFixed(1).replace(".", ",")} млн`;
  }
  if (n >= 1_000) return `${Math.round(n / 1000)} тыс.`;
  return String(n);
}

function SourceChip({ label, count, active, onClick }: { label: string; count: number; active: boolean; onClick: () => void }) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={cn(
        "h-8 shrink-0 rounded-full px-3.5 text-[12.5px] font-medium transition-colors",
        active
          ? "bg-white text-black"
          : "border border-white/10 bg-white/[0.04] text-white/55 hover:text-white/85"
      )}
    >
      {label} <span className={cn("tabular-nums", active ? "text-black/50" : "text-white/35")}>{count}</span>
    </button>
  );
}
