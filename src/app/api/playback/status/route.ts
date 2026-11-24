import { NextRequest, NextResponse } from "next/server";
import { getJob } from "@/lib/yt-jobs";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
// Vercel Hobby caps a lambda at 60 s — give yt-dlp the whole budget
export const maxDuration = 60;

/** GET /api/playback/status?key=… — poll a full-track job. */
export async function GET(request: NextRequest) {
  const key = request.nextUrl.searchParams.get("key") ?? "";
  const job = getJob(key);
  if (!job) {
    // unknown key — either never prepared or the process restarted;
    // the client treats this as "prepare again"
    return NextResponse.json({ status: "unknown" }, { headers: { "Cache-Control": "no-store" } });
  }
  return NextResponse.json(
    { status: job.status, error: job.error ?? null, duration: job.duration ?? null },
    { headers: { "Cache-Control": "no-store" } }
  );
}
