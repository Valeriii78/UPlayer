import { NextRequest, NextResponse } from "next/server";
import { verifySessionToken, ADMIN_COOKIE, adminConfigured } from "@/lib/admin-auth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Admin image upload for banner creatives. The file is committed to
 * /public/ads/ through the GitHub Contents API (same pipeline as the ads
 * config PUT), Vercel rebuilds, and the panel gets back the /ads/… URL —
 * the advertiser's banner lives in the repository with full history.
 *
 * Required env: ADMIN_PASSWORD, GITHUB_TOKEN (contents:write),
 * optional GITHUB_REPO (default Valeriii78/UPlayer), GITHUB_BRANCH (main).
 */

const MAX_BYTES = 2 * 1024 * 1024; // 2 MB is plenty for a banner
const EXT_BY_MIME: Record<string, string> = {
  "image/png": "png",
  "image/jpeg": "jpg",
  "image/webp": "webp",
  "image/gif": "gif",
};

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

/** POST multipart/form-data {file} → commit → { ok, url } */
export async function POST(request: NextRequest) {
  if (!adminConfigured() || !verifySessionToken(request.cookies.get(ADMIN_COOKIE)?.value)) {
    return NextResponse.json({ error: "Нет доступа" }, { status: 401 });
  }
  if (!(process.env.GITHUB_TOKEN ?? "").trim()) {
    return NextResponse.json(
      { error: "GITHUB_TOKEN не задан: добавь его в Settings → Environment Variables на Vercel." },
      { status: 503 }
    );
  }
  let file: File;
  try {
    const form = await request.formData();
    const f = form.get("file");
    if (!(f instanceof File)) return NextResponse.json({ error: "Файл не передан" }, { status: 400 });
    file = f;
  } catch {
    return NextResponse.json({ error: "Некорректная форма" }, { status: 400 });
  }
  const ext = EXT_BY_MIME[file.type] ?? "";
  if (!ext) {
    return NextResponse.json({ error: "Нужна картинка: PNG, JPEG, WebP или GIF" }, { status: 400 });
  }
  if (file.size > MAX_BYTES) {
    return NextResponse.json({ error: `Слишком большая картинка — до ${Math.floor(MAX_BYTES / 1024 / 1024)} МБ` }, { status: 400 });
  }
  if (file.size <= 0) {
    return NextResponse.json({ error: "Файл пустой" }, { status: 400 });
  }
  const buf = Buffer.from(await file.arrayBuffer());
  const stamp = new Date().toISOString().replace(/[-:TZ.]/g, "").slice(0, 14);
  const name = `ads-${stamp}.${ext}`;
  const pathName = `public/ads/${name}`;
  const branch = (process.env.GITHUB_BRANCH ?? "main").trim() || "main";

  // 404 is the normal "new file" answer here
  const current = await githubJson(`https://api.github.com/repos/{repo}/contents/${pathName}?ref={branch}`, "GET");
  if (current.status !== 200 && current.status !== 404) {
    return NextResponse.json({ error: `GitHub не ответил (HTTP ${current.status})` }, { status: 502 });
  }
  const commit = await githubJson(`https://api.github.com/repos/{repo}/contents/${pathName}`, "PUT", {
    message: `ads: баннер ${name} через админ-панель`,
    content: buf.toString("base64"),
    branch,
  });
  if (commit.status < 200 || commit.status >= 300) {
    const msg = typeof (commit.data as { message?: string }).message === "string" ? (commit.data as { message?: string }).message : "";
    return NextResponse.json({ error: `GitHub не принял файл: ${msg || `HTTP ${commit.status}`}` }, { status: 502 });
  }
  return NextResponse.json({ ok: true, url: `/ads/${name}` });
}
