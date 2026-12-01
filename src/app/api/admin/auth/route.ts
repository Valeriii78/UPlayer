import { NextRequest, NextResponse } from "next/server";
import {
  ADMIN_COOKIE,
  adminConfigured,
  checkPassword,
  createSessionToken,
  loginBlocked,
  rememberAttempt,
  verifySessionToken,
} from "@/lib/admin-auth";

export const dynamic = "force-dynamic";

function secureCookie(request: NextRequest): boolean {
  const proto = request.headers.get("x-forwarded-proto") ?? "";
  return request.nextUrl.protocol === "https:" || proto.split(",")[0].trim() === "https";
}

/** Admin session: GET status, POST login (password → HMAC cookie), DELETE logout. */
export async function GET(request: NextRequest) {
  const authed = verifySessionToken(request.cookies.get(ADMIN_COOKIE)?.value);
  return NextResponse.json({ configured: adminConfigured(), authed });
}

export async function POST(request: NextRequest) {
  if (!adminConfigured()) {
    return NextResponse.json(
      { error: "ADMIN_PASSWORD не задан. Добавь его в Settings → Environment Variables на Vercel (или в .env локально) и передеплой." },
      { status: 403 }
    );
  }
  const ip = request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || "local";
  if (loginBlocked(ip)) {
    return NextResponse.json({ error: "Слишком много попыток. Подожди 10 минут." }, { status: 429 });
  }
  let password = "";
  try {
    const body = (await request.json()) as { password?: string };
    password = String(body.password ?? "");
  } catch {
    return NextResponse.json({ error: "Некорректный запрос" }, { status: 400 });
  }
  if (!checkPassword(password)) {
    rememberAttempt(ip);
    return NextResponse.json({ error: "Неверный пароль" }, { status: 401 });
  }
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, createSessionToken(), {
    httpOnly: true,
    sameSite: "lax",
    secure: secureCookie(request),
    path: "/",
    maxAge: 12 * 3600,
  });
  return res;
}

export async function DELETE() {
  const res = NextResponse.json({ ok: true });
  res.cookies.set(ADMIN_COOKIE, "", { httpOnly: true, path: "/", maxAge: 0 });
  return res;
}
