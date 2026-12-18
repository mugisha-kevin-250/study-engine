import { NextResponse } from "next/server";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { practicalGeminiModelName } from "@/lib/server/practical-gemini";
import { practicalDb, ObjectId } from "@/lib/server/practical-db";
import { requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function access(user: any, db: any, request: Request) {
  const email = String(user.email || "").toLowerCase();
  if (email === "mugishaaimekevin@gmail.com" || user.admin === true || (user.roles || []).includes("admin")) return { admin: true, teacher: null };
  const teacher = await db.collection("staff").findOne({ uid: user.uid, role: "teacher", status: "active" });
  if (!teacher) throw new Error("TEACHER_ACCESS_REQUIRED");
  return { admin: false, teacher };
}
async function studentClassNames(student: any): Promise<string[]> {
  const id = String(student.tradeId || "");
  try {
    const trade = await (await practicalDb()).collection("academic_trades").findOne({ id }, { projection: { name: 1 } });
    return [...new Set([id, String(trade?.name || "")].filter(Boolean))];
  } catch { return [id].filter(Boolean); }
}
function permitted(teacher: any, className: string, level: string) {
  return !teacher || (teacher.classes || []).includes(className) && (teacher.levels || []).includes(level);
}

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const db = await practicalDb();
    const student = await db.collection("users").findOne({ uid: user.uid, role: "student", status: "approved" });
    if (student) {
      const classNames = await studentClassNames(student);
      const items = await db.collection("teacher_questions").find({ status: "published", className: { $in: classNames }, level: String(student.level || "") }).sort({ publishedAt: -1 }).limit(100).toArray();
      return NextResponse.json({ questions: items.map(({ answerKey, ...item }: any) => ({ ...item, questions: (item.questions || []).map(({ answer, explanation, ...question }: any) => question) })) }, { headers: { "Cache-Control": "no-store" } });
    }
    const { admin, teacher } = await access(user, db, request);
    const filter = admin ? {} : { className: { $in: teacher.classes }, level: { $in: teacher.levels } };
    const questions = await db.collection("teacher_questions").find(filter).sort({ updatedAt: -1 }).limit(200).toArray();
    const questionIds = questions.map((item: any) => item._id);
    const submissions = questionIds.length ? await db.collection("teacher_question_submissions").find({ questionSetId: { $in: questionIds } }).sort({ submittedAt: -1 }).limit(500).toArray() : [];
    return NextResponse.json({ questions, submissions }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load questions";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_ACCESS_REQUIRED" ? 403 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const db = await practicalDb();
    const body = await request.json();
    const action = String(body.action || "");
    if (action === "student-submit") {
      const student = await db.collection("users").findOne({ uid: user.uid, role: "student", status: "approved" });
      if (!student) return NextResponse.json({ error: "APPROVED_STUDENT_REQUIRED" }, { status: 403 });
      const id = String(body.questionSetId || "");
      if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid question set." }, { status: 400 });
      const classNames = await studentClassNames(student);
      const set = await db.collection("teacher_questions").findOne({ _id: new ObjectId(id), status: "published", className: { $in: classNames }, level: String(student.level || "") });
      if (!set) return NextResponse.json({ error: "Published question set not found for your class." }, { status: 404 });
      const answers = body.answers && typeof body.answers === "object" ? body.answers : {};
      await db.collection("teacher_question_submissions").insertOne({ questionSetId: set._id, studentUid: user.uid, studentName: student.fullName || "", answers, submittedAt: new Date(), status: "submitted" });
      return NextResponse.json({ submitted: true });
    }
    const { admin, teacher } = await access(user, db, request);
    const className = String(body.className || "").trim();
    const level = String(body.level || "").trim();
    if (!className || !level || !permitted(teacher, className, level)) return NextResponse.json({ error: "This class or level is not assigned to your teacher account." }, { status: 403 });
    if (action === "chat") {
      const prompt = String(body.prompt || "").trim();
      if (!prompt || prompt.length > 4000) return NextResponse.json({ error: "Enter a message up to 4,000 characters." }, { status: 400 });
      if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "GEMINI_API_KEY is not configured." }, { status: 503 });
      const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({ model: practicalGeminiModelName(), generationConfig: { temperature: 0.45 } });
      const result = await model.generateContent("You are SkillTrack Rwanda's teaching assistant for Rwanda TVET educators. Help teachers and administrators plan lessons, explain concepts, create assessment ideas and improve question wording. Do not claim to publish anything. If asked to create a full question set, tell the teacher to use Generate Questions so the draft can be reviewed and published. Context: class " + className + ", " + level + ". Teacher message: " + prompt);
      return NextResponse.json({ reply: result.response.text() });
    }
    if (action === "chat") {
      const message = String(body.message || "").trim().slice(0, 8000);
      if (!message) return NextResponse.json({ error: "Enter a message for the AI assistant." }, { status: 400 });
      if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "GEMINI_API_KEY is not configured." }, { status: 503 });
      const history = Array.isArray(body.history) ? body.history.slice(-12).map((item: any) => ({
        role: item.role === "model" ? "model" : "user",
        parts: [{ text: String(item.text || "").slice(0, 4000) }]
      })) : [];
      const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({ model: practicalGeminiModelName(), systemInstruction: "You are SkillTrack Rwanda's teaching assistant for Rwanda TVET teachers and administrators. Help plan lessons, explain topics, create practical activities, design fair assessment questions and marking rubrics, and review question quality. Be accurate, age-appropriate, clear, and aligned to the stated class and level. When asked for exam questions, give a numbered set with answers and brief marking guidance, but remind the teacher to review it before publishing. Never claim you have published anything. Do not expose student personal data." });
      const result = await model.generateContent({ contents: [...history, { role: "user", parts: [{ text: "Class: " + className + "; level: " + level + ". Teacher/admin request: " + message }] }] });
      return NextResponse.json({ reply: result.response.text() });
    }
    if (action === "generate") {
      const topic = String(body.topic || "").trim();
      const count = Math.max(1, Math.min(20, Number(body.count) || 5));
      if (!topic) return NextResponse.json({ error: "Enter a topic for question generation." }, { status: 400 });
      if (!process.env.GEMINI_API_KEY) return NextResponse.json({ error: "GEMINI_API_KEY is not configured." }, { status: 503 });
      const model = new GoogleGenerativeAI(process.env.GEMINI_API_KEY).getGenerativeModel({ model: practicalGeminiModelName(), generationConfig: { responseMimeType: "application/json", temperature: 0.35 } });
      const result = await model.generateContent("Create " + count + " accurate Rwanda TVET learning questions for class " + (await db.collection("academic_trades").findOne({ id: className }, { projection: { name: 1 } }))?.name + ", " + level + ", topic: " + topic + ". Return JSON array only. Each object: {question:string,type:'short'|'multiple-choice',options:string[],answer:string,explanation:string,marks:number}. Include answers for teacher review. Do not invent syllabus facts.");
      const raw = result.response.text().replace(/^```json\s*/i, "").replace(/\s*```$/, "");
      const parsed = JSON.parse(raw);
      if (!Array.isArray(parsed) || !parsed.length) throw new Error("Gemini returned no usable questions.");
      const trade = await db.collection("academic_trades").findOne({ id: className }, { projection: { name: 1 } });
      const doc = { title: String(body.title || topic).slice(0, 180), topic: topic.slice(0, 180), className, classLabel: trade?.name || className, level, questions: parsed.slice(0, count), status: "draft", createdBy: user.uid, createdAt: new Date(), updatedAt: new Date() };
      const saved = await db.collection("teacher_questions").insertOne(doc);
      return NextResponse.json({ draft: { ...doc, _id: saved.insertedId } }, { status: 201 });
    }
    if (action === "publish") {
      const id = String(body.id || "");
      if (!ObjectId.isValid(id)) return NextResponse.json({ error: "Invalid question set." }, { status: 400 });
      const result = await db.collection("teacher_questions").updateOne({ _id: new ObjectId(id), ...(admin ? {} : { createdBy: user.uid }), className, level }, { $set: { status: "published", publishedAt: new Date(), publishedBy: user.uid, updatedAt: new Date() } });
      if (!result.matchedCount) return NextResponse.json({ error: "Question set not found or not assigned to you." }, { status: 404 });
      return NextResponse.json({ published: true });
    }
    if (action === "save-draft") {
      const id = String(body.id || "");
      const questions = Array.isArray(body.questions) ? body.questions.slice(0, 30) : [];
      if (!ObjectId.isValid(id) || !questions.length) return NextResponse.json({ error: "Valid draft and questions are required." }, { status: 400 });
      const result = await db.collection("teacher_questions").updateOne({ _id: new ObjectId(id), ...(admin ? {} : { createdBy: user.uid }), className, level, status: "draft" }, { $set: { questions, updatedAt: new Date() } });
      if (!result.matchedCount) return NextResponse.json({ error: "Draft not found or not editable." }, { status: 404 });
      return NextResponse.json({ saved: true });
    }
    return NextResponse.json({ error: "Unsupported question action." }, { status: 400 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Question assistant failed";
    const status = message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_ACCESS_REQUIRED" ? 403 : /Mongo|ECONN|timeout|topology/i.test(message) ? 503 : 400;
    console.error("[teacher-questions]", message);
    return NextResponse.json({ error: message }, { status });
  }
}
