"use client";

import { useEffect, useState } from "react";
import { toast, Toaster } from "sonner";
import { ExternalLink, Heart, X } from "lucide-react";
import { TabBar, TabId } from "@/components/uplayer/tab-bar";
import { HomeTab } from "@/components/uplayer/home-tab";
import { SearchTab } from "@/components/uplayer/search-tab";
import { WaveTab } from "@/components/uplayer/wave-tab";
import { RadioTab } from "@/components/uplayer/radio-tab";
import { LibraryTab } from "@/components/uplayer/library-tab";
import { PlaylistsTab } from "@/components/uplayer/playlists-tab";
import { ProfileTab } from "@/components/uplayer/profile-tab";
import { MiniPlayer } from "@/components/uplayer/mini-player";
import { FullPlayer } from "@/components/uplayer/full-player";
import { GlobalArtistSheet } from "@/components/uplayer/artist-sheet";
import { RoomScreen } from "@/components/uplayer/room-screen";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { normalizeLang, useSettings } from "@/lib/store/settings";
import { getTgUser, initTelegram, isTelegram, openInBrowser } from "@/lib/telegram";
import { registerServiceWorker } from "@/lib/pwa";
import { startBuildCheck } from "@/lib/build-check";
import { peekPlaylistInvite } from "@/lib/deep-link";
import { useMounted } from "@/lib/use-mounted";
import { useT } from "@/lib/i18n";

export function AppShell() {
  const t = useT();
  const [tab, setTab] = useState<TabId>("home");
  const [waveSignal, setWaveSignal] = useState(0);
  const [waveOpen, setWaveOpen] = useState(false);
  // hydration guard: persisted stores (settings/library) rehydrate on the
  // client with different values than the server render — render the
  // persisted-driven UI only after mount so the HTML always matches
  const mounted = useMounted();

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
    // long-lived mini-app webviews must notice a redeploy (stale-build fix)
    startBuildCheck();
    // language follows the Telegram client; in a plain browser we fall back
    // to navigator.language. Raw codes are normalized ("uk-UA" → "uk",
    // unknown → ru for CIS languages, en elsewhere).
    const tgUser = getTgUser();
    const raw =
      tgUser?.langCode ??
      (typeof navigator !== "undefined" ? navigator.language : "ru") ??
      "ru";
    setDetectedLang(normalizeLang(raw));
  }, [setDetectedLang]);

  // «?pl=CODE» invite links land straight on the Playlists tab, where the
  // join-by-code flow lives (PlaylistsTab consumes the code and joins itself)
  useEffect(() => {
    if (!peekPlaylistInvite()) return;
    // deferred: state updates must not run synchronously inside the effect
    const timer = setTimeout(() => setTab("playlists"), 0);
    return () => clearTimeout(timer);
  }, []);

  useEffect(() => {
    if (error) {
      toast.error(error, { id: "stream-error", duration: 3000 });
    }
  }, [error]);

  // sleep timer ticks: stop or start playback when the deadline passes.
  // setInterval alone is throttled/frozen when a phone screen goes off — and a
  // sleep timer is set exactly at that moment — so the check also rides the
  // audio element's timeupdate (media events keep firing while audio plays)
  // and runs once more as soon as the webview becomes visible again.
  useEffect(() => {
    if (!sleepStopAt && !sleepStartAt) return;
    const tick = () => {
      const now = Date.now();
      const s = usePlayer.getState();
      if (s.sleepStopAt && now >= s.sleepStopAt) {
        // pauses BOTH backends: YouTube iframe and the audio element
        s.pauseForTimer();
        s.setSleepStop(null);
        toast(t("timer_canceled"));
      }
      if (s.sleepStartAt && now >= s.sleepStartAt) {
        s.setSleepStart(null);
        s.startForTimer();
        toast(t("timer_started"));
      }
    };
    const id = setInterval(tick, 1000);
    const a = (window as unknown as { __uplayerAudio?: HTMLAudioElement }).__uplayerAudio;
    a?.addEventListener("timeupdate", tick);
    const onVisible = () => {
      if (document.visibilityState === "visible") tick();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      clearInterval(id);
      a?.removeEventListener("timeupdate", tick);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [sleepStopAt, sleepStartAt, t]);

  // single dark theme — the Telegram header is always dark, in sync with the app
  useEffect(() => {
    const tg = (window as unknown as { Telegram?: { WebApp?: { setHeaderColor?: (c: string) => void; setBackgroundColor?: (c: string) => void } } }).Telegram?.WebApp;
    try {
      tg?.setHeaderColor?.("#0B0B0F");
      tg?.setBackgroundColor?.("#0B0B0F");
    } catch {
      // non-fatal
    }
  }, []);

  const openWave = () => {
    useLibrary.getState().registerWave();
    setWaveSignal((s) => s + 1);
    setWaveOpen(true);
  };

  return (
    <div
      className={cnApp()}
      lang={mounted && lang !== "auto" ? lang : undefined}
      // Telegram webview: real viewport height (bottom nav stays visible);
      // plain browsers: the --tg-stable-h var is unset → 100dvh fallback
      style={{ height: "var(--tg-stable-h, 100dvh)" }}
    >
      {/* Header */}
      <header className="relative z-20 shrink-0 border-b border-white/[0.05] bg-[#0B0B0F]/90 px-4 pb-3 pt-[max(14px,env(safe-area-inset-top))] backdrop-blur-xl">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2.5">
            <div className="relative flex h-9 w-9 items-center justify-center rounded-xl bg-black shadow-[0_4px_20px_-4px_rgba(0,0,0,0.6)]">
              <img src="/u-mark.svg" alt="" className="h-[26px] w-[26px]" aria-hidden />
            </div>
            <div>
              <h1 className="font-display text-[17px] font-bold leading-none tracking-wide">
                UPlayer
              </h1>
              <p className="mt-1 text-[10.5px] uppercase tracking-[0.22em] text-white/35">
                {t("app_tagline")}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2">
            {mounted && isTelegram() && (
              <button
                type="button"
                onClick={() => openInBrowser()}
                title="Открыть в браузере — музыка играет даже при свёрнутом Telegram"
                aria-label="Открыть в браузере"
                className="flex h-9 items-center gap-1.5 rounded-full border border-white/[0.08] bg-white/[0.04] px-3 text-[12px] font-medium text-white/70 transition-colors hover:text-white"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span className="hidden min-[380px]:inline">Браузер</span>
              </button>
            )}

            {/* persistent support entry — always visible, independent of the ad slots */}
            <a
              href="/donate"
              title={t("ad_support_title")}
              aria-label={t("ad_support_title")}
              className="flex h-9 items-center gap-1.5 rounded-full border border-violet-500/30 bg-gradient-to-r from-violet-500/15 to-blue-500/15 px-3 text-[12px] font-medium text-white/80 transition-colors hover:text-white"
            >
              <Heart className="h-3.5 w-3.5 fill-violet-400 text-violet-400" />
              <span className="hidden min-[380px]:inline">{t("ad_support_cta")}</span>
            </a>

            {mounted && likeCount > 0 && (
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
        </div>
      </header>

      {/* Scrollable content */}
      <main
        className="uplayer-scroll relative flex-1 overflow-y-auto overscroll-contain pb-[148px] pt-4"
        aria-live="off"
      >
        <div className={tab === "home" ? "block" : "hidden"}>
          <HomeTab onOpenWave={openWave} onOpenProfile={() => setTab("profile")} />
        </div>
        <div className={tab === "search" ? "block" : "hidden"}>
          <SearchTab />
        </div>
        <div className={tab === "radio" ? "block" : "hidden"}>
          <RadioTab />
        </div>
        <div className={tab === "library" ? "block" : "hidden"}>
          <LibraryTab onOpenProfile={() => setTab("profile")} />
        </div>
        <div className={tab === "playlists" ? "block" : "hidden"}>
          <PlaylistsTab />
        </div>
        <div className={tab === "profile" ? "block" : "hidden"}>
          <ProfileTab />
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
          <div className="uplayer-scroll flex-1 overflow-y-auto pb-[120px]">
            <WaveTab startSignal={waveSignal} />
          </div>
        </div>
      )}

      {/* Profile lives in the tab bar now (6th tab) — the trophy button
          in the library jumps straight to it via onOpenProfile. */}

      {/* Players & nav */}
      <MiniPlayer />
      <FullPlayer />
      <RoomScreen />
      {/* artist card, openable from any screen (track actions, player…) */}
      <GlobalArtistSheet />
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

function cnApp(): string {
  return "relative mx-auto flex max-w-[520px] flex-col overflow-hidden bg-[#0B0B0F] text-white sm:my-0 sm:border-x sm:border-white/[0.05]";
}
