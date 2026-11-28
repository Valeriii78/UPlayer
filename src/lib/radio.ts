/**
 * Server-side Radio Browser helper (third legal source, no API key).
 * Directory of tens of thousands of live radio streams.
 *   Search : /json/stations/search?name=... | tag=...
 *   Docs   : https://www.radio-browser.info/
 *
 * We only keep streams a plain HTMLAudioElement can play:
 *  - https (the page itself is https — http would be blocked as mixed content)
 *  - non-HLS codecs: MP3 / AAC / AAC+ / OGG / FLAC
 */

const MIRRORS = [
  "https://de1.api.radio-browser.info",
  "https://nl1.api.radio-browser.info",
  "https://at1.api.radio-browser.info",
  "https://fi1.api.radio-browser.info",
];

const PLAYABLE_CODECS = new Set(["MP3", "AAC", "AAC+", "OGG", "FLAC", "AAX"]);

const TTL = 10 * 60 * 1000;
const CACHE_MAX = 400;
const cache = new Map<string, { value: RadioStation[]; at: number }>();

function cacheGet(key: string): RadioStation[] | undefined {
  const hit = cache.get(key);
  if (!hit) return undefined;
  if (Date.now() - hit.at > TTL) {
    cache.delete(key);
    return undefined;
  }
  return hit.value;
}

function cacheSet(key: string, value: RadioStation[]): void {
  if (cache.size >= CACHE_MAX) cache.clear();
  cache.set(key, { value, at: Date.now() });
}

export interface RadioStation {
  stationuuid: string;
  name: string;
  url_resolved: string;
  favicon: string | null;
  tag: string | null;
  country: string;
  codec: string;
  bitrate: number;
  votes: number;
  clickcount: number;
}

interface RawStation {
  stationuuid?: string;
  name?: string;
  url_resolved?: string;
  url?: string;
  favicon?: string;
  tags?: string;
  country?: string;
  countrycode?: string;
  codec?: string;
  bitrate?: number | string;
  votes?: number;
  clickcount?: number;
  lastcheckok?: number;
  hls?: number | boolean;
}

function normalize(raw: RawStation): RadioStation | null {
  const uuid = raw.stationuuid;
  const name = (raw.name ?? "").trim();
  const stream = (raw.url_resolved ?? raw.url ?? "").trim();
  const codec = (raw.codec ?? "").toUpperCase();

  if (!uuid || !name || !stream.startsWith("https://")) return null;
  if (raw.hls === 1 || raw.hls === true) return null;
  if (raw.lastcheckok === 0) return null;
  if (!PLAYABLE_CODECS.has(codec)) return null;

  const firstTag = (raw.tags ?? "").split(",").map((t) => t.trim()).filter(Boolean)[0] ?? null;

  return {
    stationuuid: uuid,
    name,
    url_resolved: stream,
    favicon: raw.favicon && raw.favicon.startsWith("https://") ? raw.favicon : null,
    tag: firstTag,
    country: COUNTRY_RU[(raw.countrycode ?? "").toUpperCase()] ?? ((raw.country ?? "").trim() || "Радиостанция"),
    codec,
    bitrate: typeof raw.bitrate === "number" ? raw.bitrate : 0,
    votes: typeof raw.votes === "number" ? raw.votes : 0,
    clickcount: typeof raw.clickcount === "number" ? raw.clickcount : 0,
  };
}

/**
 * Fetch JSON from Radio Browser, aggressively rotating every mirror (plus the
 * official round-robin host) in two passes until one answers. The sandbox
 * network resets many connections, but failures happen fast (~300ms), so
 * brute force beats picking one "healthy" mirror.
 */
async function rbGetJson<T>(path: string, params: Record<string, string> = {}): Promise<T> {
  const attempts = [...MIRRORS, "https://all.api.radio-browser.info", ...MIRRORS];

  let lastError: unknown = null;
  for (const mirror of attempts) {
    try {
      const url = new URL(path, mirror);
      for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);

      const res = await fetch(url.toString(), {
        signal: AbortSignal.timeout(5000),
        cache: "no-store",
        headers: {
          Accept: "application/json",
          "User-Agent": "UPlayer/1.0 (music mini app proxy)",
        },
      });
      if (!res.ok) {
        lastError = new Error(`status ${res.status}`);
        continue;
      }
      return (await res.json()) as T;
    } catch (e) {
      lastError = e;
    }
  }
  throw lastError ?? new Error("Radio Browser unavailable");
}

async function rbGet(path: string, params: Record<string, string>): Promise<RawStation[]> {
  return rbGetJson<RawStation[]>(path, params);
}

const BASE_PARAMS: Record<string, string> = {
  hidebroken: "true",
  lastcheckok: "1",
};

export async function radioSearch(opts: { q?: string; tag?: string; limit?: number }): Promise<RadioStation[]> {
  const limit = Math.min(Math.max(opts.limit ?? 30, 1), 60);
  const q = (opts.q ?? "").trim();
  const tag = (opts.tag ?? "").trim().toLowerCase();
  const key = JSON.stringify(["search", q, tag, limit]);

  const cached = cacheGet(key);
  if (cached) return cached;

  // Many stations only serve http streams which are unusable on an https page
  // (mixed content), so we over-fetch ~4x and keep the https ones.
  const params: Record<string, string> = {
    ...BASE_PARAMS,
    limit: String(Math.min(limit * 4, 200)),
    order: "votes",
    reverse: "true",
  };
  if (q) params.name = q;
  if (tag) params.tag = tag;
  if (!q && !tag) params.order = "clickcount";

  const raw = await rbGet("/json/stations/search", params);
  const value = raw
    .map(normalize)
    .filter((s): s is RadioStation => s !== null)
    .slice(0, limit);

  cacheSet(key, value);
  return value;
}

export async function radioTop(limit = 12): Promise<RadioStation[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 60);
  const key = JSON.stringify(["top", safeLimit]);

  const cached = cacheGet(key);
  if (cached) return cached;

  const raw = await rbGet("/json/stations/search", {
    ...BASE_PARAMS,
    limit: String(Math.min(safeLimit * 4, 200)),
    order: "clickcount",
    reverse: "true",
  });
  const value = raw
    .map(normalize)
    .filter((s): s is RadioStation => s !== null)
    .slice(0, safeLimit);

  cacheSet(key, value);
  return value;
}

// --- Countries -----------------------------------------------------------------

interface RawCountry {
  name?: string;
  iso_3166_1?: string;
  stationcount?: number;
}

export interface RadioCountry {
  code: string;
  name: string;
  stationcount: number;
}

/**
 * Localized labels for the countries our listeners actually pick — the API only
 * ships English names ("The Russian Federation"), which looks alien in a RU/UK UI.
 * Unknown codes fall back to the English name.
 */
const COUNTRY_RU: Record<string, string> = {
  RU: "Россия", UA: "Украина", BY: "Беларусь", KZ: "Казахстан", UZ: "Узбекистан",
  AZ: "Азербайджан", AM: "Армения", GE: "Грузия", MD: "Молдова", KG: "Кыргызстан",
  TJ: "Таджикистан", TM: "Туркменистан", US: "США", GB: "Великобритания", DE: "Германия",
  FR: "Франция", IT: "Италия", ES: "Испания", PL: "Польша", TR: "Турция",
  BR: "Бразилия", MX: "Мексика", CA: "Канада", AU: "Австралия", NL: "Нидерланды",
  BE: "Бельгия", AT: "Австрия", CH: "Швейцария", SE: "Швеция", NO: "Норвегия",
  DK: "Дания", FI: "Финляндия", GR: "Греция", PT: "Португалия", CZ: "Чехия",
  SK: "Словакия", HU: "Венгрия", RO: "Румыния", BG: "Болгария", RS: "Сербия",
  HR: "Хорватия", IL: "Израиль", AE: "ОАЭ", SA: "Саудовская Аравия", EG: "Египет",
  IN: "Индия", CN: "Китай", JP: "Япония", KR: "Южная Корея", TH: "Таиланд",
  ID: "Индонезия", VN: "Вьетнам", AR: "Аргентина", CL: "Чили", CO: "Колумбия",
  IE: "Ирландия", LV: "Латвия", LT: "Литва", EE: "Эстония", CY: "Кипр",
};

/** Ukrainian labels — the UI language is selectable and a Ukrainian interface
 *  must not show Russian country names. */
const COUNTRY_UK: Record<string, string> = {
  RU: "Росія", UA: "Україна", BY: "Білорусь", KZ: "Казахстан", UZ: "Узбекистан",
  AZ: "Азербайджан", AM: "Вірменія", GE: "Грузія", MD: "Молдова", KG: "Киргизстан",
  TJ: "Таджикистан", TM: "Туркменістан", US: "США", GB: "Велика Британія", DE: "Німеччина",
  FR: "Франція", IT: "Італія", ES: "Іспанія", PL: "Польща", TR: "Туреччина",
  BR: "Бразилія", MX: "Мексика", CA: "Канада", AU: "Австралія", NL: "Нідерланди",
  BE: "Бельгія", AT: "Австрія", CH: "Швейцарія", SE: "Швеція", NO: "Норвегія",
  DK: "Данія", FI: "Фінляндія", GR: "Греція", PT: "Португалія", CZ: "Чехія",
  SK: "Словаччина", HU: "Угорщина", RO: "Румунія", BG: "Болгарія", RS: "Сербія",
  HR: "Хорватія", IL: "Ізраїль", AE: "ОАЕ", SA: "Саудівська Аравія", EG: "Єгипет",
  IN: "Індія", CN: "Китай", JP: "Японія", KR: "Південна Корея", TH: "Таїланд",
  ID: "Індонезія", VN: "В'єтнам", AR: "Аргентина", CL: "Чилі", CO: "Колумбія",
  IE: "Ірландія", LV: "Латвія", LT: "Литва", EE: "Естонія", CY: "Кіпр",
};

/** Label map for the UI language; null → keep the API's English names. */
function countryLabelMap(lang?: string | null): Record<string, string> | null {
  if (lang === "uk") return COUNTRY_UK;
  if (lang === "ru") return COUNTRY_RU;
  return null;
}

const countryStore = globalThis as unknown as { __uplayerCountries?: { at: number; value: RadioCountry[] } | null };

/** Countries with the most playable stations, for the radio country filter.
 *  `lang` localizes the names ("uk" → українські, "ru" → русские, else English). */
export async function radioCountries(lang?: string | null): Promise<RadioCountry[]> {
  const hit = countryStore.__uplayerCountries;
  if (hit && Date.now() - hit.at < TTL) {
    return relabelCountries(hit.value, lang);
  }

  // same aggressive mirror rotation as the station endpoints — one dead
  // mirror must not blank out the whole country filter
  let raw: RawCountry[] = [];
  try {
    raw = await rbGetJson<RawCountry[]>("/json/countries");
  } catch {
    raw = [];
  }

  const value = raw
    .filter((c) => c.iso_3166_1 && c.name && (c.stationcount ?? 0) > 0)
    .sort((a, b) => (b.stationcount ?? 0) - (a.stationcount ?? 0))
    .slice(0, 60)
    .map((c) => ({
      code: c.iso_3166_1!,
      name: c.name!,
      stationcount: c.stationcount ?? 0,
    }));

  // an empty answer is a temporary upstream failure, not a fact about the
  // world — never pin it in the cache, retry on the next request instead
  if (value.length > 0) {
    countryStore.__uplayerCountries = { at: Date.now(), value };
  } else {
    countryStore.__uplayerCountries = null;
  }
  return relabelCountries(value, lang);
}

/** Apply the per-language label map to a country list (cache stays neutral). */
function relabelCountries(list: RadioCountry[], lang?: string | null): RadioCountry[] {
  const labels = countryLabelMap(lang);
  if (!labels) return list;
  return list.map((c) => ({ ...c, name: labels[c.code] ?? c.name }));
}

/** Stations of one country, most popular first. */
export async function radioByCountry(code: string, limit = 60): Promise<RadioStation[]> {
  const safeLimit = Math.min(Math.max(limit, 1), 60);
  const upper = code.toUpperCase().slice(0, 2);
  const key = JSON.stringify(["country", upper, safeLimit]);

  const cached = cacheGet(key);
  if (cached) return cached;

  const raw = await rbGet(`/json/stations/bycountrycodeexact/${upper}`, {
    ...BASE_PARAMS,
    limit: String(Math.min(safeLimit * 4, 200)),
    order: "clickcount",
    reverse: "true",
  });
  const value = raw
    .map(normalize)
    .filter((s): s is RadioStation => s !== null)
    .slice(0, safeLimit);

  cacheSet(key, value);
  return value;
}
