import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { NextRequest, NextResponse } from "next/server";
import { Track, splitArtistTitle } from "@/lib/types";
import { scResolveUrl } from "@/lib/soundcloud";
import { toSCTrack } from "@/lib/soundcloud-client";

const execFileAsync = promisify(execFile);

export const dynamic = "force-dynamic";
export const maxDuration = 120;

/**
 * Playlist import — «Импорт музыки» as in the original.
 *
 *   POST /api/import { url }  ->  { name, tracks, stubs }
 *
 * Supported: YouTube playlists (Piped), SoundCloud sets, Audius playlists.
 * Yandex Music links return `stubs` (artist+title pairs) — the client then
 * matches every stub against the connected sources, same as the «Списком»
 * mode (CSV import from Spotify via Exportify etc.).
 */

interface PipedPlaylist {
  name?: string;
  nextpage?: string;
  relatedStreams?: Array<{
    url?: string;
    title?: string;
    uploaderName?: string;
    duration?: number;
    thumbnail?: string;
  }>;
}

const PIPED_HOSTS = [
  "https://api.piped.private.coffee",
  "https://pipedapi.ducks.party",
  "https://pipedapi.kavin.rocks",
];

function ytId(url: URL): string | null {
  return url.searchParams.get("list");
}

function ytTrack(id: string, title: string, uploader: string, duration: number, thumb: string): Track {
  const names = splitArtistTitle(title, uploader || "YouTube");
  return {
    id: `yt:${id}`,
    source: "youtube",
    nativeId: id,
    title: names.title,
    artist: names.artist,
    artistId: "",
    artworkSmall: thumb,
    artworkLarge: thumb,
    duration,
    genre: null,
    mood: null,
    playCount: 0,
    favoriteCount: 0,
    releaseDate: null,
    createdAt: null,
    streamUrl: `/api/youtube/stream/${id}`,
    permalink: `https://www.youtube.com/watch?v=${id}`,
  };
}

function ytdlpBin(): string {
  return process.env.YTDLP_PATH?.trim() || `${process.cwd()}/bin/yt-dlp`;
}

interface YtDlpEntry {
  id?: string;
  title?: string;
  uploader?: string;
  channel?: string;
  duration?: number;
}

/** YouTube playlist via yt-dlp --flat-playlist (Piped mirrors ship empty streams). */
async function importYoutubeYtdlp(listId: string): Promise<{ name: string; tracks: Track[] }> {
  const { stdout } = await execFileAsync(
    ytdlpBin(),
    ["--flat-playlist", "--no-warnings", "-J", `https://www.youtube.com/playlist?list=${listId}`],
    { timeout: 90000, maxBuffer: 32 * 1024 * 1024 }
  );
  const data = JSON.parse(stdout) as { title?: string; entries?: YtDlpEntry[] };
  const tracks: Track[] = [];
  for (const e of data.entries ?? []) {
    if (!e.id || !e.title) continue;
    if (!e.duration || e.duration <= 0 || e.duration > 1200) continue;
    const thumb = `https://i.ytimg.com/vi/${e.id}/mqdefault.jpg`;
    tracks.push(ytTrack(e.id, e.title, e.uploader || e.channel || "YouTube", e.duration, thumb));
  }
  if (!tracks.length) throw new Error("youtube-empty");
  return { name: data.title ?? "YouTube playlist", tracks };
}

async function importYoutube(listId: string): Promise<{ name: string; tracks: Track[] }> {
  // primary: yt-dlp flat extraction (reliable)
  try {
    return await importYoutubeYtdlp(listId);
  } catch {
    // fall through to Piped mirrors
  }
  for (const host of PIPED_HOSTS) {
    try {
      const res = await fetch(`${host}/playlists/${listId}`, {
        signal: AbortSignal.timeout(15000),
        headers: { Accept: "application/json" },
      });
      if (!res.ok) continue;
      const data = (await res.json()) as PipedPlaylist & { nextpage?: string };
      const streams = [...(data.relatedStreams ?? [])];

      // big playlists paginate via nextpage — follow a few pages
      let nextpage = data.nextpage;
      for (let page = 0; page < 10 && nextpage; page += 1) {
        const pres = await fetch(
          `${host}/playlists/nextpage?playlistId=${encodeURIComponent(listId)}&nextpage=${encodeURIComponent(nextpage)}`,
          { signal: AbortSignal.timeout(15000), headers: { Accept: "application/json" } }
        );
        if (!pres.ok) break;
        const pj = (await pres.json()) as { nextpage?: string; relatedStreams?: PipedPlaylist["relatedStreams"] };
        streams.push(...(pj.relatedStreams ?? []));
        if (!pj.nextpage || pj.nextpage === nextpage) break;
        nextpage = pj.nextpage;
      }

      const tracks: Track[] = [];
      for (const s of streams) {
        const m = (s.url ?? "").match(/[?&]v=([A-Za-z0-9_-]{6,})/);
        if (!m || !s.title) continue;
        if (!s.duration || s.duration <= 0 || s.duration > 1200) continue;
        tracks.push(
          ytTrack(m[1], s.title, s.uploaderName ?? "YouTube", s.duration, (s.thumbnail ?? "").replace(/=w\d+-h\d+/, "=w544-h544"))
        );
      }
      if (tracks.length) return { name: data.name ?? "YouTube playlist", tracks };
    } catch {
      // next mirror
    }
  }
  throw new Error("youtube-unavailable");
}

async function importAudius(url: URL, slug: string): Promise<{ name: string; tracks: Track[] }> {
  const host = url.hostname === "audius.co" ? "https://discoveryprovider.audius.co" : `https://${url.hostname}`;
  const res = await fetch(`${host}/v1/playlists/${slug}/tracks?app_name=UPlayer`, {
    signal: AbortSignal.timeout(12000),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error("audius-unavailable");
  const json = (await res.json()) as { data?: RawAudiusPlaylistTrack[] };
  const tracks: Track[] = [];
  for (const raw of json.data ?? []) {
    if (!raw?.id || raw.is_delete || raw.is_unlisted) continue;
    const art = raw.artwork ?? {};
    tracks.push({
      id: raw.id,
      source: "audius",
      nativeId: raw.id,
      title: raw.title ?? "Без названия",
      artist: splitArtistTitle(raw.title ?? "", raw.user?.name || raw.user?.handle || "Неизвестный артист").artist,
      artistId: raw.user?.id ?? "",
      artworkSmall: art["150x150"] ?? art["480x480"] ?? null,
      artworkLarge: art["1000x1000"] ?? art["480x480"] ?? null,
      duration: raw.duration ?? 0,
      genre: raw.genre ?? null,
      mood: null,
      playCount: raw.play_count ?? 0,
      favoriteCount: 0,
      releaseDate: null,
      createdAt: null,
      streamUrl: `/api/audius/v1/tracks/${raw.id}/stream`,
      permalink: raw.permalink ? `https://audius.co${raw.permalink}` : null,
    });
  }
  if (!tracks.length) throw new Error("audius-empty");
  return { name: "Audius playlist", tracks };
}

interface RawAudiusPlaylistTrack {
  id: string;
  title?: string;
  duration?: number;
  genre?: string | null;
  play_count?: number;
  permalink?: string | null;
  is_delete?: boolean;
  is_unlisted?: boolean;
  artwork?: Record<string, string> | null;
  user?: { name?: string; handle?: string; id?: string };
}

async function importYandex(url: URL): Promise<{ name: string; stubs: Array<{ artist: string; title: string }> }> {
  // public playlists: https://music.yandex.ru/users/{user}/playlists/{kind}
  const m = url.pathname.match(/\/users\/([^/]+)\/playlists\/(\d+)/);
  if (!m) throw new Error("yandex-parse");
  const [, owner, kind] = m;
  const res = await fetch(`https://music.yandex.ru/handlers/playlist.jsx?owner=${owner}&kinds=${kind}`, {
    signal: AbortSignal.timeout(12000),
    headers: {
      Accept: "application/json",
      "User-Agent": "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36",
    },
  });
  if (!res.ok) throw new Error("yandex-unavailable");
  const data = (await res.json()) as {
    playlist?: {
      title?: string;
      tracks?: Array<{ title?: string; artists?: Array<{ name?: string }> }>;
    };
  };
  const stubs = (data.playlist?.tracks ?? [])
    .map((tr) => ({
      title: tr.title ?? "",
      artist: tr.artists?.[0]?.name ?? "",
    }))
    .filter((s) => s.title);
  if (!stubs.length) throw new Error("yandex-empty");
  return { name: data.playlist?.title ?? "Yandex playlist", stubs };
}

export async function POST(request: NextRequest) {
  let url = "";
  try {
    const body = (await request.json()) as { url?: string };
    url = (body.url ?? "").trim();
  } catch {
    return NextResponse.json({ error: "bad request" }, { status: 400 });
  }
  if (!url) return NextResponse.json({ error: "bad request" }, { status: 400 });

  let parsed: URL;
  try {
    parsed = new URL(url.startsWith("http") ? url : `https://${url}`);
  } catch {
    return NextResponse.json({ error: "bad url" }, { status: 400 });
  }
  const host = parsed.hostname.replace(/^www\./, "");

  try {
    // --- YouTube playlist -------------------------------------------------
    if (host === "youtube.com" || host === "music.youtube.com") {
      const list = ytId(parsed);
      if (!list) return NextResponse.json({ error: "no playlist id" }, { status: 400 });
      const { name, tracks } = await importYoutube(list);
      return NextResponse.json({ name, tracks });
    }

    // --- SoundCloud set ----------------------------------------------------
    if (host === "soundcloud.com" || host === "snd.sc") {
      const raws = await scResolveUrl(parsed.toString());
      const tracks = raws.map(toSCTrack);
      if (!tracks.length) return NextResponse.json({ error: "not found" }, { status: 404 });
      return NextResponse.json({ name: "SoundCloud", tracks });
    }

    // --- Audius playlist ---------------------------------------------------
    if (host.endsWith("audius.co")) {
      const slug = parsed.pathname.split("/").filter(Boolean).pop() ?? "";
      const { name, tracks } = await importAudius(parsed, slug);
      return NextResponse.json({ name, tracks });
    }

    // --- Yandex Music -> stubs ---------------------------------------------
    if (host.endsWith("yandex.ru") || host.endsWith("yandex.com")) {
      const { name, stubs } = await importYandex(parsed);
      return NextResponse.json({ name, stubs });
    }

    return NextResponse.json({ error: "unsupported" }, { status: 400 });
  } catch (e) {
    const code = String((e as Error).message ?? "failed");
    return NextResponse.json({ error: code }, { status: 502 });
  }
}
