"use client";

import { useEffect, useState } from "react";
import { toast, Toaster } from "sonner";
import { Heart, X } from "lucide-react";
import { TabBar, TabId } from "@/components/volna/tab-bar";
import { HomeTab } from "@/components/volna/home-tab";
import { SearchTab } from "@/components/volna/search-tab";
import { WaveTab } from "@/components/volna/wave-tab";
import { RadioTab } from "@/components/volna/radio-tab";
import { LibraryTab } from "@/components/volna/library-tab";
import { PlaylistsTab } from "@/components/volna/playlists-tab";
import { ProfileTab } from "@/components/volna/profile-tab";
import { MiniPlayer } from "@/components/volna/mini-player";
import { FullPlayer } from "@/components/volna/full-player";
import { RoomScreen } from "@/components/volna/room-screen";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { resolveTheme, useSettings } from "@/lib/store/settings";
import { getTgColorScheme, getTgUser, initTelegram } from "@/lib/telegram";
import { registerServiceWorker } from "@/lib/pwa";
import { useT } from "@/lib/i18n";

export function AppShell() {
  const t = useT();
  const [tab, setTab] = useState<TabId>("home");
  const [waveSignal, setWaveSignal] = useState(0);
  const [waveOpen, setWaveOpen] = useState(false);
  const [profileOpen, setProfileOpen] = useState(false);
  const [tgScheme, setTgScheme] = useState<"dark" | "light" | null>(null);

  const themeChoice = useSettings((s) => s.theme);
  const setDetectedLang = useSettings((s) => s.setDetectedLang);
  const lang = useSettings((s) => s.lang);

  const error = usePlayer((s) => s.error);
  const sleepStopAt = usePlayer((s) => s.sleepStopAt);
  const sleepStartAt = usePlayer((s) => s.sleepStartAt);
  const setSleepStop = usePlayer((s) => s.setSleepStop);
  const setSleepStart = usePlayer((s) => s.setSleepStart);
  const likeCount = useLibrary((s) => s.likes.length);
  const totalPlays = useLibrary((s) => s.totalPlays);

  useEffect(() => {
    initTelegram();
    registerServiceWorker();
    // detect language from Telegram user (RU/EN/AZ); plain browser — ru, like the original
    const tgUser = getTgUser();
    const code = (tgUser?.langCode ?? "").slice(0, 2);
    setDetectedLang(code === "en" ? "en" : code === "az" ? "az" : "ru");
    const id = setTimeout(() => setTgScheme(getTgColorScheme()), 300);
    return () => clearTimeout(id);
  }, [setDetectedLang]);

  useEffect(() => {
    if (error) {
      toast.error(error, { id: "stream-error", duration: 3000 });
    }
  }, [error]);

  // sleep timer ticks: stop or start playback when the deadline passes
  useEffect(() => {
    if (!sleepStopAt && !sleepStartAt) return;
    const id = setInterval(() => {
      const now = Date.now();
      const s = usePlayer.getState();
      const a = (window as unknown as { __volnaAudio?: HTMLAudioElement }).__volnaAudio;
      if (s.sleepStopAt && now >= s.sleepStopAt) {
        a?.pause();
        s.setSleepStop(null);
        toast(t("timer_canceled"));
      }
      if (s.sleepStartAt && now >= s.sleepStartAt) {
        if (a && s.current) {
          void a.play().catch(() => undefined);
        } else if (s.queue.length > 0) {
          s.playQueueAt(s.queue, Math.max(0, s.index));
        }
        s.setSleepStart(null);
      }
    }, 1000);
    return () => clearInterval(id);
  }, [sleepStopAt, sleepStartAt, t]);

  const resolvedTheme = resolveTheme(themeChoice, tgScheme);
  const isLight = resolvedTheme === "light";

  useEffect(() => {
    // keep the Telegram header in sync with the chosen theme
    const tg = (window as unknown as { Telegram?: { WebApp?: { setHeaderColor?: (c: string) => void; setBackgroundColor?: (c: string) => void } } }).Telegram?.WebApp;
    try {
      tg?.setHeaderColor?.(isLight ? "#F4F2F8" : "#0B0B0F");
      tg?.setBackgroundColor?.(isLight ? "#F4F2F8" : "#0B0B0F");
    } catch {
      // non-fatal
    }
  }, [isLight]);

  const openWave = () => {
    useLibrary.getState().registerWave();
    setWaveSignal((s) => s + 1);
    setWaveOpen(true);
  };

  return (
    <div className={cnApp(isLight)} lang={lang === "auto" ? undefined : lang}>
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
                {t("app_tagline")}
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
        <div className={tab === "radio" ? "block" : "hidden"}>
          <RadioTab />
        </div>
        <div className={tab === "library" ? "block" : "hidden"}>
          <LibraryTab onOpenProfile={() => setProfileOpen(true)} />
        </div>
        <div className={tab === "playlists" ? "block" : "hidden"}>
          <PlaylistsTab />
        </div>
      </main>

      {/* Wave — full-screen overlay (opened from the home hero) */}
      {waveOpen && (
        <div className="absolute inset-0 z-40 flex flex-col bg-[#0B0B0F]">
          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <span className="text-[12px] font-semibold uppercase tracking-[0.18em] text-white/40">
              {t("tab_wave")}
            </span>
            <button
              type="button"
              aria-label="Закрыть волну"
              onClick={() => setWaveOpen(false)}
              className="rounded-full border border-white/[0.08] bg-white/[0.04] p-2 text-white/70 transition-colors hover:text-white"
            >
              <X className="h-[18px] w-[18px]" />
            </button>
          </div>
          <div className="volna-scroll flex-1 overflow-y-auto pb-[120px]">
            <WaveTab startSignal={waveSignal} />
          </div>
        </div>
      )}

      {/* Profile & achievements — overlay from the library */}
      {profileOpen && (
        <div className="absolute inset-0 z-40 flex flex-col bg-[#0B0B0F]">
          <div className="flex items-center justify-between px-4 pb-1 pt-3">
            <span className="text-[12px] font-semibold uppercase tracking-[0.18em] text-white/40">
              {t("tab_profile")}
            </span>
            <button
              type="button"
              aria-label="Закрыть профиль"
              onClick={() => setProfileOpen(false)}
              className="rounded-full border border-white/[0.08] bg-white/[0.04] p-2 text-white/70 transition-colors hover:text-white"
            >
              <X className="h-[18px] w-[18px]" />
            </button>
          </div>
          <div className="volna-scroll flex-1 overflow-y-auto pb-[120px]">
            <ProfileTab />
          </div>
        </div>
      )}

      {/* Players & nav */}
      <MiniPlayer />
      <FullPlayer />
      <RoomScreen />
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

function cnApp(isLight: boolean): string {
  return [
    "relative mx-auto flex h-[100dvh] max-w-[520px] flex-col overflow-hidden bg-[#0B0B0F] text-white sm:my-0 sm:border-x sm:border-white/[0.05]",
    isLight ? "theme-light" : "",
  ]
    .filter(Boolean)
    .join(" ");
}
