/**
 * Server-side Audius API helper.
 * Resolves discovery hosts with failover and injects app_name attribution.
 * Docs: https://docs.audius.org/api/
 */

export const AUDIUS_APP_NAME = "VolnaFreeMusic";

const FALLBACK_HOSTS = [
  "https://discoveryprovider.audius.co",
  "https://discoveryprovider2.audius.co",
  "https://discoveryprovider3.audius.co",
  "https://discoveryprovider4.audius.co",
  "https://api.audius.co",
];

let cachedHosts: string[] | null = null;
let cachedAt = 0;
const HOST_TTL = 10 * 60 * 1000;

async function resolveHosts(): Promise<string[]> {
  const now = Date.now();
  if (cachedHosts && now - cachedAt < HOST_TTL) return cachedHosts;

  try {
    const res = await fetch("https://api.audius.co", {
      signal: AbortSignal.timeout(4000),
      cache: "no-store",
    });
    if (res.ok) {
      const json = (await res.json()) as { data?: string[] };
      const hosts = (json.data ?? []).filter((h) => h.startsWith("http"));
      if (hosts.length > 0) {
        cachedHosts = hosts;
        cachedAt = now;
        return hosts;
      }
    }
  } catch {
    // fall through to fallback list
  }

  cachedHosts = FALLBACK_HOSTS;
  cachedAt = now;
  return cachedHosts;
}

export interface AudiusFetchResult {
  ok: boolean;
  status: number;
  json?: unknown;
  redirectLocation?: string;
  contentType?: string;
  body?: ReadableStream<Uint8Array>;
}

/**
 * Fetch JSON from Audius trying every known host until one succeeds.
 */
export async function audiusJson(
  apiPath: string,
  params: Record<string, string | undefined>,
  opts: { timeoutMs?: number } = {}
): Promise<AudiusFetchResult> {
  const hosts = await resolveHosts();
  const timeoutMs = opts.timeoutMs ?? 8000;

  for (const host of hosts) {
    try {
      const url = new URL(apiPath, host);
      url.searchParams.set("app_name", AUDIUS_APP_NAME);
      for (const [key, value] of Object.entries(params)) {
        if (value !== undefined && value !== "") url.searchParams.set(key, value);
      }

      const res = await fetch(url.toString(), {
        signal: AbortSignal.timeout(timeoutMs),
        cache: "no-store",
        headers: { Accept: "application/json" },
      });

      if (!res.ok) continue;

      const json = await res.json();
      return { ok: true, status: res.status, json, contentType: res.headers.get("contentType") ?? "application/json" };
    } catch {
      // try next host
    }
  }

  return { ok: false, status: 502 };
}

/**
 * Resolve the stream endpoint: Audius answers with a 302 pointing to a CDN node.
 * We return the redirect location so the browser can stream audio directly.
 */
export async function audiusStreamLocation(
  apiPath: string
): Promise<AudiusFetchResult> {
  const hosts = await resolveHosts();

  for (const host of hosts) {
    try {
      const url = new URL(apiPath, host);
      url.searchParams.set("app_name", AUDIUS_APP_NAME);

      const res = await fetch(url.toString(), {
        redirect: "manual",
        signal: AbortSignal.timeout(6000),
        cache: "no-store",
      });

      if (res.status >= 300 && res.status < 400) {
        const location = res.headers.get("location");
        if (location) {
          return { ok: true, status: res.status, redirectLocation: location };
        }
        continue;
      }

      if (res.ok && res.body) {
        return {
          ok: true,
          status: res.status,
          body: res.body,
          contentType: res.headers.get("content-type") ?? "audio/mpeg",
        };
      }
    } catch {
      // try next host
    }
  }

  return { ok: false, status: 502 };
}
