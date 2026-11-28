import { NextRequest, NextResponse } from "next/server";
import { createHash } from "crypto";

export const dynamic = "force-dynamic";

/**
 * Crypto donations, two providers behind one endpoint:
 *
 * 1. Cryptomus (hosted payment page, cards via on-ramp; needs KYC + API keys):
 *    POST -> { url } — redirect the payer to the hosted invoice.
 *    Env: CRYPTOMUS_MERCHANT_ID + CRYPTOMUS_API_KEY.
 *    Sign = MD5(base64(body) + apiKey), per the Cryptomus merchant API.
 *
 * 2. CryptAPI (https://cryptapi.io) — NO KYC, NO account, NO API key:
 *    payments are forwarded straight to DONATE_USDT_TRC20_ADDRESS (fee 1% → 0.25%).
 *    POST -> { kind: "address", addressIn, qr, paymentUri, minCoin } — the payer
 *    sends USDT (TRC-20) to the generated address; funds land in the wallet.
 *    Needs a one-time callback-domain verification (see ./verify) and
 *    NEXT_PUBLIC_APP_URL.
 *
 * GET -> { enabled, provider } — the /donate page shows the matching block.
 */

const MIN_USD = 2;
const MAX_USD = 1000;

const CRYPTAPI_CREATE = "https://api.cryptapi.io/trc20/usdt/create/";
const CRYPTAPI_QRCODE = "https://api.cryptapi.io/trc20/usdt/qrcode/";

// Per CryptAPI /info for trc20/usdt: minimum_transaction_coin = 10 USDT —
// forwarding rejects anything below it, so guard the donor before they pay.
const CRYPTAPI_MIN_USD = 10;

function sign(body: string, apiKey: string): string {
  return createHash("md5").update(Buffer.from(body).toString("base64") + apiKey).digest("hex");
}

function provider(): "cryptomus" | "cryptapi" | null {
  if (process.env.CRYPTOMUS_MERCHANT_ID?.trim() && process.env.CRYPTOMUS_API_KEY?.trim()) {
    return "cryptomus";
  }
  if (process.env.DONATE_USDT_TRC20_ADDRESS?.trim()) return "cryptapi";
  return null;
}

export async function GET() {
  return NextResponse.json(
    { enabled: provider() !== null, provider: provider() },
    { headers: { "Cache-Control": "no-store" } }
  );
}

async function cryptomusInvoice(amount: number, appUrl?: string) {
  const merchant = process.env.CRYPTOMUS_MERCHANT_ID!.trim();
  const apiKey = process.env.CRYPTOMUS_API_KEY!.trim();
  const body: Record<string, string> = {
    amount: amount.toFixed(2),
    currency: "USD",
    order_id: `donate:${Date.now()}`,
  };
  if (appUrl) {
    body.url_return = `${appUrl}/donate`;
    body.url_success = `${appUrl}/donate?paid=1`;
  }
  const payload = JSON.stringify(body);
  const res = await fetch("https://api.cryptomus.com/v1/payment", {
    method: "POST",
    headers: { merchant, sign: sign(payload, apiKey), "Content-Type": "application/json" },
    body: payload,
    cache: "no-store",
    signal: AbortSignal.timeout(8000),
  });
  const data = (await res.json()) as { state?: number; result?: { url?: string } };
  if (data.state !== 0 || !data.result?.url) return null;
  return { url: data.result.url };
}

async function cryptapiAddress(appUrl: string, amount: number | null) {
  const wallet = process.env.DONATE_USDT_TRC20_ADDRESS!.trim();
  const callback = `${appUrl}/api/donate/crypto/callback`;
  const createUrl =
    `${CRYPTAPI_CREATE}?address=${encodeURIComponent(wallet)}` +
    `&callback=${encodeURIComponent(callback)}`;
  const res = await fetch(createUrl, { cache: "no-store", signal: AbortSignal.timeout(10000) });
  const data = (await res.json()) as {
    status?: string;
    address_in?: string;
    minimum_transaction_coin?: number;
    error_message?: string;
    message?: string;
  };
  if (data.status !== "success" || !data.address_in) {
    const msg = (data.error_message || data.message || "").toLowerCase();
    console.error("[donate/crypto] cryptapi create failed:", data);
    return {
      error: msg.includes("verify") ? "domain_not_verified" : "gateway_error",
    } as const;
  }

  // QR is best-effort: the plain address stays visible if it fails.
  let qr: string | null = null;
  try {
    const qrUrl =
      `${CRYPTAPI_QRCODE}?address=${encodeURIComponent(data.address_in)}&size=256` +
      (amount ? `&value=${amount}` : "");
    const qrRes = await fetch(qrUrl, { cache: "no-store", signal: AbortSignal.timeout(8000) });
    const qrData = (await qrRes.json()) as { status?: string; qr_code?: string };
    if (qrData.status === "success" && qrData.qr_code) {
      qr = `data:image/png;base64,${qrData.qr_code}`;
    }
  } catch {
    // keep the text-only flow
  }

  return {
    kind: "address" as const,
    addressIn: data.address_in,
    minCoin: data.minimum_transaction_coin ?? null,
    qr,
    chain: "TRON (TRC-20)",
  };
}

export async function POST(request: NextRequest) {
  const parsed = (await request.json().catch(() => ({}))) as { amountUsd?: number };
  const amount = Math.round(Number(parsed.amountUsd) * 100) / 100;
  if (!Number.isFinite(amount) || amount < MIN_USD || amount > MAX_USD) {
    return NextResponse.json({ error: "bad_amount" }, { status: 400 });
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();
  const who = provider();
  if (who === "cryptomus") {
    try {
      const invoice = await cryptomusInvoice(amount, appUrl);
      if (invoice) {
        return NextResponse.json(invoice, { headers: { "Cache-Control": "no-store" } });
      }
    } catch {
      // fall through to the generic error
    }
    return NextResponse.json({ error: "unavailable" }, { status: 502 });
  }

  if (who === "cryptapi") {
    if (!appUrl) return NextResponse.json({ error: "no_app_url" }, { status: 503 });
    if (amount < CRYPTAPI_MIN_USD) {
      return NextResponse.json(
        { error: "min_amount", min: CRYPTAPI_MIN_USD },
        { status: 400 }
      );
    }
    try {
      const result = await cryptapiAddress(appUrl, amount);
      const failed = "error" in result && result.error;
      return NextResponse.json(result, {
        status: failed ? 502 : 200,
        headers: { "Cache-Control": "no-store" },
      });
    } catch {
      return NextResponse.json({ error: "gateway_error" }, { status: 502 });
    }
  }

  return NextResponse.json({ error: "unavailable" }, { status: 503 });
}
