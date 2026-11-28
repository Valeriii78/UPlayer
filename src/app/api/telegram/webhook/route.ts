import { NextRequest, NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Telegram bot webhook — the bot answers /start with a BIG inline button that
 * opens the mini app (the small menu button bottom-left is easy to miss, and
 * a bare bot chat reacts to nothing).
 *
 * Vercel env vars:
 *   TELEGRAM_BOT_TOKEN      — from @BotFather
 *   TELEGRAM_WEBHOOK_SECRET — random string; Telegram echoes it in
 *                             X-Telegram-Bot-Api-Secret-Token on every update
 *   NEXT_PUBLIC_APP_URL     — https://<app-domain> (button target; falls back
 *                             to the request origin when unset)
 * One-time wiring (webhook + bottom-left menu button): scripts/tg-bot-setup.sh
 */

interface TgUpdate {
  message?: {
    chat?: { id?: number };
    text?: string;
  };
}

function appUrl(request: NextRequest): string {
  const env = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (env) return env.replace(/\/+$/, "");
  return request.nextUrl.origin;
}

async function reply(chatId: number, text: string, webAppUrl: string): Promise<void> {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  if (!token) return; // bot not wired yet — stay silent, never throw (Telegram would retry-loop)
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        chat_id: chatId,
        text,
        parse_mode: "HTML",
        disable_web_page_preview: true,
        reply_markup: {
          inline_keyboard: [
            [{ text: "🎧 Открыть UPlayer · Відкрити", web_app: { url: webAppUrl } }],
          ],
        },
      }),
      signal: AbortSignal.timeout(9000),
    });
  } catch {
    /* best-effort — Telegram retries on the next update if needed */
  }
}

export async function POST(request: NextRequest) {
  const secret = process.env.TELEGRAM_WEBHOOK_SECRET;
  if (secret && request.headers.get("X-Telegram-Bot-Api-Secret-Token") !== secret) {
    return NextResponse.json({ ok: true }, { status: 401 });
  }

  let update: TgUpdate;
  try {
    update = (await request.json()) as TgUpdate;
  } catch {
    return NextResponse.json({ ok: true });
  }

  const msg = update.message;
  const chatId = msg?.chat?.id;
  if (!chatId) return NextResponse.json({ ok: true });

  const text = (msg?.text ?? "").trim().toLowerCase();
  const url = appUrl(request);

  if (text.startsWith("/start")) {
    await reply(
      chatId,
      "<b>🎧 UPlayer — слушай безкоштовно</b>\n\n" +
        "Миллионы треков, радио и чарты — без подписки и оплаты.\n" +
        "Мільйони треків, радіо та чарти — без підписки й оплати.\n\n" +
        "Жми кнопку ниже, чтобы открыть плеер 👇\n" +
        "Или сохрани прямую ссылку — она открывает плеер сразу:\n" +
        "https://t.me/U_player_bot?startapp",
      url
    );
  } else if (text) {
    await reply(chatId, "Нажми кнопку, чтобы открыть плеер 👇", url);
  }

  return NextResponse.json({ ok: true });
}
