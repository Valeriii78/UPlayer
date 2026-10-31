/**
 * Deezer catalogue mirror through api.lyrics.ovh/suggest (which is itself a
 * proxy of the Deezer public search API).
 *
 * Why this exists: api.deezer.com sits behind Akamai and 403-blocks datacenter
 * IPs — both browser-direct (fails on some user networks / VPNs) and our
 * server proxy get rejected. api.lyrics.ovh answers the same Deezer payload
 * (id, title, duration, preview mp3, artist, album art) with CORS `*` and no
 * IP filtering, so it works BOTH from the server and straight from the
 * browser. Used as an automatic fallback when the primary paths fail.
 */

import type { RawDeezerTrack } from "@/lib/deezer";

/** Upgrade http:// URLs (lyrics.ovh returns plain http) — mixed content is blocked in webviews. */
export function httpsify(url: string | undefined | null): string {
  if (!url) return "";
  return url.startsWith("http://") ? `https://${url.slice(7)}` : url;
}

interface SuggestHit {
  id?: number | string;
  title?: string;
  duration?: number;
  link?: string;
  preview?: string;
  artist?: { id?: number | string; name?: string; picture_medium?: string; picture_big?: string };
  album?: { title?: string; cover_medium?: string; cover_big?: string };
}

export async function suggestGetJson(q: string): Promise<SuggestHit[]> {
  const url = `https://api.lyrics.ovh/suggest/${encodeURIComponent(q.slice(0, 90))}`;
  let lastErr: unknown;
  // the community box is intermittent — one retry turns flaky into reliable
  for (let i = 0; i < 2; i += 1) {
    try {
      const res = await fetch(url, {
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(8000),
        cache: "no-store",
      });
      if (!res.ok) throw new Error(`suggest ${res.status}`);
      const json = (await res.json()) as { data?: SuggestHit[] };
      return Array.isArray(json.data) ? json.data : [];
    } catch (e) {
      lastErr = e;
      if (i === 0) await new Promise((r) => setTimeout(r, 300));
    }
  }
  throw lastErr instanceof Error ? lastErr : new Error("suggest failed");
}

/** Deezer search via the mirror, shaped exactly like RawDeezerTrack[]. */
export async function suggestSearch(q: string, limit = 25): Promise<RawDeezerTrack[]> {
  const hits = await suggestGetJson(q);
  const seen = new Set<string>();
  const out: RawDeezerTrack[] = [];
  for (const h of hits) {
    if (h.id == null || !h.preview || !h.title) continue;
    const key = String(h.id);
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({
      id: h.id,
      title: h.title,
      duration: h.duration,
      preview: httpsify(h.preview),
      link: httpsify(h.link),
      artist: {
        id: h.artist?.id,
        name: h.artist?.name,
        picture_medium: httpsify(h.artist?.picture_medium) || undefined,
        picture_big: httpsify(h.artist?.picture_big) || undefined,
      },
      album: {
        title: h.album?.title,
        cover_medium: httpsify(h.album?.cover_medium) || undefined,
        cover_big: httpsify(h.album?.cover_big) || undefined,
      },
    });
    if (out.length >= limit) break;
  }
  return out;
}
