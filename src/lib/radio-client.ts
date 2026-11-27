import { Track } from "@/lib/types";
import type { RadioCountry, RadioStation } from "@/lib/radio";

/** Client-side access to the Radio Browser source via our /api/radio proxy. */

async function getJson<T>(path: string, params?: Record<string, string | number | undefined>): Promise<T> {
  const url = new URL(path, window.location.origin);
  for (const [k, v] of Object.entries(params ?? {})) {
    if (v !== undefined && v !== "") url.searchParams.set(k, String(v));
  }
  const res = await fetch(url.toString().replace(window.location.origin, ""), {
    headers: { Accept: "application/json" },
  });
  if (!res.ok) throw new Error(`Radio request failed: ${res.status}`);
  return res.json() as Promise<T>;
}

function titleCase(word: string): string {
  return word.charAt(0).toUpperCase() + word.slice(1);
}

function toStationTrack(station: RadioStation): Track {
  return {
    id: `radio:${station.stationuuid}`,
    source: "radio",
    live: true,
    title: station.name,
    artist: station.country,
    artistId: "",
    artworkSmall: station.favicon,
    artworkLarge: station.favicon,
    duration: 0,
    genre: station.tag ? titleCase(station.tag) : null,
    mood: null,
    playCount: station.clickcount,
    favoriteCount: station.votes,
    releaseDate: null,
    createdAt: null,
    streamUrl: station.url_resolved,
    permalink: null,
  };
}

function normalizeStations(stations: RadioStation[]): Track[] {
  const seen = new Set<string>();
  const out: Track[] = [];
  for (const station of stations) {
    if (!station?.stationuuid || seen.has(station.stationuuid)) continue;
    seen.add(station.stationuuid);
    out.push(toStationTrack(station));
  }
  return out;
}

export async function searchStations(query: string, limit = 30): Promise<Track[]> {
  const data = await getJson<{ stations: RadioStation[] }>("/api/radio/search", { q: query, limit });
  return normalizeStations(data.stations ?? []);
}

/** Most-clicked stations for the home screen and the empty-search suggestion. */
export async function topStations(limit = 12): Promise<Track[]> {
  const data = await getJson<{ stations: RadioStation[] }>("/api/radio/top", { limit });
  return normalizeStations(data.stations ?? []);
}

/** Stations that share a tag — powers "похожий микс" for radio. */
export async function stationsByTag(tag: string, limit = 25): Promise<Track[]> {
  const data = await getJson<{ stations: RadioStation[] }>("/api/radio/search", { tag, limit });
  return normalizeStations(data.stations ?? []);
}

/** Countries with the most stations, for the country filter.
 *  `lang` localizes country names server-side (uk/ru, else English). */
export async function radioCountries(lang?: string): Promise<RadioCountry[]> {
  const data = await getJson<{ countries: RadioCountry[] }>(
    "/api/radio/countries",
    lang ? { lang } : undefined
  );
  return data.countries ?? [];
}

/** Stations of one country, most popular first. */
export async function stationsByCountry(code: string, limit = 60): Promise<Track[]> {
  const data = await getJson<{ stations: RadioStation[] }>("/api/radio/country", { code, limit });
  return normalizeStations(data.stations ?? []);
}
