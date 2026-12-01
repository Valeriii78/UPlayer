import { createHash, createHmac, timingSafeEqual } from "crypto";

/**
 * Stateless admin auth for /admin and /api/admin/*: the password lives in the
 * ADMIN_PASSWORD env (Vercel dashboard / local .env), the session is an
 * HMAC-signed expiry token in an HttpOnly cookie — no DB, survives serverless.
 */

export const ADMIN_COOKIE = "upl_admin";
const TTL_MS = 12 * 3600 * 1000;
const MAX_ATTEMPTS = 10;
const ATTEMPT_WINDOW_MS = 10 * 60 * 1000;

function sessionKey(): Buffer {
  return createHash("sha256").update(`upl-admin|${process.env.ADMIN_PASSWORD ?? ""}`).digest();
}

export function adminConfigured(): boolean {
  return Boolean((process.env.ADMIN_PASSWORD ?? "").trim());
}

export function createSessionToken(): string {
  const exp = Date.now() + TTL_MS;
  const sig = createHmac("sha256", sessionKey()).update(String(exp)).digest("hex");
  return `${exp}.${sig}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const dot = token.indexOf(".");
  if (dot <= 0) return false;
  const exp = Number(token.slice(0, dot));
  const sig = token.slice(dot + 1);
  if (!Number.isFinite(exp) || exp < Date.now() || !/^[0-9a-f]{64}$/.test(sig)) return false;
  const want = createHmac("sha256", sessionKey()).update(String(exp)).digest("hex");
  try {
    return timingSafeEqual(Buffer.from(sig, "hex"), Buffer.from(want, "hex"));
  } catch {
    return false;
  }
}

/** Constant-time password comparison (padded to a fixed length). */
export function checkPassword(candidate: string): boolean {
  const real = process.env.ADMIN_PASSWORD ?? "";
  if (!real || typeof candidate !== "string") return false;
  const a = Buffer.from(real.padEnd(64, "\0").slice(0, 64));
  const b = Buffer.from(candidate.padEnd(64, "\0").slice(0, 64));
  return timingSafeEqual(a, b) && candidate.length === real.length;
}

/* brute-force limiter (per lambda instance — enough against casual guessing) */
const attempts = new Map<string, number[]>();

export function loginBlocked(ip: string): boolean {
  const now = Date.now();
  const list = (attempts.get(ip) ?? []).filter((t) => now - t < ATTEMPT_WINDOW_MS);
  return list.length >= MAX_ATTEMPTS;
}

export function rememberAttempt(ip: string): void {
  const now = Date.now();
  const list = (attempts.get(ip) ?? []).filter((t) => now - t < ATTEMPT_WINDOW_MS);
  list.push(now);
  attempts.set(ip, list);
}
