import { NextResponse } from "next/server";
import { generateCollaborativePracticalAI } from "@/lib/server/practical-gemini";
import { practicalDb, ObjectId } from "@/lib/server/practical-db";
import { findActiveTeacherRecord, findTeacherForRequest, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

async function access(user: any, db: any, request: Request) {
  const email = String(user.email || "").toLowerCase();
  if (email === "mugishaaimekevin@gmail.com" || user.admin === true || (user.roles || []).includes("admin")) return { admin: true, teacher: null };
  const teacher = await findTeacherForRequest(db, user, request);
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
async function readTeacherAttachment(file: any): Promise<string> {
  const name = String(file.name || "attachment").slice(0, 180);
  const ext = name.toLowerCase().split(".").pop() || "";
  const text = String(file.text || "");
  if (text) return "\n\n--- FILE: " + name + " ---\n" + text.slice(0, 50000);
  const base64 = String(file.base64 || "");
  if (!base64 || base64.length > 8_000_000) throw new Error("Attachment " + name + " is empty or larger than 6 MB.");
  const buffer = Buffer.from(base64, "base64");
  if (ext === "pdf") {
    const pdfjs = await import("pdfjs-dist/legacy/build/pdf.mjs");
    const pdf = await pdfjs.getDocument({ data: new Uint8Array(buffer) }).promise;
    const pages: string[] = [];
    for (let pageNo = 1; pageNo <= Math.min(pdf.numPages, 40); pageNo++) {
      const page = await pdf.getPage(pageNo);
      const content = await page.getTextContent();
      pages.push(content.items.map((item: any) => item.str || "").join(" "));
    }
    return "\n\n--- PDF FILE: " + name + " ---\n" + pages.join("\n").slice(0, 50000);
  }
  if (ext === "xlsx" || ext === "xlsm") {
    const ExcelJS = (await import("exceljs")).default;
    const workbook = new ExcelJS.Workbook();
    await workbook.xlsx.load(buffer as any);
    const sheets = workbook.worksheets.map(sheet => {
      const rows: string[] = [];
      sheet.eachRow((row, rowNumber) => rows.push("Row " + rowNumber + ": " + (row.values as any[]).slice(1).map(value => String(value ?? "")).join(" | ")));
      return "Sheet: " + sheet.name + "\n" + rows.join("\n");
    });
    return "\n\n--- SPREADSHEET FILE: " + name + " ---\n" + sheets.join("\n\n").slice(0, 50000);
  }
  throw new Error("Unsupported file type: " + name + ". Supported: PDF, XLSX, TXT, CSV, MD, JSON and common code/text files.");
}
function permitted(teacher: any, className: string, level: string) {
  return !teacher || (teacher.classes || []).includes(className) && (teacher.levels || []).includes(level);
}

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const db = await practicalDb();
    const assignedTeacher = await findTeacherForRequest(db, user, request);
    const student = assignedTeacher ? null : await db.collection("users").findOne({ uid: user.uid, role: "student", status: "approved" });
    if (student) {
      const classNames = await studentClassNames(student);
      const items = await db.collection("teacher_questions").find({ status: "published", className: { $in: classNames }, level: String(student.level || "") }).sort({ publishedAt: -1 }).limit(100).toArray();
      return NextResponse.json({ questions: items.map(({ answerKey, practicalTaskIds, practicalTasks, ...item }: any) => ({ ...item, questions: (item.questions || []).map(({ answer, explanation, ...question }: any) => question) })) }, { headers: { "Cache-Control": "no-store" } });
    }
    const { admin, teacher } = await access(user, db, request);
    if (new URL(request.url).searchParams.get("view") === "chats") {
      const chats = await db.collection("teacher_ai_chats").find(admin ? { userUid: user.uid } : { userUid: user.uid }).sort({ updatedAt: -1 }).limit(40).toArray();
      return NextResponse.json({ chats }, { headers: { "Cache-Control": "no-store" } });
    }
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
      if (set.submissionDeadline && new Date(set.submissionDeadline).getTime() < Date.now()) return NextResponse.json({ error: "The submission deadline for this assessment has passed." }, { status: 403 });
      const answers = body.answers && typeof body.answers === "object" ? body.answers : {};
      await db.collection("teacher_question_submissions").insertOne({ questionSetId: set._id, studentUid: user.uid, studentName: student.fullName || "", answers, submittedAt: new Date(), status: "submitted" });
      return NextResponse.json({ submitted: true });
    }
    const { admin, teacher } = await access(user, db, request);
    const className = String(body.className || "").trim();
    const level = String(body.level || "").trim();
    if (action !== "chat" && action !== "save-chat" && (!className || !level || !permitted(teacher, className, level))) return NextResponse.json({ error: "This class or level is not assigned to your teacher account." }, { status: 403 });
    if (action === "chat" && className && level && !permitted(teacher, className, level)) return NextResponse.json({ error: "This class or level is not assigned to your teacher account." }, { status: 403 });
    if (action === "save-chat") {
      const chatId = String(body.chatId || "").slice(0, 100);
      const messages = Array.isArray(body.messages) ? body.messages.slice(-30).map((item: any) => ({ role: item.role === "ai" ? "model" : "user", parts: [{ text: String(item.text || "").slice(0, 2500) }] })) : [];
      if (!chatId || !messages.length) return NextResponse.json({ error: "Chat details are required." }, { status: 400 });
      await db.collection("teacher_ai_chats").updateOne(
        { chatId, userUid: user.uid },
        { $set: { chatId, userUid: user.uid, title: String(body.title || messages[0].parts[0].text).slice(0, 100), messages, updatedAt: new Date(), className, level }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true }
      );
      return NextResponse.json({ saved: true });
    }
    if (action === "chat") {
      const message = String(body.message || "").trim().slice(0, 8000);
      const attachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 5) : [];
      const attachmentText = (await Promise.all(attachments.map(readTeacherAttachment))).join("\n");
      const createFile = body.createFile === true;
      if (!message) return NextResponse.json({ error: "Enter a message for the AI assistant." }, { status: 400 });
      const history = Array.isArray(body.history) ? body.history.slice(-8).map((item: any) => ({
        role: item.role === "model" ? "model" : "user",
        parts: [{ text: String(item.text || "").slice(0, 4000) }]
      })) : [];
      const systemInstruction = "You are SkillTrack Rwanda teaching assistant for Rwanda TVET teachers. Help with lessons, explanations, fair assessments, uploaded files and teaching documents. Be accurate and aligned to the class and level. Give answers and marking guidance for exam questions. Never claim you published anything or expose student personal data. When asked for a file, template, report, letter or lesson plan, produce complete clean Markdown content ready to download.";
      // Pass a single prompt string to the SDK. Passing Content[] here is
      // interpreted as nested Part[] by this SDK overload and produces
      // malformed contents[].parts[].role payloads.
      const conversation = history.map((item: any) => (item.role === "model" ? "Assistant: " : "Teacher: ") + String(item.parts?.[0]?.text || "")).join("\n\n");
      const currentPrompt = [
        "Class: " + (className || "General teacher support") + "; level: " + (level || "Not specified") + ".",
        conversation ? "Previous conversation:\n" + conversation : "",
        "Teacher: " + message,
        attachmentText ? "Read and use these uploaded files:\n" + attachmentText : "",
        createFile ? "Return the complete requested document content, ready to save as a Markdown file." : ""
      ].filter(Boolean).join("\n\n");
      const team = await generateCollaborativePracticalAI([systemInstruction, currentPrompt].filter(Boolean).join("\n\n"));
      const provider = team.providers.join(",");
      const model = "collaborative";
      console.info("[teacher-ai] collaborative response generated", { providers: team.providers, historyMessages: history.length, attachmentCount: attachments.length });
      const reply = team.answer;
      const chatId = String(body.chatId || "").slice(0, 100);
      const transcript = [...history, { role: "user", parts: [{ text: message }] }, { role: "model", parts: [{ text: reply }] }].slice(-30);
      if (chatId) await db.collection("teacher_ai_chats").updateOne(
        { chatId, userUid: user.uid },
        { $set: { chatId, userUid: user.uid, title: String(body.title || message).slice(0, 100), messages: transcript, updatedAt: new Date(), className, level }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true }
      );
      return NextResponse.json({ reply, chatId, provider, model, artifact: createFile ? { filename: (String(body.fileName || "teacher-resource").replace(/[^a-z0-9-_]+/gi, "-").replace(/^-|-$/g, "").slice(0, 60) || "teacher-resource") + ".md", content: reply, mimeType: "text/markdown;charset=utf-8" } : null });
    }
    if (action === "generate") {
      const topic = String(body.topic || "").trim();
      const count = Math.max(1, Math.min(40, Number(body.count) || 5));
      const requestedClasses: string[] = Array.isArray(body.targetClasses) ? Array.from(new Set<string>(body.targetClasses.map((v: unknown) => String(v).trim()).filter((v: string) => Boolean(v)))).slice(0, 30) : [className];
      const questionTypes: string[] = Array.isArray(body.questionTypes) ? body.questionTypes.map((v: unknown) => String(v)) : ["multiple_choice", "open_ended"];
      const includePractical = body.includePractical === true;
      const practicalOnly = body.practicalOnly === true;
      if (!topic) return NextResponse.json({ error: "Enter a topic for assessment generation." }, { status: 400 });
      if (!requestedClasses.length || requestedClasses.some((name: string) => !permitted(teacher, name, level))) return NextResponse.json({ error: "Select only classes assigned to your teacher account." }, { status: 403 });
      if (!questionTypes.some((type: string) => ["multiple_choice", "open_ended"].includes(type))) return NextResponse.json({ error: "Choose multiple-choice questions, open-ended questions, or both." }, { status: 400 });
      const tradeDocs = await db.collection("academic_trades").find({ id: { $in: requestedClasses } }, { projection: { _id: 0, id: 1, name: 1 } }).toArray();
      const tradeNames = new Map(tradeDocs.map((trade: any) => [String(trade.id), String(trade.name || trade.id)]));
      const classContext = requestedClasses.map((id: string) => tradeNames.get(id) || id).join(", ");
      const prompt = [
        "Create a complete Rwanda TVET assessment for class/trade(s): " + classContext + "; level: " + level + "; topic: " + topic + ".",
        practicalOnly ? "This is a practical-only assessment: create zero written questions and create 1 to 3 complete hands-on practical tasks." : "Create exactly " + count + " written questions. Allowed written types: " + questionTypes.join(", ") + ".",
        "For multiple_choice use type='multiple_choice', four plausible options, and answer as the exact correct option text.",
        "For open_ended use type='open_ended', options=[], and provide a model answer plus marking guidance.",
        includePractical ? "Include 1 to 3 practical tasks suitable for this trade. Include task instructions, expected evidence/output, step-by-step marking rubric, and marks. Practical tasks must be separate objects in practicalTasks." : "Do not include practical tasks.",
        "Return JSON object only with shape {questions:[{question:string,type:'multiple_choice'|'open_ended',options:string[],answer:string,explanation:string,marks:number}],practicalTasks:[{title:string,instructions:string,expectedEvidence:string,rubric:string,marks:number}]}",
        "Questions must be clear, curriculum-relevant, non-duplicative, age-appropriate, and factually sound. Do not invent official syllabus claims."
      ].join("\\n");
      const team = await generateCollaborativePracticalAI(prompt + "\n\nIMPORTANT: Preserve the exact requested JSON output format. Return valid JSON only, with no markdown fences or extra prose.");
      const provider = team.providers.join(",");
      const model = "collaborative";
      const raw = team.answer.trim().replace(/^```(?:json)?\\s*/i, "").replace(/\\s*```$/, "");
      const parsed = JSON.parse(raw);
      const generatedQuestions = Array.isArray(parsed) ? parsed : parsed.questions;
      const practicalTasks = Array.isArray(parsed?.practicalTasks) ? parsed.practicalTasks : [];
      if ((!Array.isArray(generatedQuestions) || !generatedQuestions.length) && !practicalOnly) throw new Error("Gemini returned no usable written questions.");
      if (practicalOnly && !practicalTasks.length) throw new Error("Gemini did not return a practical task. Please retry with a clearer trade and task description.");
      const questions = (Array.isArray(generatedQuestions) ? generatedQuestions : []).slice(0, count).map((q: any) => ({
        question: String(q.question || q.prompt || ""), type: q.type === "multiple_choice" ? "multiple_choice" : "open_ended",
        options: Array.isArray(q.options) ? q.options.map(String) : [], answer: String(q.answer || ""),
        explanation: String(q.explanation || ""), marks: Math.max(1, Number(q.marks) || 1)
      })).filter((q: any) => q.question);
      const now = new Date();
      const practicalTaskIdsByClass = new Map<string, string[]>();
      for (const targetClass of requestedClasses) {
        const taskIds: string[] = [];
        for (const task of practicalTasks.slice(0, 3)) {
          const taskTitle = String(task.title || "AI-generated practical assessment").slice(0, 180);
          const taskInstructions = String(task.instructions || "").slice(0, 12000);
          const markingInstructions = String(task.rubric || "Award marks only for observable evidence of the stated task.").slice(0, 16000);
          const taskMarks = Math.max(1, Math.min(100, Number(task.marks) || 5));
          const createdTask = await db.collection("practical_tasks").insertOne({
            title: taskTitle, trade: targetClass, level,
            software: String(task.software || "Any relevant software, tool or equipment").slice(0, 180),
            instructions: taskInstructions, markingInstructions, durationMinutes: 60, dueAt: null,
            rubric: [{ criterion: markingInstructions.slice(0, 300), points: taskMarks }],
            requiredDeliverables: [String(task.expectedEvidence || "Completed practical work and required output").slice(0, 300)],
            rules: [], aiPolicy: "Follow the teacher's assessment instructions. Submit only your own work.",
            status: "draft", createdBy: user.uid, createdAt: now, updatedAt: now,
            generatedByAI: true, generatedFromTopic: topic
          });
          taskIds.push(String(createdTask.insertedId));
        }
        practicalTaskIdsByClass.set(targetClass, taskIds);
      }
      const docs = requestedClasses.map((targetClass: string) => ({
        title: String(body.title || topic).slice(0, 180), topic: topic.slice(0, 180), className: targetClass,
        classLabel: tradeNames.get(targetClass) || targetClass, level, questions, practicalTasks: practicalTasks.slice(0, 3),
        practicalTaskIds: practicalTaskIdsByClass.get(targetClass) || [],
        generationModel: model, generationProvider: provider, status: "draft", createdBy: user.uid, createdAt: now, updatedAt: now
      }));
      const saved = await db.collection("teacher_questions").insertMany(docs);
      const drafts = docs.map((doc: any, index: number) => ({ ...doc, _id: saved.insertedIds[index] }));
      return NextResponse.json({ draft: drafts[0], drafts, generatedFor: requestedClasses, model, provider }, { status: 201 });
    }
    if (action === "publish") {
      const ids = (Array.isArray(body.ids) ? body.ids : [body.id]).map((value: unknown) => String(value || "")).filter(ObjectId.isValid).map((value: string) => new ObjectId(value));
      if (!ids.length || ids.length > 30) return NextResponse.json({ error: "Select valid assessment drafts to publish." }, { status: 400 });
      const existing = await db.collection("teacher_questions").find({ _id: { $in: ids }, ...(admin ? {} : { createdBy: user.uid }) }).toArray();
      if (existing.length !== ids.length || existing.some((item: any) => !permitted(teacher, String(item.className), String(item.level)))) return NextResponse.json({ error: "One or more drafts are not assigned to you or no longer exist." }, { status: 403 });
      const deadlineText = String(body.submissionDeadline || "").trim();
      const submissionDeadline = deadlineText ? new Date(deadlineText) : null;
      if (submissionDeadline && (!Number.isFinite(submissionDeadline.getTime()) || submissionDeadline.getTime() <= Date.now())) return NextResponse.json({ error: "Choose a submission deadline in the future." }, { status: 400 });
      const rules = Array.isArray(body.rules) ? body.rules.map((v: unknown) => String(v).trim()).filter(Boolean).slice(0, 20) : String(body.rules || "").split("\\n").map((v: string) => v.trim()).filter(Boolean).slice(0, 20);
      await db.collection("teacher_questions").updateMany({ _id: { $in: ids }, ...(admin ? {} : { createdBy: user.uid }) }, { $set: { status: "published", publishedAt: new Date(), publishedBy: user.uid, submissionDeadline, rules, updatedAt: new Date() } });
      const practicalTaskIds = [...new Set(existing.flatMap((item: any) => item.practicalTaskIds || []))].filter((id: string) => ObjectId.isValid(id)).map((id: string) => new ObjectId(id));
      if (practicalTaskIds.length) await db.collection("practical_tasks").updateMany({ _id: { $in: practicalTaskIds } }, { $set: { status: "published", publishedAt: new Date(), publishedBy: user.uid, updatedAt: new Date() } });
      return NextResponse.json({ published: true, count: existing.length });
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
