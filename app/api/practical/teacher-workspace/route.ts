import { NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { practicalDb, recordingsBucket, ObjectId } from "@/lib/server/practical-db";
import { isTeacher, requirePracticalUser } from "@/lib/server/practical-auth";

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
        model: process.env.GEMINI_MODEL || "gemini-2.5-flash",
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
    if (!task) throw new Error("Practical examination not found.");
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

    let guide: unknown = null;
    let guideStatus = "pending-ai-review";
    if (process.env.GEMINI_API_KEY) {
      try {
        const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY)
          .getGenerativeModel({ model: process.env.GEMINI_MODEL || "gemini-2.5-flash" });
        const result = await model.generateContent([
          { text: `You are an expert Rwanda TVET practical-exam assessor. Analyse this teacher's demonstration recording as the official reference for the task below. Produce valid JSON only with: summary (string), checkpoints (array of objects with step, expectedAction, visibleEvidence, points, commonMistakes), deliverables (array of strings), markingNotes (array of strings), limitations (array of strings). Do not invent screen actions that are not visible. If parts are unclear, explicitly say so. Distribute the rubric points across checkpoints without exceeding the rubric total. This guide is a draft and requires teacher approval before it is used for marking.\nTASK: ${task.title}\nTRADE: ${task.trade}\nLEVEL: ${task.level}\nSOFTWARE: ${task.software}\nINSTRUCTIONS: ${task.instructions}\nRULES: ${JSON.stringify(task.rules || [])}\nRUBRIC: ${JSON.stringify(task.rubric || [])}\nREQUIRED DELIVERABLES: ${JSON.stringify(task.requiredDeliverables || [])}` },
          { inlineData: { mimeType: file.type, data: bytes.toString("base64") } },
        ]);
        const raw = result.response.text().replace(/^```json\s*/i, "").replace(/\s*```$/, "");
        try { guide = JSON.parse(raw); } catch { guide = { raw, needsTeacherReview: true }; }
        guideStatus = "awaiting-teacher-approval";
      } catch (error) {
        guide = { error: error instanceof Error ? error.message : "Gemini could not analyse this video", needsTeacherReview: true };
        guideStatus = "uploaded-ai-analysis-failed";
      }
    } else {
      guide = { error: "GEMINI_API_KEY is not configured. The video is safely stored; add the key to enable AI guide generation.", needsTeacherReview: true };
    }
    await db.collection("practical_tasks").updateOne({ _id: task._id }, {
      $set: {
        teacherDemo: { fileId: upload.id, filename, size: file.size, contentType: file.type, uploadedAt: new Date(), uploadedBy: user.uid },
        aiMarkingGuide: guide,
        aiMarkingGuideStatus: guideStatus,
        updatedAt: new Date(),
      },
    });
    return NextResponse.json({ uploaded: true, guide, guideStatus, aiConfigured: Boolean(process.env.GEMINI_API_KEY) });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Demonstration upload failed";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_REQUIRED" ? 403 : 400;
    return NextResponse.json({ error: message }, { status });
  }
}
