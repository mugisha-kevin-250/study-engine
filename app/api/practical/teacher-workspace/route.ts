import { NextResponse } from "next/server";
import { practicalGeminiModelName } from "@/lib/server/practical-gemini";
import { practicalDb, recordingsBucket, ObjectId } from "@/lib/server/practical-db";
import { isTeacher, requirePracticalUser, canAccessTeacherAssignment } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!isTeacher(user, request)) return NextResponse.json({ error: "TEACHER_REQUIRED" }, { status: 403 });
    let database = { configured: Boolean(process.env.MONGODB_URI), connected: false, databaseName: process.env.MONGODB_DATABASE || "study_engine", error: "" };
    try {
      const db = await practicalDb();
      await db.command({ ping: 1 });
      database.connected = true;
    } catch (dbError) {
      database.error = dbError instanceof Error ? dbError.message : "Unknown MongoDB connection error";
      console.error("[practical-workspace] MongoDB health check failed", database.error);
    }
    return NextResponse.json({
      gemini: {
        configured: Boolean(process.env.GEMINI_API_KEY),
        model: practicalGeminiModelName(),
        provider: "Google Gemini",
      },
      storage: { ...database, provider: "MongoDB Atlas + GridFS" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to read workspace status";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!isTeacher(user, request)) return NextResponse.json({ error: "TEACHER_REQUIRED" }, { status: 403 });
    const form = await request.formData();
    const taskId = String(form.get("taskId") || "");
    const file = form.get("file");
    if (!ObjectId.isValid(taskId)) throw new Error("A valid practical examination is required.");
    if (!(file instanceof File) || !file.size) throw new Error("Choose the teacher demonstration screen recording first.");
    if (file.size > 20 * 1024 * 1024) throw new Error("The demonstration video must be 20 MB or smaller for AI video analysis.");
    if (!file.type.startsWith("video/")) throw new Error("Upload a screen-recording video file.");
    const db = await practicalDb();
    const task = await db.collection("practical_tasks").findOne({ _id: new ObjectId(taskId) });
    if (!task) throw new Error("Practical examination not found.");\n    if (!canAccessTeacherAssignment(user, String(task.trade || ""), String(task.level || ""))) throw new Error("This practical assessment is outside your assigned classes or levels.");
    const bucket = await recordingsBucket();
    const filename = `teacher-demo-${taskId}-${Date.now()}.webm`;
    const bytes = Buffer.from(await file.arrayBuffer());
    const upload = bucket.openUploadStream(filename, {
      metadata: { taskId, uploadedBy: user.uid, kind: "teacher-demonstration", contentType: file.type },
    });
    await new Promise<void>((resolve, reject) => {
      upload.once("error", reject);
      upload.once("finish", resolve);
      upload.end(bytes);
    });

    await db.collection("practical_tasks").updateOne({ _id: task._id }, {
      $set: {
        teacherDemo: { fileId: upload.id, filename, size: file.size, contentType: file.type, uploadedAt: new Date(), uploadedBy: user.uid },
        aiMarkingGuide: null,
        aiMarkingGuideStatus: "pending-ai-review",
        updatedAt: new Date(),
      },
    });
    // Save the GridFS reference before any slow Gemini call so upload success
    // is independent of AI processing timeouts.
    return NextResponse.json({ uploaded: true, guideStatus: "pending-ai-review", aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Demonstration upload failed";
    const databaseFailure = /Mongo|TLS|SSL|ECONN|ETIMEDOUT|server selection|topology|connection/i.test(message);
    const status = message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_REQUIRED" ? 403 : databaseFailure ? 503 : 400;
    console.error("[practical-teacher-upload] failed", { message, status });
    return NextResponse.json({ error: databaseFailure ? "MongoDB/Atlas storage is unavailable. Check Render MONGODB_URI, database user credentials and Atlas Network Access. " + message : message }, { status });
  }
}
