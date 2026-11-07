import { NextRequest, NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Ad endpoint, as in the original (/api/ads?slot=…&lang=…). Returns a
 * creative for the requested slot. Empty until a real ad source is
 * configured — the client hides the slot when nothing is returned.
 *
 * Wire-up later: point `creative` at your ad network / admin-controlled
 * JSON. NEXT_PUBLIC_ADS_ENABLED=1 turns the slots on in the UI.
 */

const SLOTS = new Set(["library", "player", "search", "home-feed", "home-bottom"]);

export async function GET(request: NextRequest) {
  const slot = request.nextUrl.searchParams.get("slot") ?? "";
  if (!SLOTS.has(slot)) {
    return NextResponse.json({ error: "unknown slot" }, { status: 400 });
  }

  // Placeholder: no live advertiser configured yet.
  return NextResponse.json(
    { slot, creative: null },
    { headers: { "Cache-Control": "no-store" } }
  );
}
