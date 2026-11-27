import { NextRequest, NextResponse } from "next/server";
import { applyAction, getSnapshot } from "@/lib/room-server";
import { RoomAction } from "@/lib/room-protocol";

export const dynamic = "force-dynamic";

type Ctx = { params: Promise<{ code: string }> };

/** GET /api/rooms/{code}?u=userId&name=Name -> snapshot (+heartbeat, +lazy auto-advance) */
export async function GET(request: NextRequest, { params }: Ctx) {
  const { code } = await params;
  const sp = request.nextUrl.searchParams;
  const snapshot = await getSnapshot(code, sp.get("u") ?? undefined, sp.get("name") ?? undefined);
  if (!snapshot) return NextResponse.json({ error: "Room not found" }, { status: 404 });
  return NextResponse.json({ snapshot });
}

/** POST /api/rooms/{code} {userId, name, action} -> {snapshot} */
export async function POST(request: NextRequest, { params }: Ctx) {
  const { code } = await params;
  try {
    const body = (await request.json()) as {
      userId?: string;
      name?: string;
      action?: RoomAction;
    };
    if (!body.action) {
      return NextResponse.json({ error: "Missing action" }, { status: 400 });
    }
    const snapshot = await applyAction(
      code,
      body.action,
      (body.userId ?? "").slice(0, 64),
      (body.name ?? "").slice(0, 40)
    );
    if (!snapshot) return NextResponse.json({ error: "Room not found" }, { status: 404 });
    return NextResponse.json({ snapshot });
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
}
