import { NextResponse } from "next/server";
import { practicalDb, recordingsBucket, ObjectId } from "@/lib/server/practical-db";
import { isTeacher, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const url = new URL(request.url);
    const sessionId = url.searchParams.get("sessionId") || "";
    const fileId = url.searchParams.get("fileId") || "";
    if (!ObjectId.isValid(sessionId) || !ObjectId.isValid(fileId)) return NextResponse.json({ error: "Invalid evidence reference" }, { status: 400 });
    const db = await practicalDb();
    const session = await db.collection("practical_sessions").findOne({ _id: new ObjectId(sessionId) });
    if (!session || (session.studentUid !== user.uid && !isTeacher(user))) return NextResponse.json({ error: "Not found" }, { status: 404 });
    const bucket = await recordingsBucket();
    const files = await bucket.find({ _id: new ObjectId(fileId), "metadata.sessionId": sessionId, "metadata.kind": "evidence" }).toArray();
    if (!files.length) return NextResponse.json({ error: "Evidence not found" }, { status: 404 });
    const file = files[0];
    const stream = bucket.openDownloadStream(file._id);
    return new Response(Readable.toWeb(stream) as ReadableStream, {
      headers: { "Content-Type": String(file.metadata?.contentType || "application/octet-stream"),
        "Content-Disposition": `attachment; filename="${String(file.filename).replace(/["\\r\\n]/g, "_")}"`,
        "Cache-Control": "private, no-store" }
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Evidence unavailable";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}
