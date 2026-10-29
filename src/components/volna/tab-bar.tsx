"use client";

import { Home, Search, Radio } from "lucide-react";
import { cn } from "@/lib/utils";

export type TabId = "home" | "search" | "wave";

const TABS: Array<{ id: TabId; label: string; icon: typeof Home }> = [
  { id: "home", label: "Главная", icon: Home },
  { id: "search", label: "Поиск", icon: Search },
  { id: "wave", label: "Волна", icon: Radio },
];

interface TabBarProps {
  active: TabId;
  onChange: (tab: TabId) => void;
  /** bumped when a track starts so the mini player height is accounted */
  className?: string;
}

export function TabBar({ active, onChange, className }: TabBarProps) {
  return (
    <nav
      aria-label="Основная навигация"
      className={cn(
        "absolute inset-x-0 bottom-0 z-30 border-t border-white/[0.06]",
        "bg-[#0B0B0F]/85 backdrop-blur-xl pb-[env(safe-area-inset-bottom)]",
        className
      )}
    >
      <div className="mx-auto grid max-w-[520px] grid-cols-3">
        {TABS.map(({ id, label, icon: Icon }) => {
          const isActive = active === id;
          return (
            <button
              key={id}
              type="button"
              aria-current={isActive ? "page" : undefined}
              onClick={() => onChange(id)}
              className="relative flex min-h-[56px] flex-col items-center justify-center gap-1 px-2 py-2 focus-visible:outline-none"
            >
              {isActive && (
                <span className="absolute top-0 h-[2px] w-10 rounded-full bg-gradient-to-r from-violet-500 to-blue-500 shadow-[0_0_12px_rgba(139,92,246,0.8)]" />
              )}
              <Icon
                className={cn(
                  "h-[22px] w-[22px] transition-colors",
                  isActive ? "text-violet-400" : "text-white/40"
                )}
                strokeWidth={isActive ? 2.2 : 1.8}
              />
              <span
                className={cn(
                  "text-[10.5px] font-medium tracking-wide transition-colors",
                  isActive ? "text-white" : "text-white/40"
                )}
              >
                {label}
              </span>
            </button>
          );
        })}
      </div>
    </nav>
  );
}
