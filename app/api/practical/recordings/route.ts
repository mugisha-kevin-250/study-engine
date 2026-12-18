import { NextResponse } from "next/server";
import { Readable } from "node:stream";
import { practicalDb, recordingsBucket, ObjectId } from "@/lib/server/practical-db";
import { isTeacher, requirePracticalUser, canAccessTeacherAssignment } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId") || "";
    if (!ObjectId.isValid(sessionId)) return NextResponse.json({ error: "Invalid practical session" }, { status: 400 });

    const db = await practicalDb();
    const session = await db.collection("practical_sessions").findOne({ _id: new ObjectId(sessionId) });
    if (!session) return NextResponse.json({ error: "Recording not found" }, { status: 404 });

    if (session.studentUid !== user.uid) {
      if (!isTeacher(user, request)) return NextResponse.json({ error: "Recording not found" }, { status: 404 });
      const task = await db.collection("practical_tasks").findOne({ _id: session.taskId });
      if (!task || !canAccessTeacherAssignment(user, String(task.trade || ""), String(task.level || ""))) {
        return NextResponse.json({ error: "Recording not found" }, { status: 404 });
      }
    }

    const recordingParts = (session.uploads || [])
      .filter((item: any) => item.kind === "recording" && item.fileId)
      .sort((a: any, b: any) => new Date(a.uploadedAt || 0).getTime() - new Date(b.uploadedAt || 0).getTime());

    if (!recordingParts.length) return NextResponse.json({ error: "No screen recording segments were saved for this session." }, { status: 404 });

    const bucket = await recordingsBucket();
    const stream = Readable.from((async function* () {
      for (const part of recordingParts) {
        const fileId = part.fileId instanceof ObjectId ? part.fileId : new ObjectId(String(part.fileId));
        const fileStream = bucket.openDownloadStream(fileId);
        for await (const chunk of fileStream) yield Buffer.from(chunk);
      }
    })());

    return new Response(Readable.toWeb(stream) as ReadableStream, {
      headers: {
        "Content-Type": "video/webm",
        "Content-Disposition": `inline; filename="practical-session-${sessionId}.webm"`,
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff"
      }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Recording unavailable";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}
