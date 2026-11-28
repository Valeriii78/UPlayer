"use client";

import { useMemo, useState } from "react";
import { ChevronRight, MessageCircle, Settings2, Sparkles, Trophy, Users } from "lucide-react";
import { genreLabel } from "@/lib/audius-client";
import { useLibrary } from "@/lib/store/library";
import { usePlayer } from "@/lib/store/player";
import { useT } from "@/lib/i18n";
import { BUILD_STAMP } from "@/lib/build-info";
import { doneCount, useAchievements } from "@/lib/achievements";
import { getTgUser, haptic, openLink } from "@/lib/telegram";
import { SettingsSheet } from "@/components/uplayer/settings-sheet";
import { cn } from "@/lib/utils";

function fmtHours(seconds: number): string {
  const h = seconds / 3600;
  if (h >= 10) return String(Math.round(h));
  return h.toFixed(1).replace(".", ",");
}

/** Profile: Telegram account, listening stats, month recap, achievements, settings entry. */
export function ProfileTab() {
  const t = useT();
  const lib = useLibrary();
  const achievements = useAchievements();
  const done = doneCount(achievements);
  const setRoomOpen = usePlayer((s) => s.setRoomOpen);
  const [settingsOpen, setSettingsOpen] = useState(false);

  const tg = getTgUser();
  const topGenre = useMemo(
    () => Object.entries(lib.genreWeights).sort((a, b) => b[1] - a[1])[0]?.[0] ?? null,
    [lib.genreWeights]
  );

  return (
    <div className="space-y-5 px-4 pb-4">
      {/* account card */}
      <section aria-label={t("profile_open")} className="flex items-center gap-4 rounded-3xl border border-white/[0.07] bg-white/[0.03] p-4">
        <span className="flex h-14 w-14 shrink-0 items-center justify-center overflow-hidden rounded-2xl bg-gradient-to-br from-violet-500 to-blue-500 text-[20px] font-bold text-white">
          {tg?.photoUrl ? (
            <img src={tg.photoUrl} alt="" className="h-14 w-14 rounded-2xl object-cover" />
          ) : (
            (tg?.name ?? t("profile_guest"))[0]
          )}
        </span>
        <div className="min-w-0 flex-1">
          <p className="truncate text-[17px] font-bold text-white">{tg?.name ?? t("profile_guest")}</p>
          {tg?.username && <p className="truncate text-[13px] text-white/40">@{tg.username}</p>}
          {!tg && <p className="text-[12.5px] text-white/40">Telegram Mini App</p>}
        </div>
        <button
          type="button"
          aria-label={t("profile_settings")}
          onClick={() => {
            haptic("light");
            setSettingsOpen(true);
          }}
          className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] text-white/70 transition-colors hover:text-white"
        >
          <Settings2 className="h-5 w-5" />
        </button>
      </section>

      {/* stats grid */}
      <section aria-label="Статистика" className="grid grid-cols-4 gap-2">
        <StatCard value={String(lib.streakDays)} label={t("profile_stats_days")} accent />
        <StatCard value={String(lib.totalPlays)} label={t("profile_stats_plays")} />
        <StatCard value={fmtHours(lib.listenSeconds)} label={t("profile_stats_hours")} />
        <StatCard value={String(Object.keys(lib.artistsPlayed).length)} label={t("profile_stats_artists")} />
      </section>

      {/* month recap */}
      <section
        aria-label={t("profile_month_title")}
        className="relative overflow-hidden rounded-3xl bg-[radial-gradient(120%_140%_at_100%_0%,#7C3AED_0%,#4C4DDC_45%,#2563EB_100%)] p-4"
      >
        <div aria-hidden className="pointer-events-none absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15 blur-2xl" />
        <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-white/70">{t("profile_month_title")}</p>
        <div className="mt-2 flex items-end gap-5">
          <div>
            <p className="font-display text-[26px] font-bold leading-none text-white">{lib.monthPlays}</p>
            <p className="mt-1 text-[12px] text-white/70">{t("profile_month_plays")}</p>
          </div>
          <div>
            <p className="font-display text-[26px] font-bold leading-none text-white">{fmtHours(lib.monthSeconds)}</p>
            <p className="mt-1 text-[12px] text-white/70">{t("profile_stats_hours")}</p>
          </div>
          {topGenre && (
            <div className="ml-auto text-right">
              <p className="text-[12px] text-white/70">{t("profile_month_top")}</p>
              <p className="mt-1 truncate text-[14px] font-semibold text-white">{genreLabel(topGenre)}</p>
            </div>
          )}
        </div>
      </section>

      {/* achievements */}
      <section aria-label={t("profile_achievements")}>
        <h2 className="mb-2 flex items-center gap-2 text-[16px] font-semibold text-white">
          <Trophy className="h-[18px] w-[18px] text-amber-300" />
          {t("profile_achievements")}
          <span className="ml-auto rounded-full bg-white/[0.06] px-2.5 py-1 text-[12px] font-medium text-white/60 tabular-nums">
            {done}/{achievements.length}
          </span>
        </h2>
        <div className="grid grid-cols-2 gap-2">
          {achievements.map((a) => {
            const pct = Math.min(100, Math.round((a.cur / a.goal) * 100));
            const complete = a.cur >= a.goal;
            return (
              <div
                key={a.id}
                className={cn(
                  "rounded-2xl border p-3",
                  complete
                    ? "border-amber-400/30 bg-gradient-to-br from-amber-400/10 to-violet-500/10"
                    : "border-white/[0.06] bg-white/[0.03]"
                )}
              >
                <div className="flex items-center gap-2">
                  <span
                    className={cn(
                      "flex h-8 w-8 shrink-0 items-center justify-center rounded-lg",
                      complete ? "bg-gradient-to-br from-amber-300 to-orange-400 text-black" : "bg-white/[0.07] text-white/45"
                    )}
                  >
                    <a.icon className="h-4 w-4" />
                  </span>
                  <p className="min-w-0 truncate text-[13px] font-semibold text-white">{a.title}</p>
                </div>
                <p className="mt-1.5 truncate text-[11.5px] text-white/40">{a.desc}</p>
                <div className="mt-2 h-1 w-full overflow-hidden rounded-full bg-white/[0.08]">
                  <div
                    className={cn("h-full rounded-full", complete ? "bg-gradient-to-r from-amber-300 to-orange-400" : "bg-gradient-to-r from-violet-400 to-blue-400")}
                    style={{ width: `${pct}%` }}
                  />
                </div>
                <p className="mt-1 text-right text-[10.5px] tabular-nums text-white/35">
                  {Math.min(a.cur, a.goal)}/{a.goal}
                </p>
              </div>
            );
          })}
        </div>
      </section>

      {/* quick actions */}
      <section aria-label="Действия" className="space-y-2">
        <button
          type="button"
          onClick={() => {
            haptic("medium");
            setRoomOpen(true);
          }}
          className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5 text-left transition-colors hover:bg-white/[0.06]"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-blue-500 text-white">
            <Users className="h-5 w-5" />
          </span>
          <span className="flex-1">
            <span className="block text-[14.5px] font-medium text-white">{t("profile_room")}</span>
            <span className="block text-[12px] text-white/40">{t("room_subtitle")}</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-white/30" />
        </button>

        <button
          type="button"
          onClick={() => {
            haptic("light");
            openLink("https://t.me/");
          }}
          className="flex w-full items-center gap-3 rounded-2xl border border-white/[0.07] bg-white/[0.03] p-3.5 text-left transition-colors hover:bg-white/[0.06]"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-white/[0.06] text-white/70">
            <MessageCircle className="h-5 w-5" />
          </span>
          <span className="flex-1">
            <span className="block text-[14.5px] font-medium text-white">{t("profile_feedback")}</span>
            <span className="block text-[12px] text-white/40">{t("settings_feedback")}</span>
          </span>
          <ChevronRight className="h-5 w-5 shrink-0 text-white/30" />
        </button>
      </section>

      <p className="flex items-center justify-center gap-1.5 pb-2 text-center text-[11.5px] text-white/25">
        <Sparkles className="h-3.5 w-3.5" />
        UPlayer · build {BUILD_STAMP} · {done > 0 ? `${done} ${t("profile_achievements").toLowerCase()}` : t("app_tagline")}
      </p>

      <SettingsSheet open={settingsOpen} onClose={() => setSettingsOpen(false)} />
    </div>
  );
}

function StatCard({ value, label, accent = false }: { value: string; label: string; accent?: boolean }) {
  return (
    <div
      className={cn(
        "rounded-2xl border p-2.5 text-center",
        accent ? "border-violet-500/30 bg-gradient-to-br from-violet-500/15 to-blue-500/10" : "border-white/[0.06] bg-white/[0.03]"
      )}
    >
      <p className="font-display text-[18px] font-bold leading-none text-white tabular-nums">{value}</p>
      <p className="mt-1.5 text-[10.5px] leading-tight text-white/40">{label}</p>
    </div>
  );
}
