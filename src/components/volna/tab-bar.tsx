"use client";

import { Home, Library, ListMusic, Radio, Search, User } from "lucide-react";
import { useT } from "@/lib/i18n";
import { cn } from "@/lib/utils";

export type TabId = "home" | "search" | "radio" | "library" | "playlists" | "profile";

const TAB_ICONS: Record<TabId, typeof Home> = {
  home: Home,
  search: Search,
  radio: Radio,
  library: Library,
  playlists: ListMusic,
  profile: User,
};

const LABEL_KEYS: Record<TabId, string> = {
  home: "tab_home",
  search: "tab_search",
  radio: "tab_radio",
  library: "tab_library",
  playlists: "tab_playlists",
  profile: "tab_profile",
};

const TAB_ORDER: TabId[] = ["home", "search", "radio", "library", "playlists", "profile"];

interface TabBarProps {
  active: TabId;
  onChange: (tab: TabId) => void;
  /** bumped when a track starts so the mini player height is accounted */
  className?: string;
}

export function TabBar({ active, onChange, className }: TabBarProps) {
  const t = useT();
  return (
    <nav
      aria-label="Основная навигация"
      className={cn(
        "absolute inset-x-0 bottom-0 z-30 border-t border-white/[0.06]",
        "bg-[#0B0B0F]/85 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]",
        className
      )}
    >
      <div className="mx-auto grid max-w-[520px] grid-cols-6">
        {TAB_ORDER.map((id) => {
          const Icon = TAB_ICONS[id];
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => onChange(id)}
              className="relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-1 py-2 focus-visible:outline-none"
            >
              {isActive && (
                <span className="absolute top-0 h-[2px] w-8 rounded-full bg-gradient-to-r from-violet-500 to-blue-500 shadow-[0_0_12px_rgba(139,92,246,0.8)]" />
              )}
              <Icon
                className={cn(
                  "h-[21px] w-[21px] transition-colors",
                  isActive ? "text-violet-400" : "text-white/40"
                )}
                strokeWidth={isActive ? 2.2 : 1.8}
              />
              <span
                className={cn(
                  "text-[9.5px] font-medium tracking-wide transition-colors",
                  isActive ? "text-white" : "text-white/40"
                )}
              >
                {t(LABEL_KEYS[id])}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
