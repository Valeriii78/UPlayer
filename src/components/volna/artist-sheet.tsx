"use client";

import { useEffect, useState } from "react";
import { Loader2, Play, X } from "lucide-react";
import { Track } from "@/lib/types";
import {
  DeezerAlbum,
  DeezerRelatedArtist,
  deezerAlbumTracks,
  deezerArtistAlbums,
  deezerArtistRelated,
  deezerArtistTop,
  searchDeezer,
  searchDeezerArtist,
} from "@/lib/deezer-client";
import { httpsify } from "@/lib/deezer-suggest";
import { findArtistTracks } from "@/lib/artist-tracks";
import { TrackRow } from "@/components/volna/track-row";
import { Artwork } from "@/components/volna/artwork";
import { usePlayer } from "@/lib/store/player";
import { useArtistView } from "@/lib/store/artist-view";
import { haptic } from "@/lib/telegram";
import { useT } from "@/lib/i18n";
import { resolveLang, useSettings } from "@/lib/store/settings";
import { cn } from "@/lib/utils";

/**
 * Artist page, as in the original: photo + listeners count, «Слушать»
 * (popular tracks), albums & singles, similar artists. Data: Deezer, with a
 * name-based multi-source fallback (YouTube, Audius, …) so the card NEVER
 * dead-ends with «треки не найдены» just because api.deezer.com is
 * unreachable on the user's network.
 */

export interface ArtistInfo {
  id: string;
  name: string;
  picture: string | null;
  fans: number;
}

const COMPACT_LOCALE: Record<string, string> = {
  ru: "ru-RU",
  en: "en-US",
  az: "az",
  uk: "uk-UA",
  de: "de-DE",
  fr: "fr-FR",
  es: "es-ES",
  it: "it-IT",
  tr: "tr-TR",
  pt: "pt-PT",
  pl: "pl-PL",
  id: "id-ID",
  nl: "nl-NL",
  ar: "ar",
  fa: "fa",
  ja: "ja-JP",
  ko: "ko-KR",
  hi: "hi-IN",
  zh: "zh-CN",
};

/** Localised «12,5 млн» / "12.5M" / "1250万" fan counts. */
function fmtFans(n: number, lang: string): string {
  try {
    const loc = COMPACT_LOCALE[lang] ?? "en-US";
    return new Intl.NumberFormat(loc, { notation: "compact", maximumFractionDigits: 1 }).format(n);
  } catch {
    if (n >= 1_000_000) return `${(n / 1_000_000).toFixed(1)}M`;
    if (n >= 1_000) return `${Math.round(n / 1000)}K`;
    return String(n);
  }
}

export function openArtist(artist: ArtistInfo, onOpen: (a: ArtistInfo) => void) {
  haptic("light");
  onOpen(artist);
}

export function GlobalArtistSheet() {
  const artist = useArtistView((s) => s.artist);
  const open = useArtistView((s) => s.open);
  const close = useArtistView((s) => s.close);
  return <ArtistSheet artist={artist} onClose={close} onOpenArtist={open} />;
}

export function ArtistSheet({
  artist,
  onClose,
  onOpenArtist,
}: {
  artist: ArtistInfo | null;
  onClose: () => void;
  onOpenArtist: (a: ArtistInfo) => void;
}) {
  const t = useT();
  const lang = useSettings((s) => resolveLang({ lang: s.lang, detectedLang: s.detectedLang }));
  const playTrack = usePlayer((s) => s.playTrack);
  const [data, setData] = useState<{
    key: string;
    top: Track[];
    albums: DeezerAlbum[];
    related: DeezerRelatedArtist[];
    picture: string | null;
    fans: number;
    loading: boolean;
  } | null>(null);
  const [openAlbumRaw, setOpenAlbum] = useState<{ artistId: string; id: string; title: string; tracks: Track[] } | null>(null);

  // keyed by NAME: the card may open without a Deezer id (name-only) and
  // resolve the id (photo/fans) while the tracks load
  const reqKey = artist ? artist.name : "";
  const fresh = data?.key === reqKey && reqKey !== "";

  useEffect(() => {
    if (!artist) return;
    const key = artist.name;
    let cancelled = false;
    void (async () => {
      let id = artist.id;
      let picture = artist.picture;
      let fans = artist.fans;

      // opened name-only (artist card from the player / track actions):
      // resolve the Deezer profile for photo + fans, best effort
      if (!id) {
        const found = await searchDeezerArtist(artist.name).catch(() => null);
        if (found?.name) {
          id = found.id ? String(found.id) : "";
          picture = picture || httpsify(found.picture_big) || httpsify(found.picture_medium) || null;
          fans = fans || found.nb_fan || 0;
        }
      }

      let top: Track[] = [];
      let al: DeezerAlbum[] = [];
      let rel: DeezerRelatedArtist[] = [];
      if (id) {
        [top, al, rel] = await Promise.all([
          deezerArtistTop(id, 20).catch(() => []),
          deezerArtistAlbums(id, 12),
          deezerArtistRelated(id, 8),
        ]);
      }
      if (cancelled) return;

      if (top.length === 0) {
        // both api.deezer.com (Akamai) and our proxy can fail on some networks —
        // the lyrics.ovh mirror of the Deezer search always answers, so build
        // the top list from it, filtered to this artist
        const byName = await searchDeezer(artist.name, 40).catch(() => []);
        const name = artist.name.toLowerCase();
        const exact = byName.filter((t) => t.artist.toLowerCase() === name);
        const loose = byName.filter(
          (t) => t.artist.toLowerCase().includes(name) || name.includes(t.artist.toLowerCase())
        );
        top = exact.length ? exact.slice(0, 20) : loose.slice(0, 20);
      }
      if (cancelled) return;

      if (top.length === 0) {
        // final fallback: the same multi-source pipeline as the main search
        // (YouTube, Audius, SoundCloud, …) filtered by the artist name —
        // works even when every Deezer path is unreachable
        top = await findArtistTracks(artist.name, 20).catch(() => []);
      }
      if (cancelled) return;
      setData({ key, top, albums: al, related: rel, picture, fans, loading: false });
    })();
    return () => {
      cancelled = true;
    };
  }, [artist]);

  const openAlbum = openAlbumRaw && openAlbumRaw.artistId === artist?.name ? openAlbumRaw : null;
  const top = fresh ? data?.top ?? [] : [];
  const albums = fresh ? data?.albums ?? [] : [];
  const related = fresh ? data?.related ?? [] : [];
  const shownPicture = fresh ? data?.picture ?? artist?.picture ?? null : artist?.picture ?? null;
  const shownFans = fresh ? data?.fans ?? artist?.fans ?? 0 : artist?.fans ?? 0;
  const loading = !fresh;



  if (!artist) return null;

  return (
    <div className="fixed inset-0 z-[70] flex items-end justify-center" role="dialog" aria-modal="true" aria-label={artist.name}>
      <button type="button" aria-label="Закрыть" onClick={onClose} className="absolute inset-0 bg-black/70 backdrop-blur-sm" />
      <div className="relative z-10 flex max-h-[88dvh] w-full max-w-[520px] flex-col overflow-hidden rounded-t-[24px] border-t border-white/[0.08] bg-[var(--surface-2,#17171d)]">
        <div className="relative flex items-center gap-4 overflow-hidden p-5">
          <div aria-hidden className="absolute inset-0 bg-gradient-to-b from-violet-600/25 to-transparent" />
          <Artwork src={shownPicture} alt="" decorative rounded="rounded-2xl" className="relative h-20 w-20 shrink-0" />
          <div className="relative min-w-0 flex-1">
            <h2 className="truncate font-display text-[20px] font-bold text-white">{artist.name}</h2>
            {shownFans > 0 && (
              <p className="mt-0.5 text-[13px] text-white/50">
                {fmtFans(shownFans, lang)} {t("artist_listeners")}
              </p>
            )}
            <button
              type="button"
              disabled={loading || top.length === 0}
              onClick={() => {
                haptic("medium");
                playTrack(top[0], top);
              }}
              className={cn(
                "mt-2 inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-[13px] font-semibold text-white",
                "bg-gradient-to-r from-violet-600 to-blue-600 disabled:opacity-40"
              )}
            >
              <Play className="h-4 w-4" fill="currentColor" />
              {t("artist_play")}
            </button>
          </div>
          <button
            type="button"
            aria-label={t("common_close")}
            onClick={onClose}
            className="relative -mr-1 -mt-1 rounded-full p-2 text-white/60 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="volna-scroll flex-1 overflow-y-auto px-4 pb-6">
          {loading && (
            <div className="flex items-center justify-center gap-2 py-10 text-[13px] text-white/50">
              <Loader2 className="h-4 w-4 animate-spin" />
              {t("common_loading")}
            </div>
          )}

          {!loading && top.length > 0 && (
            <section className="mt-2">
              <h3 className="mb-1 text-[13px] font-semibold uppercase tracking-wider text-white/40">
                {t("artist_popular")}
              </h3>
              {top.map((track) => (
                <TrackRow key={track.id} track={track} queue={top} />
              ))}
            </section>
          )}

          {!loading && openAlbum && (
            <section className="mt-4 rounded-2xl border border-white/[0.08] bg-white/[0.03] p-3">
              <div className="mb-2 flex items-center justify-between gap-2">
                <p className="truncate text-[14px] font-semibold text-white">{openAlbum.title}</p>
                <div className="flex shrink-0 items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      haptic("medium");
                      if (openAlbum.tracks.length) playTrack(openAlbum.tracks[0], openAlbum.tracks);
                    }}
                    className="inline-flex h-7 items-center gap-1 rounded-full bg-gradient-to-r from-violet-600 to-blue-600 px-3 text-[12px] font-semibold text-white"
                  >
                    <Play className="h-3.5 w-3.5" fill="currentColor" />
                    {t("artist_play_album")}
                  </button>
                  <button
                    type="button"
                    onClick={() => setOpenAlbum(null)}
                    className="text-[12px] text-white/50 hover:text-white"
                  >
                    {t("common_close")}
                  </button>
                </div>
              </div>
              {openAlbum.tracks.map((track) => (
                <TrackRow key={track.id} track={track} queue={openAlbum.tracks} />
              ))}
            </section>
          )}

          {!loading && albums.length > 0 && (
            <section className="mt-4">
              <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-white/40">
                {t("artist_releases")}
              </h3>
              <div className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
                {albums.map((al) => (
                  <button
                    key={al.id}
                    type="button"
                    onClick={() => {
                      haptic("light");
                      void deezerAlbumTracks(String(al.id)).then((tracks) => {
                        if (tracks.length && artist) setOpenAlbum({ artistId: artist.name, id: String(al.id), title: al.title, tracks });
                      });
                    }}
                    className="w-[104px] shrink-0 text-left"
                  >
                    <Artwork src={al.cover_big ?? al.cover_medium ?? null} alt="" decorative rounded="rounded-xl" className="aspect-square w-full" />
                    <p className="mt-1.5 truncate text-[12px] font-medium text-white/80">{al.title}</p>
                    <p className="truncate text-[11px] text-white/40">
                      {al.record_type === "single" ? t("artist_single") : t("artist_album")}
                    </p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {!loading && related.length > 0 && (
            <section className="mt-4">
              <h3 className="mb-2 text-[13px] font-semibold uppercase tracking-wider text-white/40">
                {t("artist_similar")}
              </h3>
              <div className="scrollbar-none -mx-4 flex gap-3 overflow-x-auto px-4 pb-1">
                {related.map((r) => (
                  <button
                    key={r.id}
                    type="button"
                    onClick={() =>
                      onOpenArtist({ id: String(r.id), name: r.name, picture: r.picture_big || r.picture_medium || null, fans: r.nb_fan ?? 0 })
                    }
                    className="w-[88px] shrink-0 text-center"
                  >
                    <Artwork src={r.picture_medium ?? r.picture_big ?? null} alt="" decorative rounded="rounded-full" className="aspect-square w-full" />
                    <p className="mt-1.5 truncate text-[12px] font-medium text-white/80">{r.name}</p>
                  </button>
                ))}
              </div>
            </section>
          )}

          {!loading && top.length === 0 && (
            <p className="py-10 text-center text-[13px] text-white/40">{t("search_nothing")}</p>
          )}
        </div>
      </div>
    </div>
  );
}
