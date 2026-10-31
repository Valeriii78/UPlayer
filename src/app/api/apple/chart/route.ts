import { NextRequest, NextResponse } from "next/server";
import { Track } from "@/lib/types";

export const dynamic = "force-dynamic";

/**
 * Real per-country charts from the official Apple Music RSS feed
 * (rss.marketingtools.apple.com) — the honest replacement for invented
 * charts. 25+ storefronts incl. UA/RU/US/GB/DE/PL/FR. No API key needed.
 *
 *   /api/apple/chart?country=ua&limit=25
 *
 * The feed has no CORS headers, so it is proxied here and cached 1 hour.
 * Playback: 30-second previews (source "itunes").
 */

const FEED_TTL_MS = 60 * 60 * 1000;
const feedCache = new Map<string, { at: number; data: AppleSong[] }>();

interface AppleSong {
  artistName: string;
  id: string;
  name: string;
  artworkUrl100?: string;
  url?: string;
  // RSS ships genre objects ("Pop" etc.), not strings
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
    trackId?: number;
  }>;
}

async function fetchFeed(country: string): Promise<AppleSong[]> {
  const key = country.toLowerCase();
  const hit = feedCache.get(key);
  if (hit && Date.now() - hit.at < FEED_TTL_MS) return hit.data;

  const res = await fetch(
    `https://rss.marketingtools.apple.com/api/v2/${key}/music/most-played/100/songs.json`,
    { signal: AbortSignal.timeout(12000), cache: "no-store" }
  );
  if (!res.ok) throw new Error(`Apple feed failed: ${res.status}`);
  const json = (await res.json()) as { feed?: { results?: AppleSong[] } };
  const data = json.feed?.results ?? [];
  feedCache.set(key, { at: Date.now(), data });
  return data;
}

function art(url: string | undefined): string {
  return (url ?? "").replace(/\/100x100bb\./, "/512x512bb.");
}

export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const country = (sp.get("country") ?? "").toLowerCase();
  const limit = Math.min(50, Math.max(1, Number(sp.get("limit") ?? 25)));

  if (!ALLOWED.has(country)) {
    return NextResponse.json({ error: "Unsupported country", tracks: [] }, { status: 400 });
  }

  try {
    const songs = (await fetchFeed(country)).slice(0, limit);

    // previews come from the iTunes lookup API — batch-resolve, tolerate fails
    const ids = songs.map((s) => s.id).filter(Boolean);
    let lookup: iTunesLookup["results"] = [];
    try {
      const lr = await fetch(
        `https://itunes.apple.com/lookup?id=${ids.slice(0, 50).join(",")}&entity=song`,
        { signal: AbortSignal.timeout(12000), cache: "no-store" }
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
      const g0 = s.genres?.[0];
      const genreName = typeof g0 === "string" ? g0 : g0?.name ?? null;
      return {
        id: `itunes:${country}:${s.id}`,
        source: "itunes",
        nativeId: s.id,
        title: s.name,
        artist: s.artistName,
        artistId: String(s.artistId ?? ""),
        album: meta?.collectionName ?? null,
        artworkSmall: art(s.artworkUrl100) || null,
        artworkLarge: art(meta?.artworkUrl100) || art(s.artworkUrl100) || null,
        duration: meta?.trackTimeMillis ? Math.round(meta.trackTimeMillis / 1000) : 30,
        genre: genreName,
        mood: null,
        playCount: 0,
        favoriteCount: 0,
        releaseDate: meta?.releaseDate ?? null,
        createdAt: null,
        streamUrl: meta?.previewUrl ?? "",
        permalink: s.url ?? null,
        previewOnly: true,
        position: i + 1,
      } as Track;
    });

    return NextResponse.json(
      { tracks, country },
      { headers: { "Cache-Control": "public, max-age=600, stale-while-revalidate=3600" } }
    );
  } catch {
    return NextResponse.json({ error: "Chart feed unavailable", tracks: [] }, { status: 502 });
  }
}
