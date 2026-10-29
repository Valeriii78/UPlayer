/**
 * Server-side Internet Archive audio helper (second legal source, no API key).
 * Search  : https://archive.org/advancedsearch.php  (Solr)
 * Metadata: https://archive.org/metadata/{identifier}
 * Streams : https://archive.org/download/{identifier}/{file}  (direct, hotlink-friendly)
 */

const SEARCH_URL = "https://archive.org/advancedsearch.php";
const METADATA_URL = "https://archive.org/metadata";

// Legal / free-music collections: netlabels + Live Music Archive + Music, Arts & Culture
const BASE_QUERY = "mediatype:(audio) AND format:(MP3) AND collection:(netlabels OR etree OR audio_music)";

const SEARCH_TTL = 5 * 60 * 1000;
const METADATA_TTL = 10 * 60 * 1000;
const CACHE_MAX = 600;

const searchCache = new Map<string, { value: ArchiveSearchResult; at: number }>();
const metadataCache = new Map<string, { value: ArchivePlayback | null; at: number }>();

function cacheGet<T>(map: Map<string, { value: T; at: number }>, key: string, ttl: number): T | undefined {
  const hit = map.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > ttl) {
    map.delete(key);
    return undefined;
  }
  return hit.value;
}

function cacheSet<T>(map: Map<string, { value: T; at: number }>, key: string, value: T): void {
  if (map.size >= CACHE_MAX) map.clear();
  map.set(key, { value, at: Date.now() });
}

// ---------------------------------------------------------------------------
// Search
// ---------------------------------------------------------------------------

export interface ArchiveSearchDoc {
  identifier: string;
  title: string;
  creators: string[];
  year: number | null;
  downloads: number;
}

export interface ArchiveSearchResult {
  total: number;
  docs: ArchiveSearchDoc[];
}

function sanitizeWords(q: string): string[] {
  return q
    .split(/\s+/)
    .map((w) => w.replace(/[^\p{L}\p{N}'’\-]/gu, ""))
    .filter((w) => w.length > 0)
    .slice(0, 6);
}

function buildQuery(userQuery: string, creator?: string): string {
  if (creator) {
    const safe = creator.replace(/["\\]/g, " ").trim();
    return `${BASE_QUERY} AND creator:("${safe}")`;
  }
  const words = sanitizeWords(userQuery);
  if (words.length === 0) return BASE_QUERY;
  const joined = words.join(" OR ");
  return `${BASE_QUERY} AND (title:(${joined}) OR creator:(${joined}))`;
}

export async function archiveSearch(
  opts: { q?: string; creator?: string; rows?: number; page?: number } = {}
): Promise<ArchiveSearchResult> {
  const rows = Math.min(Math.max(opts.rows ?? 30, 1), 60);
  const page = Math.max(opts.page ?? 1, 1);
  const key = JSON.stringify([opts.q ?? "", opts.creator ?? "", rows, page]);

  const cached = cacheGet(searchCache, key, SEARCH_TTL);
  if (cached) return cached;

  const params = new URLSearchParams();
  params.set("q", buildQuery(opts.q ?? "", opts.creator));
  for (const f of ["identifier", "title", "creator", "year", "downloads"]) {
    params.append("fl[]", f);
  }
  params.append("sort[]", "downloads desc");
  params.set("rows", String(rows));
  params.set("page", String(page));
  params.set("output", "json");

  const res = await fetch(`${SEARCH_URL}?${params.toString()}`, {
    signal: AbortSignal.timeout(9000),
    cache: "no-store",
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Archive search failed: ${res.status}`);

  const json = (await res.json()) as {
    response?: { numFound?: number; docs?: Array<Record<string, unknown>> };
  };
  const response = json.response ?? {};
  const docs: ArchiveSearchDoc[] = (response.docs ?? [])
    .map((d) => {
      const rawCreator = d.creator;
      const creators = Array.isArray(rawCreator)
        ? (rawCreator.filter((c) => typeof c === "string") as string[])
        : typeof rawCreator === "string"
          ? [rawCreator]
          : [];
      const year = typeof d.year === "number" ? d.year : null;
      return {
        identifier: typeof d.identifier === "string" ? d.identifier : "",
        title: typeof d.title === "string" && d.title.trim() ? d.title : "Без названия",
        creators,
        year,
        downloads: typeof d.downloads === "number" ? d.downloads : 0,
      };
    })
    .filter((d) => d.identifier.length > 0);

  const value: ArchiveSearchResult = { total: response.numFound ?? docs.length, docs };
  cacheSet(searchCache, key, value);
  return value;
}

// ---------------------------------------------------------------------------
// Playback resolution: pick the best MP3 inside an item
// ---------------------------------------------------------------------------

export interface ArchivePlayback {
  identifier: string;
  streamUrl: string;
  duration: number;
  title: string | null;
}

function parseLength(raw: unknown): number {
  if (typeof raw === "number" && Number.isFinite(raw)) return Math.round(raw);
  if (typeof raw !== "string") return 0;
  const trimmed = raw.trim();
  if (/^[\d.]+$/.test(trimmed)) return Math.round(parseFloat(trimmed));
  // h:mm:ss / m:ss
  const parts = trimmed.split(":").map((p) => parseFloat(p));
  if (parts.length >= 2 && parts.every((p) => Number.isFinite(p))) {
    return Math.round(parts.reduce((acc, p) => acc * 60 + p, 0));
  }
  return 0;
}

export async function archivePlayback(identifier: string): Promise<ArchivePlayback | null> {
  if (!/^[A-Za-z0-9._\-()]+$/.test(identifier)) return null;

  const cached = cacheGet(metadataCache, identifier, METADATA_TTL);
  if (cached !== undefined) return cached;

  try {
    const res = await fetch(`${METADATA_URL}/${encodeURIComponent(identifier)}`, {
      signal: AbortSignal.timeout(9000),
      cache: "no-store",
      headers: { Accept: "application/json" },
    });
    if (!res.ok) throw new Error(String(res.status));

    const json = (await res.json()) as {
      files?: Array<{ name?: string; format?: string; length?: unknown; title?: string }>;
      metadata?: { title?: string | string[] };
    };

    const files = json.files ?? [];
    const pick = (formats: string[]) =>
      files.filter((f) => formats.includes(f.format ?? "") && typeof f.name === "string");

    let chosen =
      pick(["VBR MP3"])[0] ?? pick(["MP3"])[0] ?? files.find((f) => (f.name ?? "").toLowerCase().endsWith(".mp3"));

    if (!chosen || !chosen.name) {
      cacheSet(metadataCache, identifier, null);
      return null;
    }

    // prefer the first file in natural track order among the chosen format
    const pool = pick([chosen.format ?? ""]) ;
    if (pool.length > 1 && pool[0]?.name) chosen = pool[0];

    const rawTitle = json.metadata?.title;
    const itemTitle = Array.isArray(rawTitle) ? rawTitle[0] : rawTitle;
    const fileTitle = chosen.title ?? null;
    const fileName = chosen.name ?? "";

    const value: ArchivePlayback = {
      identifier,
      streamUrl: `https://archive.org/download/${encodeURIComponent(identifier)}/${encodeURIComponent(fileName)}`,
      duration: parseLength(chosen.length),
      title: fileTitle || itemTitle || null,
    };
    cacheSet(metadataCache, identifier, value);
    return value;
  } catch {
    // do not cache failures — the next attempt may hit another IA node
    return null;
  }
}
