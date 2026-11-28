import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";

export const dynamic = "force-dynamic";

/**
 * Card / fiat donations that settle in crypto via Cryptomus
 * (https://cryptomus.com — merchant account + KYC required).
 *
 * GET  -> {enabled} — whether the gateway credentials are configured;
 *         the /donate page shows the card block only when true.
 * POST {amountUsd} -> {url} — hosted payment page: the payer chooses card
 *         (Visa/MC via the Cryptomus on-ramp) or crypto; funds land in your
 *         Cryptomus wallet in crypto (withdrawable to USDT).
 *
 * Env: CRYPTOMUS_MERCHANT_ID (merchant UUID) + CRYPTOMUS_API_KEY (payments
 * API key). Sign = MD5(base64(body) + apiKey), per the Cryptomus merchant API.
 */

const MIN_USD = 2;
const MAX_USD = 1000;

function sign(body: string, apiKey: string): string {
  return createHash("md5").update(Buffer.from(body).toString("base64") + apiKey).digest("hex");
}

export async function GET() {
  const enabled = Boolean(
    process.env.CRYPTOMUS_MERCHANT_ID?.trim() && process.env.CRYPTOMUS_API_KEY?.trim()
  );
  return NextResponse.json({ enabled }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: NextRequest) {
  const merchant = process.env.CRYPTOMUS_MERCHANT_ID?.trim();
  const apiKey = process.env.CRYPTOMUS_API_KEY?.trim();
  if (!merchant || !apiKey) return NextResponse.json({ error: "unavailable" }, { status: 503 });

  const parsed = (await request.json().catch(() => ({}))) as { amountUsd?: number };
  const amount = Math.round(Number(parsed.amountUsd) * 100) / 100;
  if (!Number.isFinite(amount) || amount < MIN_USD || amount > MAX_USD) {
    return NextResponse.json({ error: "bad_amount" }, { status: 400 });
  }

  const body: Record<string, string> = {
    amount: amount.toFixed(2),
    currency: "USD",
    order_id: `donate:${Date.now()}`,
  };
  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  if (appUrl) {
    body.url_return = `${appUrl}/donate`;
    body.url_success = `${appUrl}/donate?paid=1`;
  }

  const payload = JSON.stringify(body);
  try {
    const res = await fetch("https://api.cryptomus.com/v1/payment", {
      method: "POST",
      headers: { merchant, sign: sign(payload, apiKey), "Content-Type": "application/json" },
      body: payload,
      cache: "no-store",
      signal: AbortSignal.timeout(8000),
    });
    const data = (await res.json()) as { state?: number; result?: { url?: string } };
    if (data.state !== 0 || !data.result?.url) {
      return NextResponse.json({ error: "unavailable" }, { status: 502 });
    }
    return NextResponse.json({ url: data.result.url }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }
}
