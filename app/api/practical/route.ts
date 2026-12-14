import { NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { practicalDb, recordingsBucket, ObjectId } from "@/lib/server/practical-db";
import { isTeacher, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

function fail(error: unknown) {
  const message = error instanceof Error ? error.message : "Unexpected error";
  const status = message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_REQUIRED" ? 403 :
    message.includes("not configured") ? 503 : 400;
  return NextResponse.json({ error: message }, { status });
}
export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const db = await practicalDb();
    if (new URL(request.url).searchParams.get("view") === "sessions") {
      if (!isTeacher(user)) throw new Error("TEACHER_REQUIRED");
      const sessions = await db.collection("practical_sessions").find({})
        .sort({ startedAt: -1 }).limit(100).toArray();
      return NextResponse.json({ sessions });
    }
    const tasks = await db.collection("practical_tasks").find({ status: "published" })
      .sort({ createdAt: -1 }).limit(100).toArray();
    return NextResponse.json({ tasks });
  } catch (error) { return fail(error); }
}
export async function POST(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const db = await practicalDb();
    if ((request.headers.get("content-type") || "").includes("multipart/form-data")) {
      const form = await request.formData();
      const action = String(form.get("action") || "");
      const sessionId = String(form.get("sessionId") || "");
      if (!ObjectId.isValid(sessionId)) throw new Error("Invalid session");
      const session = await db.collection("practical_sessions").findOne({ _id: new ObjectId(sessionId) });
      if (!session || (session.studentUid !== user.uid && !isTeacher(user))) throw new Error("Session not found");
      const file = form.get("file");
      if (!(file instanceof File)) throw new Error("File is required");
      if (file.size > 8 * 1024 * 1024) throw new Error("Each upload must be 8 MB or smaller");
      const isRecording = action === "recording-chunk";
      if (!isRecording && action !== "evidence-file") throw new Error("Invalid upload action");
      const bucket = await recordingsBucket();
      const filename = isRecording ? `session-${sessionId}-${Date.now()}.webm` : file.name.slice(0, 180);
      const upload = bucket.openUploadStream(filename, { metadata: {
        sessionId, studentUid: user.uid, kind: isRecording ? "recording" : "evidence",
        contentType: file.type || (isRecording ? "video/webm" : "application/octet-stream")
      }});
      const bytes = Buffer.from(await file.arrayBuffer());
      await new Promise<void>((resolve, reject) => {
        upload.once("error", reject);
        upload.once("finish", resolve);
        upload.end(bytes);
      });
      const item = { fileId: upload.id, filename, size: file.size, contentType: file.type,
        kind: isRecording ? "recording" : "evidence", uploadedAt: new Date() };
      await db.collection("practical_sessions").updateOne({ _id: session._id },
        { $push: { uploads: item } as never, $set: { updatedAt: new Date() } });
      return NextResponse.json({ uploaded: true, fileId: String(upload.id) });
    }
    const body = await request.json();
    if (body.action === "create-task") {
      if (!isTeacher(user)) throw new Error("TEACHER_REQUIRED");
      const title = String(body.title || "").trim(), instructions = String(body.instructions || "").trim();
      const rubric = Array.isArray(body.rubric) ? body.rubric : [];
      if (!title || !instructions || !rubric.length) throw new Error("Title, instructions and at least one rubric criterion are required");
      const task = {
        title: title.slice(0, 180), trade: String(body.trade || "Software Development"),
        level: String(body.level || "Level 4"), software: String(body.software || "Any"),
        instructions: instructions.slice(0, 12000), dueAt: body.dueAt ? new Date(body.dueAt) : null,
        rubric: rubric.slice(0, 20).map((r: { criterion?: string; points?: number }) => ({
          criterion: String(r.criterion || "").slice(0, 300), points: Math.max(0, Math.min(100, Number(r.points) || 0))
        })).filter((r: {criterion:string;points:number}) => r.criterion && r.points > 0),
        status: body.publish === false ? "draft" : "published", createdBy: user.uid,
        createdAt: new Date(), updatedAt: new Date(),
        policy: "Teacher-defined AI rules apply; activity alerts are evidence for review, not automatic proof."
      };
      if (!task.rubric.length) throw new Error("Rubric needs at least one valid rubric criterion");
      const result = await db.collection("practical_tasks").insertOne(task);
      return NextResponse.json({ task: { ...task, _id: result.insertedId } }, { status: 201 });
    }
    if (body.action === "start-session") {
      const taskId = String(body.taskId || "");
      if (!ObjectId.isValid(taskId)) throw new Error("Invalid task");
      const task = await db.collection("practical_tasks").findOne({ _id: new ObjectId(taskId), status: "published" });
      if (!task) throw new Error("Task not available");
      const result = await db.collection("practical_sessions").insertOne({
        taskId: task._id, taskTitle: task.title, studentUid: user.uid, studentEmail: user.email || "",
        trade: task.trade, status: "recording", startedAt: new Date(), events: [], uploads: [], createdAt: new Date()
      });
      return NextResponse.json({ sessionId: String(result.insertedId), task });
    }
    if (body.action === "event") {
      if (!ObjectId.isValid(String(body.sessionId))) throw new Error("Invalid session");
      const session = await db.collection("practical_sessions").findOne({ _id: new ObjectId(body.sessionId) });
      if (!session || session.studentUid !== user.uid) throw new Error("Session not found");
      const event = { type: String(body.event?.type || "activity").slice(0, 60), at: new Date(),
        detail: String(body.event?.detail || "").slice(0, 240) };
      await db.collection("practical_sessions").updateOne({ _id: session._id },
        { $push: { events: { $each: [event], $slice: -1000 } } as never });
      return NextResponse.json({ saved: true });
    }
    if (body.action === "submit") {
      if (!ObjectId.isValid(String(body.sessionId))) throw new Error("Invalid session");
      const session = await db.collection("practical_sessions").findOne({ _id: new ObjectId(body.sessionId) });
      if (!session || session.studentUid !== user.uid) throw new Error("Session not found");
      await db.collection("practical_sessions").updateOne({ _id: session._id },
        { $set: { status: "submitted", submittedAt: new Date(), submissionNote: String(body.note || "").slice(0, 3000), updatedAt: new Date() } });
      return NextResponse.json({ submitted: true });
    }
    if (body.action === "grade") {
      if (!isTeacher(user)) throw new Error("TEACHER_REQUIRED");
      if (!ObjectId.isValid(String(body.sessionId))) throw new Error("Invalid session");
      const session = await db.collection("practical_sessions").findOne({ _id: new ObjectId(body.sessionId) });
      if (!session) throw new Error("Session not found");
      const task = await db.collection("practical_tasks").findOne({ _id: session.taskId });
      if (!task) throw new Error("Task not found");
      const apiKey = process.env.GEMINI_API_KEY;
      if (!apiKey) throw new Error("GEMINI_API_KEY is not configured");
      const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({ model: process.env.GEMINI_MODEL || "gemini-2.5-flash" });
      const prompt = `You are an assistant assessor for a Rwanda TVET practical examination. Evaluate only supplied evidence; do not invent actions or claim to have watched a video. Teacher must review and approve the provisional mark. Return strict JSON with totalScore, maxScore, criterionScores [{criterion,score,maxScore,feedback}], strengths, improvements, integrityFlags [{flag,severity,explanation}], confidence. Never infer cheating solely from focus loss or an application name.\nTASK: ${task.title}\nTRADE: ${task.trade}\nSOFTWARE: ${task.software}\nINSTRUCTIONS: ${task.instructions}\nRUBRIC: ${JSON.stringify(task.rubric)}\nSUBMISSION NOTE: ${session.submissionNote || ""}\nEVENT LOG: ${JSON.stringify(session.events || [])}\nUPLOADED FILE METADATA: ${JSON.stringify((session.uploads || []).map((f: {filename:string;kind:string;size:number}) => ({filename:f.filename,kind:f.kind,size:f.size})))}\nScore conservatively. File contents have not been parsed; explicitly require teacher inspection of uploaded files and screen recording before finalizing.`;
      const generated = await model.generateContent(prompt);
      const raw = generated.response.text().replace(/^```json\s*/i, "").replace(/\s*```$/, "");
      let assessment: unknown;
      try { assessment = JSON.parse(raw); } catch { assessment = { raw, needsTeacherReview: true }; }
      await db.collection("practical_sessions").updateOne({ _id: session._id },
        { $set: { aiAssessment: assessment, aiAssessedAt: new Date(), aiAssessedBy: user.uid, status: "awaiting-teacher-review" } });
      return NextResponse.json({ assessment });
    }
    if (body.action === "approve-mark") {
      if (!isTeacher(user)) throw new Error("TEACHER_REQUIRED");
      if (!ObjectId.isValid(String(body.sessionId))) throw new Error("Invalid session");
      const score = Number(body.score);
      if (!Number.isFinite(score) || score < 0 || score > 100) throw new Error("Score must be between 0 and 100");
      const result = await db.collection("practical_sessions").updateOne({ _id: new ObjectId(body.sessionId) },
        { $set: { finalScore: score, teacherFeedback: String(body.feedback || "").slice(0, 3000),
          markedBy: user.uid, markedAt: new Date(), status: "marked" } });
      if (!result.matchedCount) throw new Error("Session not found");
      return NextResponse.json({ marked: true });
    }
    throw new Error("Unknown action");
  } catch (error) { return fail(error); }
}
