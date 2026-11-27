import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * GET /api/donate/stars?amount=50 -> {link}
 *
 * Telegram Stars invoice created by the bot (currency XTR — no payment
 * provider needed, works out of the box for any bot). Requires
 * TELEGRAM_BOT_TOKEN in the environment; the link opens the native
 * Telegram payment sheet on any device.
 */
export async function GET(request: NextRequest) {
  const amount = Math.round(Number(request.nextUrl.searchParams.get("amount") ?? 0));
  if (!Number.isFinite(amount) || amount < 10 || amount > 10000) {
    return NextResponse.json({ error: "bad_amount" }, { status: 400 });
  }

  const token = process.env.TELEGRAM_BOT_TOKEN?.trim();
  if (!token) return NextResponse.json({ error: "unavailable" }, { status: 503 });

  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/createInvoiceLink`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
      body: JSON.stringify({
        title: "Підтримка UPlayer",
        description: "Слушатели держат проект: серверы, источники музыки, разработка. / Слухачі тримають проєкт: сервери, джерела музики, розробка.",
        payload: `donate:${amount}:${Date.now()}`,
        currency: "XTR",
        prices: [{ label: "Поддержка · Підтримка", amount }],
      }),
    });
    const data = (await res.json()) as { ok?: boolean; result?: string };
    if (!data.ok || !data.result) {
      return NextResponse.json({ error: "unavailable" }, { status: 503 });
    }
    return NextResponse.json({ link: data.result }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 503 });
  }
}
