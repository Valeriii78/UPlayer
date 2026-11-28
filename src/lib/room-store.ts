/**
 * Server-side KV shared by listen-together rooms and collaborative playlists.
 *
 * An in-memory Map works only on a single-instance server (self-hosted
 * standalone). Vercel functions are ephemeral — consecutive requests can land
 * on different instances, so shared state must live in an external store.
 * When Upstash Redis REST credentials are configured
 * (UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN; the free tier is enough)
 * state is persisted there with a per-key TTL; otherwise the in-memory Map is
 * used (dev / self-host).
 *
 * Consistency model: last-write-wins on the whole room blob. Each client
 * action rewrites the full snapshot and polling clients re-sync from it, so a
 * rare interleaved write costs at most one dropped queue add — acceptable for
 * a casual co-listening feature and requires no Lua/locks.
 */

interface MemEntry {
  value: string;
  expiresAt: number;
}

// survive dev-server module reloads
const globalMem = globalThis as unknown as { __uplayerKV?: Map<string, MemEntry> };
const mem: Map<string, MemEntry> = globalMem.__uplayerKV ?? new Map();
globalMem.__uplayerKV = mem;

const REST_URL = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
const REST_TOKEN = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

export const kvBackend: "redis" | "memory" = REST_URL && REST_TOKEN ? "redis" : "memory";

async function redisCommand(command: unknown[]): Promise<unknown> {
  const res = await fetch(REST_URL!, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${REST_TOKEN}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify(command),
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  if (!res.ok) throw new Error(`upstash REST ${res.status}`);
  const data = (await res.json()) as { result?: unknown; error?: string };
  if (data.error) throw new Error(`upstash: ${data.error}`);
  return data.result ?? null;
}

function memGet(key: string): string | null {
  const entry = mem.get(key);
  if (!entry) return null;
  if (entry.expiresAt <= Date.now()) {
    mem.delete(key);
    return null;
  }
  return entry.value;
}

export async function kvGet(key: string): Promise<string | null> {
  if (kvBackend === "redis") {
    const result = await redisCommand(["get", key]);
    return typeof result === "string" ? result : null;
  }
  return memGet(key);
}

export async function kvSet(key: string, value: string, ttlSeconds: number): Promise<void> {
  if (kvBackend === "redis") {
    await redisCommand(["set", key, value, "EX", ttlSeconds]);
    return;
  }
  mem.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
}

/** SET NX — true when the key was free and is now ours (unique room codes). */
export async function kvSetIfAbsent(key: string, value: string, ttlSeconds: number): Promise<boolean> {
  if (kvBackend === "redis") {
    const result = await redisCommand(["set", key, value, "EX", ttlSeconds, "NX"]);
    return result === "OK";
  }
  if (memGet(key) !== null) return false;
  mem.set(key, { value, expiresAt: Date.now() + ttlSeconds * 1000 });
  return true;
}

export async function kvDel(key: string): Promise<void> {
  if (kvBackend === "redis") {
    await redisCommand(["del", key]);
    return;
  }
  mem.delete(key);
}
