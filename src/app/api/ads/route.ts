import { NextRequest, NextResponse } from "next/server";
import { AdSlotName, creativeForSlot, normalizeLang } from "@/lib/ads-config";

export const dynamic = "force-dynamic";

/**
 * Ad endpoint, as in the original (/api/ads?slot=…&lang=…). Returns the
 * creative for the requested slot: a real ad when one is configured in
 * ads-config.ts, otherwise the project-support banner (links to /donate).
 * When nothing applies the creative is null and the client hides the slot.
 */

const SLOTS = new Set<AdSlotName>(["library", "player", "search", "home-feed", "home-bottom"]);

export async function GET(request: NextRequest) {
  const slot = (request.nextUrl.searchParams.get("slot") ?? "") as AdSlotName;
  if (!SLOTS.has(slot)) {
    return NextResponse.json({ error: "unknown slot" }, { status: 400 });
  }

  const lang = normalizeLang(request.nextUrl.searchParams.get("lang"));
  const creative = creativeForSlot(slot, lang);

  return NextResponse.json(
    { slot, creative },
    // short CDN cache — the creative rotates daily but should update within minutes
    { headers: { "Cache-Control": "public, max-age=60, s-maxage=600, stale-while-revalidate=3600" } }
  );
}
