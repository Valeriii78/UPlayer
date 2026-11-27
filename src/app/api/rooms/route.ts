import { NextRequest, NextResponse } from "next/server";
import { createRoom } from "@/lib/room-server";

export const dynamic = "force-dynamic";

/** POST /api/rooms {name, host, hostId} -> {snapshot} */
export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as { name?: string; host?: string; hostId?: string };
    const snapshot = await createRoom(
      (body.name ?? "").slice(0, 40),
      (body.host ?? "").slice(0, 40) || "Гость",
      (body.hostId ?? "").slice(0, 64)
    );
    return NextResponse.json({ snapshot });
  } catch {
    return NextResponse.json({ error: "Could not create room" }, { status: 500 });
  }
}
