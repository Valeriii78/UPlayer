"use client";

import { Flame, Headphones, Hourglass, Library, Radio, Sparkles, Trophy, Users } from "lucide-react";
import { useLibrary } from "@/lib/store/library";
import { useT } from "@/lib/i18n";

export interface Achievement {
  id: string;
  title: string;
  desc: string;
  icon: typeof Flame;
  cur: number;
  goal: number;
}

/** Achievements computed from persisted stats — mirrors the original bot's list. */
export function useAchievements(): Achievement[] {
  const t = useT();
  const s = useLibrary();

  return [
    { id: "first", title: t("ach_first_title"), desc: t("ach_first_desc"), icon: Headphones, cur: s.totalPlays, goal: 1 },
    { id: "hundred", title: t("ach_hundred_title"), desc: t("ach_hundred_desc"), icon: Headphones, cur: s.totalPlays, goal: 100 },
    { id: "mania", title: t("ach_mania_title"), desc: t("ach_mania_desc"), icon: Trophy, cur: s.totalPlays, goal: 1000 },
    { id: "hours", title: t("ach_hours_title"), desc: t("ach_hours_desc"), icon: Hourglass, cur: Math.floor(s.listenSeconds / 60), goal: 600 },
    { id: "taste", title: t("ach_taste_title"), desc: t("ach_taste_desc"), icon: Library, cur: Object.keys(s.artistsPlayed).length, goal: 25 },
    { id: "favorite", title: t("ach_favorite_title"), desc: t("ach_favorite_desc"), icon: Sparkles, cur: s.likes.length, goal: 10 },
    { id: "week", title: t("ach_week_title"), desc: t("ach_week_desc"), icon: Flame, cur: s.streakDays, goal: 7 },
    { id: "month", title: t("ach_month_title"), desc: t("ach_month_desc"), icon: Flame, cur: s.streakDays, goal: 30 },
    { id: "radio", title: t("ach_radio_title"), desc: t("ach_radio_desc"), icon: Radio, cur: Object.keys(s.stationsPlayed).length, goal: 10 },
    { id: "mix", title: t("ach_mix_title"), desc: t("ach_mix_desc"), icon: Sparkles, cur: s.mixesLaunched, goal: 5 },
    { id: "together", title: t("ach_together_title"), desc: t("ach_together_desc"), icon: Users, cur: s.roomJoined ? 1 : 0, goal: 1 },
  ];
}

export function doneCount(list: Achievement[]): number {
  return list.filter((a) => a.cur >= a.goal).length;
}
