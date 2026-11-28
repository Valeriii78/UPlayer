import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * CryptAPI payment webhook. Donations are anonymous and fire-and-forget, so
 * there is no state to update — just acknowledge ("ok", per the CryptAPI docs)
 * and let the gateway forward the funds to DONATE_USDT_TRC20_ADDRESS.
 */
function ok() {
  return new NextResponse("ok", {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8" },
  });
}

export async function GET() {
  return ok();
}

export async function POST() {
  return ok();
}
