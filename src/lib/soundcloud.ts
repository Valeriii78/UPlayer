/**
 * Server-side SoundCloud helper (fifth source — full tracks).
 *
 * SoundCloud closed public API-key registration years ago, so this module
 * reproduces what the official web player does: it discovers a client id
 * from the public site bundle and signs every request with it.
 * The client id is cached for 12 hours and force-refreshed on 401s.
 *
 * Playback: tracks expose HLS transcodings (AAC 160k / MP3) that require the
 * per-track `track_authorization` token. /stream/{id} resolves the signed
 * m3u8 playlist and 302-redirects the client to it (the CDN sends CORS *,
 * so the browser plays it via hls.js / native Safari HLS).
 *
 * Env override: SOUNDCLOUD_CLIENT_ID (use your own key if you have one).
 */

const SITE_URL = "https://soundcloud.com/";
const API = "https://api-v2.soundcloud.com";

const ID_TTL = 12 * 60 * 60 * 1000;

let cachedId: string | null = null;
let idAt = 0;
let extracting: Promise<string | null> | null = null;

async function fetchText(url: string, timeoutMs = 9000): Promise<string> {
  const res = await fetch(url, {
    signal: AbortSignal.timeout(timeoutMs),
    cache: "no-store",
  });
  if (!res.ok) throw new Error(`status ${res.status}`);
  return res.text();
}

async function extractClientId(): Promise<string | null> {
  try {
    const html = await fetchText(SITE_URL);
    const assets = Array.from(
      new Set(html.match(/https:\/\/a-v2\.sndcdn\.com\/assets\/[^"']+\.js/g) ?? [])
    ).slice(0, 10);

    for (const asset of assets) {
      try {
        const js = await fetchText(asset);
        const m = js.match(/client_id\s*[:=]\s*"([a-zA-Z0-9]{24,40})"/);
        if (m) return m[1];
      } catch {
        // try the next bundle
      }
    }
  } catch {
    // site unreachable
  }
  return null;
}

/**
 * Current client id (env override wins). `force` re-extracts — used after 401.
 */
export async function soundcloudClientId(force = false): Promise<string | null> {
  const envId = (process.env.SOUNDCLOUD_CLIENT_ID ?? "").trim();
  if (envId) return envId;

  const now = Date.now();
  if (!force && cachedId && now - idAt < ID_TTL) return cachedId;
  if (extracting) return extracting;

  extracting = (async () => {
    const id = await extractClientId();
    if (id) {
      cachedId = id;
      idAt = Date.now();
    }
    return id;
  })().finally(() => {
    extracting = null;
  });

  return extracting;
}

export function soundcloudConfigured(): boolean {
  return Boolean((process.env.SOUNDCLOUD_CLIENT_ID ?? "").trim());
}

// ---------------------------------------------------------------------------
// Raw types (only the fields we consume)
// ---------------------------------------------------------------------------

export interface RawSCTranscoding {
  url?: string;
  format?: { protocol?: string; mime_type?: string };
}

export interface RawSCTrack {
  id?: number | string;
  title?: string;
  duration?: number; // ms
  policy?: string;
  genre?: string | null;
  artwork_url?: string | null;
  permalink_url?: string | null;
  playback_count?: number;
  likes_count?: number;
  created_at?: string | null;
  track_authorization?: string | null;
  user?: { id?: number | string; username?: string; avatar_url?: string | null };
  publisher_metadata?: { artist?: string | null };
  media?: { transcodings?: RawSCTranscoding[] };
}

export interface RawSCUser {
  id?: number | string;
  username?: string;
  avatar_url?: string | null;
  track_count?: number;
  followers_count?: number;
}

async function apiGet<T>(path: string, params: Record<string, string>, forceRefreshId = false): Promise<T> {
  const clientId = await soundcloudClientId(forceRefreshId);
  if (!clientId) throw new Error("SoundCloud client id unavailable");

  const url = new URL(path, API);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("client_id", clientId);

  const text = await fetchText(url.toString());
  return JSON.parse(text) as T;
}

/** GET that retries once with a freshly extracted client id on 401/403. */
async function apiGetAuth<T>(path: string, params: Record<string, string>): Promise<T> {
  try {
    return await apiGet<T>(path, params);
  } catch (e) {
    const msg = String(e);
    if (msg.includes("401") || msg.includes("403")) {
      return await apiGet<T>(path, params, true);
    }
    throw e;
  }
}

// ---------------------------------------------------------------------------
// Catalog calls
// ---------------------------------------------------------------------------

const ALLOWED_POLICY = new Set(["ALLOW", "MONETIZE", "NO_MONETIZE"]);

function playable(list: RawSCTrack[]): RawSCTrack[] {
  return list.filter((t) => {
    if (typeof t.id === "undefined" || !t.title) return false;
    if (t.policy && !ALLOWED_POLICY.has(t.policy)) return false;
    const protocols = (t.media?.transcodings ?? [])
      .map((tr) => tr.format?.protocol ?? "")
      .filter(Boolean);
    return protocols.includes("hls") || protocols.includes("progressive");
  });
}

export async function scSearchTracks(q: string, limit = 30): Promise<RawSCTrack[]> {
  const json = await apiGetAuth<{ collection?: RawSCTrack[] }>("/search/tracks", {
    q: q.slice(0, 100),
    limit: String(Math.min(Math.max(limit, 1), 50)),
  });
  return playable(json.collection ?? []);
}

export async function scSearchUsers(q: string, limit = 8): Promise<RawSCUser[]> {
  const json = await apiGetAuth<{ collection?: RawSCUser[] }>("/search/users", {
    q: q.slice(0, 100),
    limit: String(Math.min(Math.max(limit, 1), 20)),
  });
  return (json.collection ?? []).filter((u) => typeof u.id !== "undefined" && u.username);
}

export async function scUserTracks(userId: string, limit = 30): Promise<RawSCTrack[]> {
  if (!/^\d+$/.test(userId)) return [];
  const json = await apiGetAuth<{ collection?: RawSCTrack[] }>(`/users/${userId}/tracks`, {
    limit: String(Math.min(Math.max(limit, 1), 50)),
  });
  return playable(json.collection ?? []);
}

export async function scRelatedTracks(trackId: string, limit = 25): Promise<RawSCTrack[]> {
  if (!/^\d+$/.test(trackId)) return [];
  const json = await apiGetAuth<{ collection?: RawSCTrack[] }>(`/tracks/${trackId}/related`, {
    limit: String(Math.min(Math.max(limit, 1), 50)),
  });
  return playable(json.collection ?? []);
}

export async function scCharts(limit = 20): Promise<RawSCTrack[]> {
  const json = await apiGetAuth<{ collection?: Array<{ track?: RawSCTrack }> }>("/charts/top", {
    kind: "top",
    genre: "soundcloud:genres:all-music",
    limit: String(Math.min(Math.max(limit, 1), 50)),
  });
  return playable((json.collection ?? []).map((c) => c.track).filter((t): t is RawSCTrack => Boolean(t)));
}

/** Resolve a soundcloud.com URL (track or playlist) into raw objects. */
export async function scResolveUrl(url: string): Promise<RawSCTrack[]> {
  if (!/^https?:\/\/(www\.|m\.)?(soundcloud\.com|snd\.sc)\//i.test(url)) return [];
  const clientId = await soundcloudClientId();
  if (!clientId) throw new Error("SoundCloud client id unavailable");

  const data = await apiGet<RawSCTrack | { tracks?: RawSCTrack[] }>("/resolve", {
    url,
  });
  if (!data || typeof data !== "object") return [];
  if ("tracks" in data && Array.isArray(data.tracks)) {
    return playable(data.tracks ?? []);
  }
  if ("id" in data && "title" in data) return playable([data as RawSCTrack]);
  return [];
}

// ---------------------------------------------------------------------------
// Playback resolution
// ---------------------------------------------------------------------------

export interface SCStreamResolution {
  playlistUrl: string;
}

/** Best HLS transcoding: AAC in MP4 first, MP3 playlist as a fallback. */
function pickTranscoding(track: RawSCTrack): RawSCTranscoding | null {
  const list = (track.media?.transcodings ?? []).filter((tr) => tr.url && tr.format?.protocol);
  const progressive = list.find(
    (tr) => tr.format?.protocol === "progressive" && (tr.format?.mime_type ?? "").includes("mpeg")
  );
  const aacHls = list.find(
    (tr) => tr.format?.protocol === "hls" && (tr.format?.mime_type ?? "").includes("mp4")
  );
  const mp3Hls = list.find(
    (tr) => tr.format?.protocol === "hls" && (tr.format?.mime_type ?? "").includes("mpegurl")
  );
  return aacHls ?? mp3Hls ?? progressive ?? null;
}

/**
 * Resolve the signed HLS playlist URL for a track.
 * Uses the track_authorization token (required for most media since 2024).
 */
export async function scResolveStream(trackId: string): Promise<SCStreamResolution | null> {
  if (!/^\d+$/.test(trackId)) return null;

  const clientId = await soundcloudClientId();
  if (!clientId) return null;

  // fetch the track to obtain a fresh track_authorization token
  let track: RawSCTrack;
  try {
    track = await apiGet<RawSCTrack>(`/tracks/${trackId}`, {});
  } catch (e) {
    const msg = String(e);
    if (!msg.includes("401") && !msg.includes("403")) throw e;
    track = await apiGet<RawSCTrack>(`/tracks/${trackId}`, {}, true);
  }

  const tr = pickTranscoding(track);
  if (!tr?.url) return null;

  const url = new URL(tr.url);
  url.searchParams.set("client_id", clientId);
  url.searchParams.set("track_authorization", track.track_authorization ?? "");

  const text = await fetchText(url.toString());
  const resolved = JSON.parse(text) as { url?: string };
  if (!resolved.url) return null;

  return { playlistUrl: resolved.url };
}
