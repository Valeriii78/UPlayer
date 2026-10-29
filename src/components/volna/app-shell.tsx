"use client";

import { useEffect, useState } from "react";
import { toast, Toaster } from "sonner";
import { Heart } from "lucide-react";
import { TabBar, TabId } from "@/components/volna/tab-bar";
import { HomeTab } from "@/components/volna/home-tab";
import { SearchTab } from "@/components/volna/search-tab";
import { WaveTab } from "@/components/volna/wave-tab";
import { MiniPlayer } from "@/components/volna/mini-player";
import { FullPlayer } from "@/components/volna/full-player";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { initTelegram } from "@/lib/telegram";

export function AppShell() {
  const [tab, setTab] = useState<TabId>("home");
  const [waveSignal, setWaveSignal] = useState(0);

  const error = usePlayer((s) => s.error);
  const likeCount = useLibrary((s) => s.likes.length);
  const totalPlays = useLibrary((s) => s.totalPlays);

  useEffect(() => {
    initTelegram();
  }, []);

  useEffect(() => {
    if (error) {
      toast.error(error, { id: "stream-error", duration: 3000 });
    }
  }, [error]);

  const openWave = () => {
    setWaveSignal((s) => s + 1);
    setTab("wave");
  };

  return (
    <div className="relative mx-auto flex h-[100dvh] max-w-[520px] flex-col overflow-hidden bg-[#0B0B0F] text-white sm:my-0 sm:border-x sm:border-white/[0.05]">
      {/* Header */}
      <header className="relative z-20 shrink-0 border-b border-white/[0.05] bg-[#0B0B0F]/90 px-4 pb-3 pt-[max(14px,env(safe-area-inset-top))] backdrop-blur-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-gradient-to-br from-violet-500 to-blue-500 shadow-[0_4px_20px_-4px_rgba(109,90,230,0.7)]">
              <svg viewBox="0 0 24 24" className="h-5 w-5 text-white" aria-hidden>
                <path
                  d="M2 14 C5 8, 8 18, 12 12 S 19 6, 22 11"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="2.2"
                  strokeLinecap="round"
                />
              </svg>
            </div>
            <div>
              <h1 className="font-display text-[17px] font-bold leading-none tracking-wide">
                ВОЛНА
              </h1>
              <p className="mt-1 text-[10.5px] uppercase tracking-[0.22em] text-white/35">
                audius · soundcloud · архив · радио
              </p>
            </div>
          </div>

          {likeCount > 0 && (
            <div
              className="flex items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 py-1.5 text-[12px] font-medium text-white/70"
              title="В избранном · прослушиваний"
            >
              <Heart className="h-3.5 w-3.5 text-violet-400 fill-violet-400" />
              {likeCount}
              <span className="text-white/25">·</span>
              <span className="tabular-nums">{totalPlays}</span>
            </div>
          )}
        </div>
      </header>

      {/* Scrollable content */}
      <main
        className="volna-scroll relative flex-1 overflow-y-auto overscroll-contain pb-[148px] pt-4"
        aria-live="off"
      >
        <div className={tab === "home" ? "block" : "hidden"}>
          <HomeTab onOpenWave={openWave} />
        </div>
        <div className={tab === "search" ? "block" : "hidden"}>
          <SearchTab />
        </div>
        <div className={tab === "wave" ? "block" : "hidden"}>
          <WaveTab startSignal={waveSignal} />
        </div>
      </main>

      {/* Players & nav */}
      <MiniPlayer />
      <FullPlayer />
      <TabBar active={tab} onChange={setTab} />

      <Toaster
        theme="dark"
        position="top-center"
        offset={64}
        toastOptions={{
          style: {
            background: "#1C1A25",
            border: "1px solid rgba(255,255,255,0.08)",
            color: "#fff",
          },
        }}
      />
    </div>
  );
}
