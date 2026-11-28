import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * CryptAPI callback-domain verification (https://cryptapi.io/verify_domain).
 * One-time setup: paste the value from the portal (cryptapi-verification=…)
 * into CRYPTAPI_VERIFICATION_TOKEN (Vercel env), redeploy, then verify with
 * the «HTTPS file» tab — CryptAPI reads /.well-known/cryptapi-verification.txt,
 * which is rewritten to this route in next.config.ts.
 */
export async function GET() {
  const token = process.env.CRYPTAPI_VERIFICATION_TOKEN?.trim();
  if (!token) return new NextResponse("not configured", { status: 404 });
  return new NextResponse(token, {
    status: 200,
    headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" },
  });
}
