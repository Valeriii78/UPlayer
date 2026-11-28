"use client";

import { AnimatePresence, motion } from "framer-motion";
import { useEffect, useState } from "react";
import {
  Download,
  Heart,
  ListPlus,
  Music4,
  Radio,
  Share2,
  Sparkles,
  UserRound,
  ExternalLink,
  X,
} from "lucide-react";
import { toast } from "sonner";
import { offlineHas, offlineRemove, offlineSave } from "@/lib/offline-store";
import { Track } from "@/lib/types";
import { usePlayer } from "@/lib/store/player";
import { useLibrary } from "@/lib/store/library";
import { useArtistView } from "@/lib/store/artist-view";
import { startArtistRadio, startSimilarMix } from "@/lib/mix";
import { downloadUrlOf, fullTrackEligible, waitForFullUrl } from "@/lib/fulltrack";
import { openLink, haptic } from "@/lib/telegram";
import { useT } from "@/lib/i18n";
import { Artwork } from "@/components/uplayer/artwork";
import { VersionsSheet } from "@/components/uplayer/versions-sheet";
import { cn } from "@/lib/utils";

/** Sources whose stream is a direct downloadable file. */
function downloadUrlFor(track: Track): string | null {
  if (
    track.source === "audius" ||
    track.source === "archive" ||
    track.source === "jamendo" ||
    track.source === "deezer" ||
    track.source === "itunes" // Apple catalog: saves the 30s preview, labelled accordingly
  ) {
    if (!track.streamUrl) return null;
    const name = `${track.artist} — ${track.title}`.replace(/[\\/:*?"<>|]+/g, "").slice(0, 80).trim();
    return `/api/download?url=${encodeURIComponent(track.streamUrl)}&name=${encodeURIComponent(name || "track")}`;
  }
  return null; // soundcloud/youtube resolve a copy through /api/download/find
}

export function TrackSheet({ track, queue, open, onClose }: { track: Track; queue?: Track[]; open: boolean; onClose: () => void }) {
  const t = useT();
  const playTrack = usePlayer((s) => s.playTrack);
  const liked = useLibrary((s) => Boolean(s.likeIds[track.id]));
  const toggleLike = useLibrary((s) => s.toggleLike);
  const registerMix = useLibrary((s) => s.registerMix);
  const [versionsOpen, setVersionsOpen] = useState(false);

  if (!track) return null;

  const downloadUrl = downloadUrlFor(track);
  // youtube/soundcloud have no direct file — we look for a downloadable copy
  // of the same song in the open Audius catalog (/api/download/find)
  const needsCopySearch = !downloadUrl && (track.source === "youtube" || track.source === "soundcloud");
  // every regular track can now be rendered server-side into a real full MP3
  const canDownload =
    (Boolean(downloadUrl) || fullTrackEligible(track) || (needsCopySearch && Boolean(track.title))) &&
    track.source !== "radio";
  // artist radio works for every catalog now — including Deezer (its previews
  // are upgraded to full tracks by the player)
  const artistRadioOk = track.source !== "radio";

  const act = (fn: () => void) => () => {
    haptic("light");
    fn();
    onClose();
  };

  const launchTrackWave = async () => {
    registerMix();
    const ok = await startSimilarMix(track).catch(() => false);
    if (ok) {
      playTrack(track, undefined); // keep the seed playing in case it wasn't
      toast.success(t("mix_similar_toast"), { description: t("mix_similar_desc_next") });
    } else {
      toast.error(t("mix_fail_tracks"));
    }
  };

  const launchArtistRadio = async () => {
    registerMix();
    const ok = await startArtistRadio(track).catch(() => false);
    if (ok) {
      toast.success(`${t("mix_radio_toast")}: ${track.artist}`, { description: t("mix_radio_desc") });
    } else {
      toast.error(t("mix_radio_empty"));
    }
  };

  const share = async () => {
    const url = track.permalink ?? (typeof window !== "undefined" ? window.location.origin : "");
    const text = `${track.title} — ${track.artist} · ${t("share_text")}`;
    try {
      if (typeof navigator !== "undefined" && navigator.share) {
        await navigator.share({ title: track.title, text, url });
        return;
      }
    } catch {
      // user canceled or share failed — fall back to clipboard
      return;
    }
    try {
      await navigator.clipboard.writeText(`${text} ${url}`);
      toast.success(t("share_copied"));
    } catch {
      // clipboard unavailable
    }
  };

  /** Open our download proxy in the user's real browser — the in-app webview
   *  silently ignores attachment navigation (this is why «скачать нельзя»). */
  const openDownload = (proxyPath: string, description?: string) => {
    const abs = new URL(proxyPath, window.location.origin).toString();
    const tg = window.Telegram?.WebApp;
    if (tg?.openLink) {
      openLink(abs);
      toast.success(t("download_browser"), { description });
    } else {
      // plain browser: same-origin anchor + download attribute
      const a = document.createElement("a");
      a.href = abs;
      a.rel = "noopener";
      a.download = "";
      document.body.appendChild(a);
      a.click();
      a.remove();
      toast.success(t("download_started"), { description });
    }
  };

  /** Open the artist card (photo, top tracks, albums, similar) — as in the
   *  original, where every track led to its artist page. Opens INSTANTLY by
   *  name; the sheet itself resolves the Deezer profile and falls back to
   *  name-based search, so this never dead-ends with «Исполнитель не найден». */
  const openArtistCard = () => {
    if (!track.artist) return;
    haptic("light");
    useArtistView.getState().open({
      // a Deezer track carries the numeric artist id — pass it straight away
      id: track.source === "deezer" ? track.artistId || "" : "",
      name: track.artist,
      picture: track.source === "deezer" ? track.artworkLarge || null : null,
      fans: 0,
    });
  };

  const download = async () => {
    const name = `${track.artist} — ${track.title}`.replace(/[\\/:*?"<>|]+/g, "").slice(0, 80).trim();
    // 1) best path: the server renders the real full-length MP3 (the «Веб»
    //    provider from the original) — works for previews, YouTube and
    //    SoundCloud rows alike; the 30-second preview is only a fallback now
    if (fullTrackEligible(track)) {
      toast.info(t("download_preparing"), { id: "dl-prep", duration: 15_000 });
      const ready = await waitForFullUrl(track, 150_000);
      if (ready) {
        openDownload(downloadUrlOf(ready.key, name || "track"));
        return;
      }
      toast.info(t("download_searching"), { id: "dl-prep", duration: 4000 });
    }
    if (downloadUrl) {
      openDownload(downloadUrl);
      return;
    }
    if (!needsCopySearch) return;
    try {
      const res = await fetch(
        `/api/download/find?artist=${encodeURIComponent(track.artist)}&title=${encodeURIComponent(track.title)}` +
          (track.duration ? `&duration=${Math.round(track.duration)}` : ""),
        { headers: { Accept: "application/json" } }
      );
      const hit = res.ok ? ((await res.json()) as { url?: string | null; title?: string } | null) : null;
      if (hit?.url) {
        const name = `${track.artist} — ${track.title}`.replace(/[\\/:*?"<>|]+/g, "").slice(0, 80).trim();
        openDownload(
          `/api/download?url=${encodeURIComponent(hit.url)}&name=${encodeURIComponent(name || "track")}`,
          hit.title && hit.title.toLowerCase() !== track.title.toLowerCase() ? hit.title : undefined
        );
      } else {
        toast.error(t("download_not_found"), { duration: 6000 });
      }
    } catch {
      toast.error(t("download_not_found"), { duration: 6000 });
    }
  };

  const rows: Array<{ icon: typeof Heart; label: string; desc?: string; danger?: boolean; onClick: () => void; hidden?: boolean }> = [
    {
      icon: Sparkles,
      label: t("act_track_wave"),
      desc: t("act_track_wave_desc"),
      hidden: track.source === "radio",
      onClick: act(() => void launchTrackWave()),
    },
    {
      icon: Radio,
      label: t("act_artist"),
      desc: t("act_artist_desc"),
      hidden: !artistRadioOk,
      onClick: act(() => void launchArtistRadio()),
    },
    {
      icon: UserRound,
      label: t("act_artist_card"),
      desc: t("act_artist_card_desc"),
      hidden: track.source === "radio",
      onClick: act(() => void openArtistCard()),
    },
    {
      icon: Music4,
      label: t("act_versions"),
      desc: t("act_versions_desc"),
      hidden: track.source === "radio" || !track.title,
      onClick: () => {
        haptic("light");
        setVersionsOpen(true);
      },
    },
    {
      icon: ListPlus,
      label: t("act_add_queue"),
      hidden: track.source === "radio",
      onClick: act(() => {
        const s = usePlayer.getState();
        if (s.current) {
          s.extendQueueAfterCurrent([track]);
        } else {
          playTrack(track, queue);
        }
      }),
    },
    {
      icon: Heart,
      label: liked ? t("act_unlike") : t("act_like"),
      onClick: act(() => toggleLike(track)),
    },
    {
      icon: Download,
      label: t("act_offline"),
      hidden:
        !track.streamUrl || track.live || track.source === "youtube" || track.source === "soundcloud" || track.source === "radio",
      onClick: () => {
        haptic("light");
        void (async () => {
          try {
            const has = await offlineHas(track.id);
            if (has) {
              await offlineRemove(track.id);
              toast.success(t("offline_removed"));
            } else {
              await offlineSave(track);
              toast.success(t("offline_saved"));
            }
          } catch {
            toast.error(t("offline_unavailable"));
          }
        })();
        onClose();
      },
    },
    {
      icon: Download,
      label: t("act_download"),
      hidden: !canDownload,
      onClick: act(() => void download()),
    },
    {
      icon: Share2,
      label: t("act_share"),
      hidden: !track.permalink,
      onClick: act(() => void share()),
    },
    {
      icon: ExternalLink,
      label: t("act_source"),
      hidden: !track.permalink,
      onClick: act(() => openLink(track.permalink!)),
    },
  ];

  return (
    <AnimatePresence>
      {open && (
        <>
          <motion.button
            key="backdrop"
            type="button"
            aria-label="Закрыть"
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            onClick={onClose}
            className="fixed inset-0 z-[60] cursor-default bg-black/60 backdrop-blur-sm"
          />
          <motion.div
            key="sheet"
            role="dialog"
            aria-label={t("actions_title")}
            initial={{ y: "100%" }}
            animate={{ y: 0 }}
            exit={{ y: "100%" }}
            transition={{ type: "spring", damping: 30, stiffness: 320 }}
            className="fixed inset-x-0 bottom-0 z-[61] mx-auto max-w-[520px] rounded-t-3xl border-t border-white/[0.08] bg-[#15131C] pb-[max(14px,env(safe-area-inset-bottom))]"
          >
            <div className="flex items-start gap-3 px-5 pb-3 pt-4">
              <Artwork src={track.artworkSmall} alt="" decorative rounded="rounded-xl" className="h-11 w-11 shrink-0" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-[14.5px] font-semibold text-white">{track.title}</p>
                <p className="truncate text-[12.5px] text-white/45">{track.artist}</p>
              </div>
              <button
                type="button"
                aria-label="Закрыть"
                onClick={onClose}
                className="rounded-full bg-white/[0.06] p-2 text-white/60 transition-colors hover:text-white"
              >
                <X className="h-4.5 w-4.5" />
              </button>
            </div>

            <div className="max-h-[52vh] overflow-y-auto uplayer-scroll px-2 pb-2">
              {rows
                .filter((r) => !r.hidden)
                .map(({ icon: Icon, label, desc, onClick }) => (
                  <button
                    key={label}
                    type="button"
                    onClick={onClick}
                    className={cn(
                      "flex w-full items-center gap-3.5 rounded-2xl px-3 py-3 text-left transition-colors",
                      "hover:bg-white/[0.05] focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-violet-500/60"
                    )}
                  >
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.06] text-violet-300">
                      <Icon className="h-[18px] w-[18px]" />
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[14.5px] font-medium text-white">{label}</span>
                      {desc && <span className="block truncate text-[12px] text-white/40">{desc}</span>}
                    </span>
                  </button>
                ))}
            </div>
          </motion.div>

          {/* «Другие версии» — the original player's feature; opens on top
              of the actions sheet */}
          <VersionsSheet
            open={versionsOpen}
            onClose={() => setVersionsOpen(false)}
            seed={track}
          />
        </>
      )}
    </AnimatePresence>
  );
}
