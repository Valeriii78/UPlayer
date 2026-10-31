import { NextRequest, NextResponse } from "next/server";
import { Track } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Real per-country charts from Apple — no invented data.
 *
 * PRIMARY:  Apple Music "Top Songs" (most-played) — official, live chart.
 *           https://rss.marketingtools.apple.com/api/v2/{country}/music/most-played/100/songs.json
 *           Updated daily by Apple, reflects what is actually playing.
 *           NOTE: the legacy itunes.apple.com/{country}/rss/topsongs feed is
 *           FROZEN for several storefronts (e.g. UA stuck in 2023) — it must
 *           never be the primary source.
 * FALLBACK: legacy iTunes RSS topsongs (ships inline 30s previews) — only if
 *           the primary feed is unreachable. The mirror
 *           rss.applemarketingtools.com sometimes bounces 301/502, so we
 *           retry and keep the last good copy (stale-while-error).
 * ENRICH:   iTunes lookup API (preview URL, real duration, album, year,
 *           genre) — with &country= so local-catalog tracks resolve.
 *
 *   /api/apple/chart?country=ua&limit=25
 *
 * The feeds send no CORS headers, so they are proxied here and cached 1h.
 * Playback: 30-second previews (source "itunes").
 */

const FEED_TTL_MS = 60 * 60 * 1000;

interface FeedSong {
  id: string;
  name: string;
  artist: string;
  artistId?: string;
  artwork?: string;
  album?: string | null;
  releaseDate?: string | null;
  genre?: string | null;
  previewUrl?: string;
  durationMs?: number;
}

interface CachedFeed {
  at: number;
  songs: FeedSong[];
  updated: string | null;
  source: "top" | "legacy";
}

const feedCache = new Map<string, CachedFeed>();
const lastGood = new Map<string, CachedFeed>();

interface MarketingSong {
  artistName: string;
  id: string;
  name: string;
  artworkUrl100?: string;
  url?: string;
  releaseDate?: string;
  genres?: Array<string | { name?: string }>;
  artistId?: number;
  artistUrl?: string;
}

const ALLOWED = new Set([
  "us", "ua", "ru", "gb", "de", "pl", "fr", "es", "it", "tr", "az", "by", "kz",
  "cz", "ro", "nl", "se", "br", "mx", "ca", "au", "jp", "kr", "in", "za", "eg",
]);

interface iTunesLookup {
  results: Array<{
    previewUrl?: string;
    trackTimeMillis?: number;
    artworkUrl100?: string;
    collectionName?: string;
    releaseDate?: string;
    primaryGenreName?: string;
    trackId?: number;
    artistId?: number;
  }>;
}

/* ------------------------------- helpers ------------------------------- */

/** The Apple RSS CDN occasionally answers 301/502 on the first hit. */
async function fetchWithRetry(url: string, attempts = 3): Promise<Response> {
  let lastErr: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      const res = await fetch(url, {
        signal: AbortSignal.timeout(9000),
        cache: "no-store",
        headers: { "User-Agent": "Mozilla/5.0 (compatible; VOLNA-Music/1.0)" },
        redirect: "follow",
      });
      if (res.ok) return res;
      lastErr = new Error(`HTTP ${res.status}`);
    } catch (e) {
      lastErr = e;
    }
    await new Promise((r) => setTimeout(r, 350 * (i + 1)));
  }
  throw lastErr instanceof Error ? lastErr : new Error("fetch failed");
}

/* ------------------------------- sources ------------------------------- */

/** Official live Apple Music "Top Songs" chart — the source of truth. */
async function fetchTopSongsFeed(
  country: string
): Promise<{ songs: FeedSong[]; updated: string | null }> {
  const res = await fetchWithRetry(
    `https://rss.marketingtools.apple.com/api/v2/${country}/music/most-played/100/songs.json`
  );
  const json = (await res.json()) as {
    feed?: { updated?: string; results?: MarketingSong[] };
  };
  const songs = (json.feed?.results ?? []).flatMap((s) => {
    if (!s.id || !s.name || !s.artistName) return [];
    const g0 = s.genres?.[0];
    return [{
      id: String(s.id),
      name: s.name,
      artist: s.artistName,
      artistId: s.artistId ? String(s.artistId) : undefined,
      artwork: (s.artworkUrl100 ?? "").replace(/\/100x100bb\./, "/512x512bb.") || undefined,
      releaseDate: s.releaseDate ?? null,
      genre: typeof g0 === "string" ? g0 : g0?.name ?? null,
    } satisfies FeedSong];
  });
  return { songs, updated: json.feed?.updated ?? null };
}

/** Legacy iTunes RSS — last-resort fallback (previews inline, may be stale). */
async function fetchLegacyFeed(country: string): Promise<FeedSong[]> {
  const res = await fetchWithRetry(
    `https://itunes.apple.com/${country}/rss/topsongs/limit=100/json`,
    2
  );
  const json = (await res.json()) as {
    feed?: { entry?: Array<Record<string, unknown>> };
  };
  const entries = json.feed?.entry ?? [];

  return entries.flatMap((e) => {
    const id = String(
      (e.id as { attributes?: { "im:id"?: string } })?.attributes?.["im:id"] ?? ""
    );
    const name = String((e["im:name"] as { label?: string })?.label ?? "");
    const artist = String((e["im:artist"] as { label?: string })?.label ?? "");
    if (!id || !name || !artist) return [];

    const images = (e["im:image"] as Array<{ label?: string }> | undefined) ?? [];
    const big = images.at(-1)?.label ?? "";
    const artwork = big.replace(/\/\d+x\d+bb\./, "/512x512bb.");

    const album =
      ((e["im:collection"] as { "im:name"?: { label?: string } })?.["im:name"]
        ?.label as string | undefined) ?? null;
    const releaseDate =
      ((e["im:releaseDate"] as { label?: string })?.label as string | undefined) ?? null;
    const genre =
      ((e.category as { attributes?: { term?: string } })?.attributes?.term as string | undefined) ?? null;

    // preview 30s rides along as an enclosure link
    let previewUrl: string | undefined;
    let durationMs: number | undefined;
    const links = e.link;
    if (Array.isArray(links)) {
      for (const l of links) {
        const attrs = (l as { attributes?: { rel?: string; href?: string } }).attributes;
        const dur = (l as { "im:duration"?: { label?: string } })?.["im:duration"]?.label;
        if (attrs?.rel === "enclosure" && attrs.href) {
          previewUrl = attrs.href;
          const ms = Number(dur);
          if (Number.isFinite(ms) && ms > 0) durationMs = ms;
          break;
        }
      }
    }

    return [{
      id, name, artist, artwork, album, releaseDate, genre, previewUrl, durationMs,
    } satisfies FeedSong];
  });
}

async function fetchFeed(country: string): Promise<CachedFeed> {
  const key = country.toLowerCase();
  const hit = feedCache.get(key);
  if (hit && Date.now() - hit.at < FEED_TTL_MS) return hit;

  // 1) official live chart
  try {
    const { songs, updated } = await fetchTopSongsFeed(key);
    if (songs.length > 0) {
      const entry: CachedFeed = { at: Date.now(), songs, updated, source: "top" };
      feedCache.set(key, entry);
      lastGood.set(key, entry);
      return entry;
    }
  } catch {
    /* fall through */
  }

  // 2) legacy RSS fallback
  try {
    const songs = await fetchLegacyFeed(key);
    if (songs.length > 0) {
      const entry: CachedFeed = { at: Date.now(), songs, updated: null, source: "legacy" };
      feedCache.set(key, entry);
      lastGood.set(key, entry);
      return entry;
    }
  } catch {
    /* fall through */
  }

  // 3) last good copy, even if expired — charts must never go blank
  const stale = lastGood.get(key);
  if (stale) return stale;

  throw new Error("all chart sources failed");
}

/* ------------------------------- handler ------------------------------- */

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const country = (sp.get("country") ?? "").toLowerCase();
  const limit = Math.min(50, Math.max(1, Number(sp.get("limit") ?? 25)));

  if (!ALLOWED.has(country)) {
    return NextResponse.json({ error: "Unsupported country", tracks: [] }, { status: 400 });
  }

  try {
    const feed = await fetchFeed(country);
    const songs = feed.songs.slice(0, limit);

    // resolve previews / real durations / album via lookup — with &country=
    // so storefront-local tracks resolve (default is the US catalog!)
    let lookup: iTunesLookup["results"] = [];
    try {
      const ids = songs.map((s) => s.id).filter(Boolean);
      const lr = await fetch(
        `https://itunes.apple.com/lookup?id=${ids.slice(0, 50).join(",")}&country=${country}&entity=song`,
        { signal: AbortSignal.timeout(9000), cache: "no-store" }
      );
      if (lr.ok) {
        const lj = (await lr.json()) as iTunesLookup;
        lookup = lj.results ?? [];
      }
    } catch {
      // tracks still render without previews; play falls back to search
    }
    const byId = new Map(lookup.map((r) => [String(r.trackId ?? ""), r]));

    const tracks: Track[] = songs.map((s, i) => {
      const meta = byId.get(s.id);
      const realDuration = meta?.trackTimeMillis
        ? Math.round(meta.trackTimeMillis / 1000)
        : s.durationMs
          ? Math.round(s.durationMs / 1000)
          : 30;
      return {
        id: `itunes:${country}:${s.id}`,
        source: "itunes",
        nativeId: s.id,
        title: s.name,
        artist: s.artist,
        artistId: s.artistId ?? (meta?.artistId ? String(meta.artistId) : ""),
        album: s.album ?? meta?.collectionName ?? null,
        artworkSmall: s.artwork ?? (meta?.artworkUrl100 ? meta.artworkUrl100.replace(/\/100x100bb\./, "/512x512bb.") : null),
        artworkLarge: (meta?.artworkUrl100 ? meta.artworkUrl100.replace(/\/100x100bb\./, "/512x512bb.") : null) ?? s.artwork ?? null,
        duration: realDuration,
        genre: s.genre ?? meta?.primaryGenreName ?? null,
        mood: null,
        playCount: 0,
        favoriteCount: 0,
        releaseDate: s.releaseDate ?? meta?.releaseDate ?? null,
        createdAt: null,
        streamUrl: s.previewUrl ?? meta?.previewUrl ?? "",
        permalink: `https://music.apple.com/${country}/song/${s.id}`,
        previewOnly: true,
        position: i + 1,
      } as Track;
    });

    return NextResponse.json(
      { tracks, country, source: feed.source, updated: feed.updated },
      { headers: { "Cache-Control": "public, max-age=300, stale-while-revalidate=3600" } }
    );
  } catch {
    return NextResponse.json({ error: "Chart feed unavailable", tracks: [] }, { status: 502 });
  }
}
