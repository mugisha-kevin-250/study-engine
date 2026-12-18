import { NextResponse } from "next/server";
import { Readable } from "node:stream";
import { practicalDb, recordingsBucket, ObjectId } from "@/lib/server/practical-db";
import { isTeacher, requirePracticalUser, canAccessTeacherAssignment } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!isTeacher(user, request)) return NextResponse.json({ error: "TEACHER_REQUIRED" }, { status: 403 });
    const taskId = new URL(request.url).searchParams.get("taskId") || "";
    if (!ObjectId.isValid(taskId)) return NextResponse.json({ error: "Invalid task" }, { status: 400 });
    const db = await practicalDb();
    const task = await db.collection("practical_tasks").findOne({ _id: new ObjectId(taskId) });
    if (!task?.teacherDemo?.fileId) return NextResponse.json({ error: "Teacher demonstration not found" }, { status: 404 });\n    if (!canAccessTeacherAssignment(user, String(task.trade || ""), String(task.level || ""))) return NextResponse.json({ error: "Teacher demonstration not found" }, { status: 404 });
    const bucket = await recordingsBucket();
    const fileId = task.teacherDemo.fileId;
    const file = await bucket.find({ _id: fileId }).next();
    if (!file) return NextResponse.json({ error: "Demonstration file not found" }, { status: 404 });
    const stream = bucket.openDownloadStream(fileId);
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      headers: {
        "Content-Type": task.teacherDemo.contentType || "video/webm",
        "Content-Length": String(file.length),
        "Cache-Control": "private, no-store",
        "Content-Disposition": 'inline; filename="teacher-demonstration"',
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to open demonstration";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}
