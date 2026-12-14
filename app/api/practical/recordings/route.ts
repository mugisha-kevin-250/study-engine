import { NextResponse } from "next/server";
import { Readable } from "node:stream";
import { practicalDb, recordingsBucket, ObjectId } from "@/lib/server/practical-db";
import { isTeacher, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const sessionId = new URL(request.url).searchParams.get("sessionId") || "";
    if (!ObjectId.isValid(sessionId)) return NextResponse.json({ error: "Invalid session" }, { status: 400 });
    const db = await practicalDb();
    const session = await db.collection("practical_sessions").findOne({ _id: new ObjectId(sessionId) });
    if (!session || (session.studentUid !== user.uid && !isTeacher(user))) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const bucket = await recordingsBucket();
    const cursor = bucket.find({ "metadata.sessionId": sessionId, "metadata.kind": "recording" }).sort({ uploadDate: 1 });
    async function* chunks() {
      for await (const file of cursor) for await (const chunk of bucket.openDownloadStream(file._id)) yield chunk as Buffer;
    }
    const stream = Readable.from(chunks());
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      headers: { "Content-Type": "video/webm", "Cache-Control": "private, no-store",
        "Content-Disposition": `inline; filename="practical-${sessionId}.webm"` }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Recording unavailable";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}
