"use client";

import { useEffect, useState } from "react";
import { Clock, Download, Heart, ListMusic, Music, Trophy } from "lucide-react";
import { Track } from "@/lib/types";
import { TrackRow } from "@/components/uplayer/track-row";
import { useLibrary } from "@/lib/store/library";
import { offlineList, offlineQuota, OfflineEntry } from "@/lib/offline-store";
import { usePlayer } from "@/lib/store/player";
import { formatDuration } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

type LibTab = "tracks" | "favorites" | "offline" | "history";

/**
 * Library, as in the original: Треки / Избранное / Офлайн / История.
 * Data is local (likes, listening history) plus the IndexedDB offline store.
 */
export function LibraryTab({ onOpenProfile }: { onOpenProfile: () => void }) {
  const t = useT();
  const [tab, setTab] = useState<LibTab>("favorites");

  const likes = useLibrary((s) => s.likes);
  const history = useLibrary((s) => s.history);
  const playTrack = usePlayer((s) => s.playTrack);

  const [offline, setOffline] = useState<OfflineEntry[]>([]);
  const [quota, setQuota] = useState<{ usage: number; quota: number } | null>(null);

  const refreshOffline = () => {
    void offlineList().then(setOffline);
    void offlineQuota().then(setQuota);
  };

  useEffect(() => {
    refreshOffline();
    const onVis = () => document.visibilityState === "visible" && refreshOffline();
    document.addEventListener("visibilitychange", onVis);
    return () => document.removeEventListener("visibilitychange", onVis);
  }, []);

  // current listens (history capped at 60) — "Треки" = the freshest slice
  const listened = history;
  const fmtSize = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} МБ` : `${Math.round(n / 1024)} КБ`);

  const TABS: Array<{ id: LibTab; icon: typeof Music; label: string; n: number }> = [
    { id: "tracks", icon: Music, label: t("lib_tab_tracks"), n: listened.length },
    { id: "favorites", icon: Heart, label: t("lib_tab_favorites"), n: likes.length },
    { id: "offline", icon: Download, label: t("lib_tab_offline"), n: offline.length },
    { id: "history", icon: Clock, label: t("lib_tab_history"), n: history.length },
  ];

  const list: Track[] =
    tab === "favorites" ? likes : tab === "offline" ? offline.map((o) => o.track) : listened;

  return (
    <div className="space-y-4 px-4 pb-4">
      <div className="flex items-center justify-between">
        <h2 className="font-display text-[22px] font-bold">{t("tab_library")}</h2>
        <button
          type="button"
          aria-label="Профиль и достижения"
          onClick={onOpenProfile}
          className="rounded-full border border-white/[0.08] bg-white/[0.04] p-2 text-white/60 transition-colors hover:text-white"
        >
          <Trophy className="h-[18px] w-[18px]" />
        </button>
      </div>

      {/* tabs, as in the original */}
      <div className="scrollbar-none -mx-4 flex gap-2 overflow-x-auto px-4" role="tablist">
        {TABS.map(({ id, icon: Icon, label, n }) => (
          <button
            key={id}
            type="button"
            role="tab"
            aria-selected={tab === id}
            onClick={() => setTab(id)}
            className={cn(
              "flex h-9 shrink-0 items-center gap-1.5 rounded-full px-3.5 text-[12.5px] font-medium transition-colors",
              tab === id ? "bg-white text-black" : "border border-white/10 bg-white/[0.04] text-white/55 hover:text-white/85"
            )}
          >
            <Icon className="h-3.5 w-3.5" />
            {label}
            {n > 0 && <span className={cn("tabular-nums", tab === id ? "text-black/50" : "text-white/35")}>{n}</span>}
          </button>
        ))}
      </div>

      {quota && quota.usage > 0 && tab === "offline" && (
        <p className="text-[12px] text-white/40">
          {t("lib_used")}: {fmtSize(quota.usage)}
        </p>
      )}

      {list.length > 0 ? (
        <div className="space-y-0.5">
          {list.map((track) => (
            <TrackRow
              key={`${tab}-${track.id}`}
              track={track}
              queue={list}
            />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-2 rounded-2xl border border-white/[0.06] bg-white/[0.03] px-6 py-12 text-center">
          <ListMusic className="h-8 w-8 text-white/25" />
          <p className="max-w-[300px] text-[13px] leading-snug text-white/45">
            {tab === "favorites" && t("lib_favorites_empty")}
            {tab === "offline" && t("lib_offline_empty")}
            {(tab === "history" || tab === "tracks") && t("lib_history_empty")}
          </p>
        </div>
      )}

      {/* offline entry sizes are shown under the track list when relevant */}
      {tab === "offline" && offline.length > 0 && (
        <p className="px-1 text-[11px] text-white/30">
          {offline
            .slice(0, 5)
            .map((o) => `${formatDuration(o.track.duration)} · ${fmtSize(o.size)}`)
            .join(" · ")}
        </p>
      )}
    </div>
  );
}
