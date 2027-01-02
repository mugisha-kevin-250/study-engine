import { NextResponse } from "next/server";
import { practicalDb } from "@/lib/server/practical-db";
import { requirePracticalUser, findTeacherForRequest, isPrimaryAdmin, canAccessTeacherAssignment } from "@/lib/server/practical-auth";
import { generateCollaborativePracticalAI } from "@/lib/server/practical-gemini";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export const maxDuration = 120;

const normalize = (value: unknown) => String(value || "").trim().toLocaleLowerCase();
const normalizeKey = (value: unknown) => String(value || "").normalize("NFKC").toLocaleLowerCase().replace(/[^a-z0-9]/g, "");
const normalizeLevel = (value: unknown) => {
  const raw = String(value || "").normalize("NFKC").toLocaleLowerCase().trim();
  const number = raw.match(/(3|4|5)/)?.[1];
  return number ? "level" + number : raw.replace(/[^a-z0-9]/g, "");
};
function firstText(...values: any[]): string {
  for (const value of values) {
    if (value === null || value === undefined) continue;
    const candidate = typeof value === "object"
      ? value.id || value.tradeId || value.classId || value.name || value.title || value.value || ""
      : value;
    const text = String(candidate || "").trim();
    if (text) return text;
  }
  return "";
}
async function studentContext(db: any, uid: string) {
  // Read the canonical MongoDB student record. Support older profile field names
  // and nested profile objects created by earlier registration/approval versions.
  const student = await db.collection("users").findOne({
    uid, role: "student", status: { $in: ["approved", "active"] }
  });
  if (!student) throw new Error("APPROVED_STUDENT_REQUIRED");
  const profile = student.studentProfile || student.profile || student.academicProfile || student.academic || {};
  const tradeValues = [...new Set([
    firstText(student.tradeId, student.trade_id, student.tradeID, student.classId, student.class_id),
    firstText(student.tradeName, student.trade, student.className, student.class, student.course, student.department),
    firstText(profile.tradeId, profile.trade_id, profile.trade, profile.classId, profile.className, profile.class, profile.course),
    firstText(student.academicTrade, student.tradeInfo)
  ].filter(Boolean))];
  const trades = await db.collection("academic_trades").find(
    {}, { projection: { _id: 0, id: 1, name: 1 } }
  ).toArray();
  const trade = trades.find((item: any) => tradeValues.some(value =>
    normalizeKey(value) && (normalizeKey(value) === normalizeKey(item.id) || normalizeKey(value) === normalizeKey(item.name))
  ));
  const classNames = [...new Set([...tradeValues, String(trade?.id || ""), String(trade?.name || "")].filter(Boolean))];
  const level = firstText(
    student.level, student.academicLevel, student.classLevel, student.academic_level, student.studentLevel,
    profile.level, profile.academicLevel, profile.classLevel, profile.studentLevel
  );
  return { student, classNames, level };
}
async function enabledClassSetting(db: any, context: { classNames: string[]; level: string }) {
  const settings = await db.collection("class_ai_access").find({}).toArray();
  const aliases = new Set(context.classNames.map(normalizeKey).filter(Boolean));
  const level = normalizeLevel(context.level);
  return settings.find((setting: any) => {
    const isEnabled = setting.enabled === true || normalize(setting.enabled) === "true";
    if (!isEnabled || normalizeLevel(setting.level || setting.academicLevel || setting.classLevel) !== level) return false;
    const settingClasses = [
      setting.className, setting.tradeId, setting.classId, setting.tradeName, setting.class,
      ...(Array.isArray(setting.classAliases) ? setting.classAliases : [])
    ];
    return settingClasses.some((name: any) => aliases.has(normalizeKey(name)));
  }) || null;
}
function responseError(error: unknown) {
  const message = error instanceof Error ? error.message : "Student AI request failed.";
  const status = message === "AUTH_REQUIRED" ? 401 : message === "APPROVED_STUDENT_REQUIRED" ? 403 : message === "TEACHER_ACCESS_REQUIRED" ? 403 : 500;
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const db = await practicalDb();
    if (user.role === "student") {
      const context = await studentContext(db, user.uid);
      const setting = await enabledClassSetting(db, context);
      return NextResponse.json({ enabled: Boolean(setting), className: context.classNames[0] || "", level: context.level }, { headers: { "Cache-Control": "no-store" } });
    }
    const teacher = await findTeacherForRequest(db, user, request);
    const admin = isPrimaryAdmin(user);
    if (!admin && !teacher) throw new Error("TEACHER_ACCESS_REQUIRED");
    let assignments: Array<{className:string;level:string}> = [];
    if (admin) {
      const [trades, syllabusLevels] = await Promise.all([
        db.collection("academic_trades").find({}).project({id:1,name:1}).toArray(),
        db.collection("syllabi").distinct("level", { status: "published" })
      ]);
      const classNames = [...new Set(trades.flatMap((trade:any) => [String(trade.id||""),String(trade.name||"")]).filter(Boolean))];
      assignments = classNames.flatMap(className => syllabusLevels.map((level:any) => ({className,level:String(level)})));
    } else {
      const classes = Array.isArray(teacher?.classes) ? teacher.classes : Array.isArray(teacher?.tradeIds) ? teacher.tradeIds : [];
      const levels = Array.isArray(teacher?.levels) ? teacher.levels : [];
      const explicit = Array.isArray(teacher?.assignments) ? teacher.assignments : [];
      assignments = explicit.length
        ? explicit.map((item:any) => ({className:String(item.tradeId||item.classId||""),level:String(item.level||"")})).filter((item:any) => item.className && item.level)
        : classes.flatMap((className: string) => levels.filter((level: string) => canAccessTeacherAssignment(user, className, level)).map((level: string) => ({ className, level })));
    }
    const settings = await db.collection("class_ai_access").find({}).toArray();
    return NextResponse.json({ assignments: assignments.map((item: any) => ({ ...item, enabled: Boolean(settings.find((setting: any) => setting.className === item.className && setting.level === item.level)?.enabled) })) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return responseError(error); }
}

export async function POST(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const db = await practicalDb();
    const body = await request.json();
    if (body.action === "set-access") {
      const teacher = await findTeacherForRequest(db, user, request);
      const admin = isPrimaryAdmin(user);
      if (!admin && !teacher) throw new Error("TEACHER_ACCESS_REQUIRED");
      const className = String(body.className || "").trim().slice(0, 160);
      const level = String(body.level || "").trim().slice(0, 40);
      if (!className || !level || typeof body.enabled !== "boolean") return NextResponse.json({ error: "Class, level and access state are required." }, { status: 400 });
      const assignmentSource:any = teacher || user.staffAssignments || {};
      const explicit = Array.isArray(assignmentSource.assignments) ? assignmentSource.assignments : [];
      const classAliases = [...new Set([
        ...(assignmentSource.classes || []), ...(assignmentSource.tradeIds || []),
        ...explicit.flatMap((item:any) => [item.tradeId, item.classId])
      ].map((value:any) => String(value || "").trim()).filter(Boolean))];
      const levelAliases = [...new Set([
        ...(assignmentSource.levels || []), ...explicit.map((item:any) => String(item.level || ""))
      ].map((value:any) => String(value || "").trim()).filter(Boolean))];
      const allowed = explicit.length
        ? explicit.some((item:any) => [item.tradeId, item.classId].filter(Boolean).some((value:any) => normalize(value) === normalize(className)) && normalize(item.level) === normalize(level))
        : classAliases.some(value => normalize(value) === normalize(className)) && levelAliases.some(value => normalize(value) === normalize(level));
      if (!admin && (!teacher || !allowed)) return NextResponse.json({ error: "You are not assigned to control AI access for this class and level." }, { status: 403 });
      const trade = await db.collection("academic_trades").findOne({
        $or: [{ id: className }, { name: className }]
      }, { projection: { _id: 0, id: 1, name: 1 } });
      const aliases = [...new Set([className, String(trade?.id || ""), String(trade?.name || "")].filter(Boolean))];
      await db.collection("class_ai_access").updateOne(
        { className, level },
        { $set: { className, classAliases: aliases, level, enabled: body.enabled, updatedAt: new Date(), updatedBy: user.uid }, $setOnInsert: { createdAt: new Date() } },
        { upsert: true }
      );
      return NextResponse.json({ saved: true, className, level, enabled: body.enabled });
    }
    if (body.action === "chat") {
      const context = await studentContext(db, user.uid);
      const setting = await enabledClassSetting(db, context);
      if (!setting) return NextResponse.json({ error: "Student Engine AI is currently turned off by your class teacher." }, { status: 403 });
      const message = String(body.message || "").trim().slice(0, 5000);
      if (message.length < 2) return NextResponse.json({ error: "Enter a question or research topic." }, { status: 400 });
      const recent = await db.collection("student_ai_usage").findOne({ studentUid: user.uid, createdAt: { $gt: new Date(Date.now() - 2500) } });
      if (recent) return NextResponse.json({ error: "Please wait a moment before sending another question." }, { status: 429 });
      const usage = await db.collection("student_ai_usage").insertOne({ studentUid: user.uid, className: setting.className, level: context.level, prompt: message, createdAt: new Date() });
      const result = await generateCollaborativePracticalAI(
        "You are Student Engine AI, a responsible learning and research assistant for Rwanda TVET students. Teach rather than simply do assessed work for the student. Explain concepts clearly, show learning steps, encourage original work and cite sources only when you can provide real verifiable URLs. If uncertain, say so.\nSTUDENT CLASS: " + setting.className + "\nLEVEL: " + context.level + "\nQUESTION: " + message
      );
      await db.collection("student_ai_usage").updateOne({ _id: usage.insertedId }, { $set: { providers: result.providers, collaborative: result.consensus, completedAt: new Date() } });
      return NextResponse.json({ answer: result.answer, providers: result.providers, collaborative: result.consensus }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ error: "Unsupported Student AI action." }, { status: 400 });
  } catch (error) { return responseError(error); }
}
