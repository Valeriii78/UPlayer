import { NextRequest, NextResponse } from "next/server";
import { audiusJson } from "@/lib/audius";
import { similarity } from "@/lib/translit";

export const dynamic = "force-dynamic";

/**
 * «Скачать» для источников без прямого файла (YouTube, SoundCloud).
 *
 * YouTube-байты сами по себе недоступны: yt-dlp с датацентрового IP упирается
 * в бот-проверку («Sign in to confirm you're not a bot»), а HLS SoundCloud не
 * собирается в файл. Поэтому честный обходной путь — найти ЭТУ ЖЕ композицию
 * в открытом каталоге Audius (там лежит масса официальных и релизных копий) и
 * отдать её файл через наш прокси. Ничего не нашли — говорим об этом прямо.
 */

interface AudiusSearchTrack {
  id?: string;
  title?: string;
  duration?: number;
  is_streamable?: boolean;
  is_delete?: boolean;
  is_unlisted?: boolean;
  stem_of?: unknown;
  user?: { name?: string; handle?: string };
}

interface FindHit {
  url: string;
  title: string;
  artist: string;
  duration: number;
}

const TTL = 60 * 60 * 1000; // found — 1h
const NULL_TTL = 10 * 60 * 1000; // not found — 10 min
const cache = new Map<string, { at: number; hit: FindHit | null }>();

function clean(text: string): string {
  return text
    .replace(/\s*[([][^)\]]*(official|audio|video|lyric[s]?|remaster[^)\]]*|премьера[^)\]]*|клип|4k|hd|mv|visualizer)[)\]]/gi, "")
    .replace(/\s*[-–—]?\s*(feat|ft)\.?\s+.*$/i, "")
    .trim();
}

/** Candidate title without remix/flip markers — for SIMILARITY only; the
 *  response keeps the real title so the user sees what actually downloads. */
function softTitle(t: string): string {
  const out = t
    .replace(/\s*[([][^)\]]*(remix|flip|rework|edit|bootleg|remaster(ed)?|vip|mix)[^)\]]*[)\]]/gi, "")
    .replace(/\s*[-–—]\s*(remix|flip|rework|edit|bootleg|remaster(ed)?).*$/gi, "")
    .trim();
  return out || t;
}
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const artist = clean((sp.get("artist") ?? "").trim().slice(0, 120));
  const title = clean((sp.get("title") ?? "").trim().slice(0, 160));
  const duration = Math.max(0, Math.round(Number(sp.get("duration") ?? "0") || 0));

  if (!artist || !title) {
    return NextResponse.json({ url: null, reason: "artist and title are required" }, { status: 400 });
  }

  const key = `${artist.toLowerCase()}|${title.toLowerCase()}|${duration}`;
  const hit = cache.get(key);
  const ttl = hit?.hit ? TTL : NULL_TTL;
  if (hit && Date.now() - hit.at < ttl) {
    return NextResponse.json(hit.hit, {
      headers: { "Cache-Control": hit.hit ? "public, max-age=3600" : "no-store" },
    });
  }

  let found: FindHit | null = null;
  try {
    const res = await audiusJson("/v1/tracks/search", { query: `${artist} ${title}`, limit: "12" }, { timeoutMs: 8000 });
    const raw = (res.json as { data?: AudiusSearchTrack[] } | undefined)?.data ?? [];
    const usable = raw.filter(
      (t) =>
        t.id &&
        t.is_streamable !== false &&
        !t.is_delete &&
        !t.is_unlisted &&
        !t.stem_of &&
        t.title
    );

    let best: { t: AudiusSearchTrack; score: number } | null = null;
    for (const t of usable) {
      const uploader = t.user?.name || t.user?.handle || "";
      // re-uploads often pack «Artist - Title» into the title
      const packed = /^(.{2,80}?)\s+[–—-]\s+(.+)$/.exec(t.title ?? "");
      const candTitle = packed ? packed[2] : t.title ?? "";
      const candArtist = packed ? packed[1] : uploader;

      // compare against both the stripped-down and the raw candidate title
      const titleSim = Math.max(similarity(title, softTitle(candTitle)), similarity(title, candTitle));
      const artistSim = Math.max(similarity(artist, candArtist), similarity(artist, uploader));
      const durOk = duration > 0 && t.duration ? Math.abs(t.duration - duration) <= 8 : null;
      // a 4-minute query should not download a 7-minute mashup: a big length
      // gap is only forgiven when the title is near-identical
      const durMismatch = duration > 0 && t.duration ? Math.abs(t.duration - duration) > 25 : false;
      if (durMismatch && titleSim < 0.9) continue;

      const score =
        titleSim * 0.6 + artistSim * 0.4 + (durOk ? 0.15 : duration > 0 ? -0.1 : 0);
      if (titleSim >= 0.5 && artistSim >= 0.4 && (!best || score > best.score)) {
        best = { t, score };
      }
    }

    if (best) {
      found = {
        url: `/api/audius/v1/tracks/${best.t.id}/stream`,
        title: best.t.title ?? title,
        artist,
        duration: best.t.duration ?? 0,
      };
    }
  } catch {
    // leave found = null — honest «no copy found»
  }

  cache.set(key, { at: Date.now(), hit: found });
  if (cache.size > 400) {
    const oldest = [...cache.entries()].sort((a, b) => a[1].at - b[1].at).slice(0, 60);
    for (const [k] of oldest) cache.delete(k);
  }

  return NextResponse.json(found, {
    headers: { "Cache-Control": found ? "public, max-age=3600" : "no-store" },
  });
}
