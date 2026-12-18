import { NextResponse } from "next/server";
import { practicalGeminiModelName } from "@/lib/server/practical-gemini";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { practicalDb, recordingsBucket, ObjectId } from "@/lib/server/practical-db";
import { isTeacher, requirePracticalUser, canAccessTeacherAssignment } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 300;

export async function POST(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!isTeacher(user, request)) return NextResponse.json({ error: "TEACHER_REQUIRED" }, { status: 403 });
    const { taskId } = await request.json();
    if (!ObjectId.isValid(String(taskId || ""))) throw new Error("A valid practical examination is required.");
    const db = await practicalDb();
    const task = await db.collection("practical_tasks").findOne({ _id: new ObjectId(taskId) });
    if (!task?.teacherDemo?.fileId) throw new Error("Upload the teacher demonstration before requesting analysis.");\n    if (!canAccessTeacherAssignment(user, String(task.trade || ""), String(task.level || ""))) throw new Error("This practical assessment is outside your assigned classes or levels.");
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) throw new Error("GEMINI_API_KEY is not configured. The uploaded video remains safely stored in MongoDB.");
    const bucket = await recordingsBucket();
    const file = await bucket.find({ _id: task.teacherDemo.fileId }).next();
    if (!file) throw new Error("The saved teacher demonstration could not be found in MongoDB GridFS.");
    const stream = bucket.openDownloadStream(task.teacherDemo.fileId);
    const chunks: Buffer[] = [];
    for await (const chunk of stream) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
    const bytes = Buffer.concat(chunks);
    const mimeType = task.teacherDemo.contentType || "video/webm";
    const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({ model: practicalGeminiModelName(), generationConfig: { responseMimeType: "application/json", temperature: 0.1 } });
    const result = await model.generateContent([
      { text: `You are an expert Rwanda TVET practical-exam assessor. Analyse this teacher's demonstration recording as the official reference for the task below. Produce valid JSON only with: summary (string), checkpoints (array of objects with step, expectedAction, visibleEvidence, points, commonMistakes), deliverables (array of strings), markingNotes (array of strings), limitations (array of strings). Do not invent screen actions that are not visible. If parts are unclear, explicitly say so. Distribute the rubric points across checkpoints without exceeding the rubric total. This guide is a draft and requires teacher approval before it is used for marking.\\nTASK: ${task.title}\\nTRADE: ${task.trade}\\nLEVEL: ${task.level}\\nSOFTWARE: ${task.software}\\nINSTRUCTIONS: ${task.instructions}\\nRULES: ${JSON.stringify(task.rules || [])}\\nRUBRIC: ${JSON.stringify(task.rubric || [])}\\nREQUIRED DELIVERABLES: ${JSON.stringify(task.requiredDeliverables || [])}` },
      { inlineData: { mimeType, data: bytes.toString("base64") } },
    ]);
    const raw = result.response.text().replace(/^```json\s*/i, "").replace(/\s*```$/, "");
    let guide: unknown;
    try { guide = JSON.parse(raw); } catch { guide = { raw, needsTeacherReview: true }; }
    await db.collection("practical_tasks").updateOne({ _id: task._id }, {
      $set: { aiMarkingGuide: guide, aiMarkingGuideStatus: "awaiting-teacher-approval", updatedAt: new Date() },
    });
    return NextResponse.json({ analysed: true, guide, guideStatus: "awaiting-teacher-approval" });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gemini analysis failed";
    const databaseFailure = /Mongo|TLS|SSL|ECONN|ETIMEDOUT|server selection|topology|connection/i.test(message);
    const status = message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_REQUIRED" ? 403 : databaseFailure ? 503 : 400;
    console.error("[practical-teacher-analysis] failed", { message, status });
    return NextResponse.json({ error: message }, { status });
  }
}
