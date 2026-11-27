import { NextRequest, NextResponse } from "next/server";
import { Track } from "@/lib/types";
import { CollabAction, applyCollab, createCollab, getCollab } from "@/lib/collab-server";

export const dynamic = "force-dynamic";

/**
 * Collaborative playlists API:
 *   POST {action:"create", name, tracks, userId, userName} -> {snapshot}
 *   GET  ?code=&u=&name=                                   -> {snapshot}
 *   POST {action:"push"|"leave"|"kick"|"close"|"rename", code, userId, userName, tracks?, target?}
 */
export async function GET(request: NextRequest) {
  const sp = request.nextUrl.searchParams;
  const code = sp.get("code") ?? "";
  if (!code) return NextResponse.json({ error: "Missing code" }, { status: 400 });
  const snapshot = await getCollab(code, sp.get("u") ?? undefined, sp.get("name") ?? undefined);
  if (!snapshot) return NextResponse.json({ error: "not_found" }, { status: 404 });
  return NextResponse.json({ snapshot });
}

export async function POST(request: NextRequest) {
  try {
    const body = (await request.json()) as {
      action?: "create" | CollabAction;
      code?: string;
      name?: string;
      tracks?: Track[];
      userId?: string;
      userName?: string;
      target?: string;
    };
    const userId = (body.userId ?? "").slice(0, 64);
    const userName = (body.userName ?? "").slice(0, 40);

    if (body.action === "create") {
      if (!userId) return NextResponse.json({ error: "Missing userId" }, { status: 400 });
      const snapshot = await createCollab(body.name ?? "", Array.isArray(body.tracks) ? body.tracks : [], userId, userName);
      return NextResponse.json({ snapshot });
    }

    if (!body.code || !body.action) {
      return NextResponse.json({ error: "Missing code/action" }, { status: 400 });
    }
    const snapshot = await applyCollab(body.code, body.action, userId, userName, {
      tracks: body.tracks,
      name: body.name,
      target: body.target,
    });
    if (!snapshot) return NextResponse.json({ error: "not_found" }, { status: 404 });
    return NextResponse.json({ snapshot });
  } catch {
    return NextResponse.json({ error: "Bad request" }, { status: 400 });
  }
}
