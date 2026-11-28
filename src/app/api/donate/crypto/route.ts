import { NextRequest, NextResponse } from "next/server";
import { createHash, createHmac } from "crypto";

export const dynamic = "force-dynamic";

/**
 * Crypto donations, several providers behind one endpoint. The /donate page
 * renders one card per enabled provider.
 *
 * 1. Cryptomus (hosted payment page, cards via on-ramp; needs merchant KYC):
 *    POST -> { url } — redirect the payer to the hosted invoice.
 *    Env: CRYPTOMUS_MERCHANT_ID + CRYPTOMUS_API_KEY.
 *    Sign = MD5(base64(body) + apiKey), per the Cryptomus merchant API.
 *
 * 2. MoonPay on-ramp (donor pays with a card, donor-side KYC happens inside
 *    MoonPay; merchant only needs free API keys):
 *    POST -> { url } — signed widget URL that credits USDT (TRON) straight to
 *    DONATE_USDT_TRC20_ADDRESS. Env: MOONPAY_API_KEY + MOONPAY_SECRET_KEY
 *    (+ MOONPAY_CURRENCY_CODE, default usdt_tron) and DONATE_USDT_TRC20_ADDRESS.
 *    Widget URLs carrying a walletAddress MUST be signed server-side:
 *    HMAC-SHA256(secret, "?" + query string), base64, appended as
 *    &signature=<urlencoded> (https://dev.moonpay.com — URL signing).
 *
 * 3. CryptAPI (https://cryptapi.io) — NO KYC, NO account, NO API key:
 *    crypto-to-crypto forwarding straight to DONATE_USDT_TRC20_ADDRESS
 *    (fee 1% → 0.25%). POST -> { kind: "address", addressIn, qr, minCoin }.
 *    Needs a one-time callback-domain verification (see ./verify) and
 *    NEXT_PUBLIC_APP_URL.
 *
 * GET  -> { enabled, provider, providers } — provider = highest priority
 *          enabled one; providers = all enabled, in priority order.
 * POST { amountUsd, provider? } -> provider-specific payload.
 */

const MIN_USD = 2;
const MAX_USD = 1000;

const CRYPTAPI_CREATE = "https://api.cryptapi.io/trc20/usdt/create/";
const CRYPTAPI_QRCODE = "https://api.cryptapi.io/trc20/usdt/qrcode/";

// Per CryptAPI /info for trc20/usdt: minimum_transaction_coin = 10 USDT —
// forwarding rejects anything below it, so guard the donor before they pay.
const CRYPTAPI_MIN_USD = 10;

// MoonPay minimum purchase is commonly 20 USD depending on region —
// start presets there so the widget does not bounce small amounts.
const MOONPAY_MIN_USD = 20;

function sign(body: string, apiKey: string): string {
  return createHash("md5").update(Buffer.from(body).toString("base64") + apiKey).digest("hex");
}

function providers(): Array<"cryptomus" | "moonpay" | "cryptapi"> {
  const list: Array<"cryptomus" | "moonpay" | "cryptapi"> = [];
  if (process.env.CRYPTOMUS_MERCHANT_ID?.trim() && process.env.CRYPTOMUS_API_KEY?.trim()) {
    list.push("cryptomus");
  }
  const wallet = process.env.DONATE_USDT_TRC20_ADDRESS?.trim();
  if (wallet) {
    if (process.env.MOONPAY_API_KEY?.trim() && process.env.MOONPAY_SECRET_KEY?.trim()) {
      list.push("moonpay");
    }
    list.push("cryptapi");
  }
  return list;
}

export async function GET() {
  const list = providers();
  return NextResponse.json(
    { enabled: list.length > 0, provider: list[0] ?? null, providers: list },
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

function moonpayUrl(amount: number): string {
  const apiKey = process.env.MOONPAY_API_KEY!.trim();
  const secret = process.env.MOONPAY_SECRET_KEY!.trim();
  const wallet = process.env.DONATE_USDT_TRC20_ADDRESS!.trim();
  const currency = process.env.MOONPAY_CURRENCY_CODE?.trim() || "usdt_tron";
  // URLSearchParams URL-encodes every value, then we sign "?" + query string.
  const qs = new URLSearchParams({
    apiKey,
    currencyCode: currency,
    walletAddress: wallet,
    baseCurrencyCode: "usd",
    baseCurrencyAmount: amount.toFixed(2),
    lockAmount: "true",
  }).toString();
  const signature = createHmac("sha256", secret).update(`?${qs}`).digest("base64");
  return `https://buy.moonpay.com?${qs}&signature=${encodeURIComponent(signature)}`;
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
  const parsed = (await request.json().catch(() => ({}))) as {
    amountUsd?: number;
    provider?: string;
  };
  const amount = Math.round(Number(parsed.amountUsd) * 100) / 100;
  if (!Number.isFinite(amount) || amount < MIN_USD || amount > MAX_USD) {
    return NextResponse.json({ error: "bad_amount" }, { status: 400 });
  }

  const available = providers();
  const who = available.includes(parsed.provider as never)
    ? (parsed.provider as "cryptomus" | "moonpay" | "cryptapi")
    : available[0];
  if (!who) return NextResponse.json({ error: "unavailable" }, { status: 503 });

  const appUrl = process.env.NEXT_PUBLIC_APP_URL?.trim();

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

  if (who === "moonpay") {
    if (amount < MOONPAY_MIN_USD) {
      return NextResponse.json(
        { error: "min_amount", min: MOONPAY_MIN_USD },
        { status: 400 }
      );
    }
    return NextResponse.json(
      { url: moonpayUrl(amount) },
      { headers: { "Cache-Control": "no-store" } }
    );
  }

  // cryptapi
  if (!appUrl) return NextResponse.json({ error: "no_app_url" }, { status: 503 });
  if (amount < CRYPTAPI_MIN_USD) {
    return NextResponse.json({ error: "min_amount", min: CRYPTAPI_MIN_USD }, { status: 400 });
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
