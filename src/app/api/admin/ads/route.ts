import { NextRequest, NextResponse } from "next/server";
import { readFileSync } from "fs";
import path from "path";
import { verifySessionToken } from "@/lib/admin-auth";
import { ADMIN_COOKIE, adminConfigured } from "@/lib/admin-auth";
import { ADS_SLOTS, currentAdsConfig, type AdsConfig } from "@/lib/ads-config";

export const dynamic = "force-dynamic";

/**
 * Admin editing of the monetization inventory. The config lives in
 * /ads.config.json in the repo; PUT commits an updated file through the
 * GitHub Contents API, which triggers a Vercel rebuild — persistent edits
 * with full history, no database needed.
 *
 * Required env: ADMIN_PASSWORD (login), GITHUB_TOKEN (contents:write),
 * optional GITHUB_REPO (default Valeriii78/UPlayer), GITHUB_BRANCH (main).
 */

const FILE = "ads.config.json";
const MAX_PER_SLOT = 8;
const MAX_STR = 400;

function safeStr(v: unknown): string | undefined {
  if (typeof v !== "string") return undefined;
  const s = v.trim().slice(0, MAX_STR);
  return s.length > 0 ? s : undefined;
}

function safeLink(v: unknown): string | undefined {
  const s = safeStr(v);
  if (!s) return undefined;
  // absolute https links or app-relative paths only
  return /^https:\/\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]+$|^\/[A-Za-z0-9._~:/?#[\]@!$&'()*+,;=%-]*$/.test(s) ? s : undefined;
}

function validateConfig(raw: unknown): { ok: true; config: AdsConfig } | { ok: false; error: string } {
  if (!raw || typeof raw !== "object") return { ok: false, error: "Конфиг должен быть объектом" };
  const body = raw as AdsConfig;
  const slots: AdsConfig["slots"] = {};
  const incoming = (body.slots ?? {}) as Record<string, unknown>;
  for (const [slot, value] of Object.entries(incoming)) {
    if (!(ADS_SLOTS as readonly string[]).includes(slot)) {
      return { ok: false, error: `Неизвестный слот: ${slot}` };
    }
    if (!Array.isArray(value)) return { ok: false, error: `Слот ${slot}: должен быть массивом` };
    if (value.length > MAX_PER_SLOT) {
      return { ok: false, error: `Слот ${slot}: максимум ${MAX_PER_SLOT} баннеров` };
    }
    const list: NonNullable<AdsConfig["slots"][string]> = [];
    for (const item of value) {
      if (!item || typeof item !== "object") return { ok: false, error: `Слот ${slot}: кривой баннер` };
      const c = item as Record<string, unknown>;
      const kind = c.kind;
      if (kind !== "image" && kind !== "frame" && kind !== "donate") {
        return { ok: false, error: `Слот ${slot}: тип баннера должен быть image, frame или donate` };
      }
      if (kind === "frame" && !safeLink(c.frameUrl)) {
        return { ok: false, error: `Слот ${slot}: для frame нужен frameUrl (https или путь в приложении)` };
      }
      list.push({
        kind,
        title: safeStr(c.title),
        text: safeStr(c.text),
        cta: safeStr(c.cta),
        linkUrl: safeLink(c.linkUrl),
        imageUrl: safeLink(c.imageUrl),
        frameUrl: safeLink(c.frameUrl),
        enabled: c.enabled !== false,
      });
    }
    slots[slot as keyof AdsConfig["slots"]] = list;
  }
  const supportRaw = (body.support ?? {}) as Record<string, unknown>;
  const texts: AdsConfig["support"]["texts"] = {};
  const textsRaw = (supportRaw.texts ?? {}) as Record<string, Record<string, unknown>>;
  for (const lang of ["ru", "uk", "en"] as const) {
    const block = textsRaw[lang];
    if (!block || typeof block !== "object") continue;
    texts[lang] = {
      title: safeStr(block.title),
      text: safeStr(block.text),
      cta: safeStr(block.cta),
    };
  }
  const support = {
    enabled: supportRaw.enabled !== false,
    linkUrl: safeLink(supportRaw.linkUrl) ?? "/donate",
    texts,
  };
  return { ok: true, config: { slots, support } };
}

async function githubJson(url: string, method: string, body?: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const token = (process.env.GITHUB_TOKEN ?? "").trim();
  const repo = (process.env.GITHUB_REPO ?? "Valeriii78/UPlayer").trim();
  const branch = (process.env.GITHUB_BRANCH ?? "main").trim() || "main";
  const res = await fetch(url.replace("{repo}", repo).replace("{branch}", branch), {
    method,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: "application/vnd.github+json",
      "X-GitHub-Api-Version": "2022-11-28",
      "User-Agent": "uplayer-admin",
      "Content-Type": "application/json",
    },
    body: body ? JSON.stringify(body) : undefined,
    cache: "no-store",
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { status: res.status, data };
}

/** GET: current config; PUT: validated config → commit to the repo. */
export async function GET(request: NextRequest) {
  if (!adminConfigured() || !verifySessionToken(request.cookies.get(ADMIN_COOKIE)?.value)) {
    return NextResponse.json({ error: "Нет доступа" }, { status: 401 });
  }
  return NextResponse.json({ config: currentAdsConfig() });
}

export async function PUT(request: NextRequest) {
  if (!adminConfigured() || !verifySessionToken(request.cookies.get(ADMIN_COOKIE)?.value)) {
    return NextResponse.json({ error: "Нет доступа" }, { status: 401 });
  }
  if (!(process.env.GITHUB_TOKEN ?? "").trim()) {
    return NextResponse.json(
      { error: "GITHUB_TOKEN не задан: добавь его в Settings → Environment Variables на Vercel (нужны права на запись в репозиторий)." },
      { status: 503 }
    );
  }
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return NextResponse.json({ error: "Некорректный JSON" }, { status: 400 });
  }
  const check = validateConfig(raw);
  if (!check.ok) return NextResponse.json({ error: check.error }, { status: 400 });

  const branch = (process.env.GITHUB_BRANCH ?? "main").trim() || "main";
  const current = await githubJson(
    `https://api.github.com/repos/{repo}/contents/${FILE}?ref={branch}`,
    "GET"
  );
  if (current.status !== 200 && current.status !== 404) {
    return NextResponse.json({ error: `GitHub не ответил на чтение файла (HTTP ${current.status})` }, { status: 502 });
  }
  const sha = typeof current.data.sha === "string" ? current.data.sha : undefined;
  const content = Buffer.from(JSON.stringify(check.config, null, 2) + "\n", "utf8").toString("base64");
  const commit = await githubJson(`https://api.github.com/repos/{repo}/contents/${FILE}`, "PUT", {
    message: "ads: обновление монетизации через админ-панель",
    content,
    branch,
    sha,
  });
  if (commit.status < 200 || commit.status >= 300) {
    const msg = typeof (commit.data as { message?: string }).message === "string" ? (commit.data as { message?: string }).message : "";
    return NextResponse.json({ error: `GitHub не принял коммит: ${msg || `HTTP ${commit.status}`}` }, { status: 502 });
  }
  const commitSha = (commit.data.commit as { sha?: string } | undefined)?.sha;
  return NextResponse.json({
    ok: true,
    commit: commitSha ?? "",
    note: "Сохранено в репозитории. Vercel пересобирает сайт — изменения в приложении через ~2 минуты.",
  });
}

/** Local dev convenience the admin panel does not use: raw file contents. */
export async function HEAD() {
  try {
    const buf = readFileSync(path.join(process.cwd(), FILE));
    return new NextResponse(null, { status: 200, headers: { "Content-Length": String(buf.length) } });
  } catch {
    return new NextResponse(null, { status: 404 });
  }
}
