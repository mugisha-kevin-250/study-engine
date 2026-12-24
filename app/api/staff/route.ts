import { NextResponse } from "next/server";
import { practicalDb } from "@/lib/server/practical-db";
import { findActiveTeacherRecord, findTeacherForRequest, requirePracticalUser, readTeacherSession } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADMIN_EMAIL = "mugishaaimekevin@gmail.com";
const admin = (user: any) => String(user.email || "").toLowerCase() === ADMIN_EMAIL || user.admin === true || (user.roles || []).includes("admin");

async function catalogue(db: any) {
  const [trades, levelDocs, users, staff] = await Promise.all([
    db.collection("academic_trades").find({}, { projection: { _id: 0, id: 1, name: 1, levels: 1 } }).sort({ name: 1 }).toArray(),
    db.collection("academic_levels").find({}, { projection: { _id: 0, id: 1, name: 1, level: 1 } }).toArray().catch(() => []),
    db.collection("users").find({ level: { $exists: true, $ne: "" } }, { projection: { _id: 0, level: 1 } }).toArray(),
    db.collection("staff").find({ role: "teacher", status: { $ne: "deleted" } }, { projection: { _id: 0, levels: 1 } }).toArray(),
  ]);
  const levels = new Set<string>();
  for (const item of levelDocs) levels.add(String(item.name || item.level || item.id || "").trim());
  for (const trade of trades) for (const level of Array.isArray(trade.levels) ? trade.levels : []) levels.add(String(level).trim());
  for (const user of users) if (user.level) levels.add(String(user.level).trim());
  for (const teacher of staff) for (const level of teacher.levels || []) levels.add(String(level).trim());
  return { classOptions: trades, levelOptions: [...levels].filter(Boolean).sort() };
}

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const db = await practicalDb();
    if (admin(user)) {
      const [teachers, pendingApplications] = await Promise.all([
        db.collection("staff").find({ role: "teacher", status: { $ne: "deleted" } }).sort({ createdAt: -1 }).limit(500).toArray(),
        db.collection("users").find({ role: "teacher", status: "pending_approval" }, { projection: { _id: 0, passwordHash: 0, recoveryCode: 0, recoveryCodeExpiresAt: 0 } }).sort({ createdAt: -1 }).limit(500).toArray(),
      ]);
      const { classOptions, levelOptions } = await catalogue(db);
      const courseDocs = await db.collection("syllabi").find({ status: "published" }, { projection: { _id: 1, id: 1, courseCode: 1, title: 1, tradeId: 1, level: 1 } }).limit(5000).toArray();
      const courseOptions = courseDocs.map((doc: any) => ({ id: String(doc.id || doc._id), courseCode: doc.courseCode || "", title: doc.title || "", tradeId: doc.tradeId || "", level: doc.level || "" }));
      const names = new Map(classOptions.map((trade: any) => [String(trade.id), trade.name]));
      const enrichedTeachers = teachers.map((item: any) => ({ ...item, classNames: (item.classes || []).map((id: string) => names.get(id) || id) }));
      return NextResponse.json({ teachers: enrichedTeachers, pendingApplications, classOptions, levelOptions, courseOptions });
    }
    let teacher = await findTeacherForRequest(db, user, request);
    // A valid teacher login must reach the workspace even before an admin has
    // assigned classes, levels or courses. Build a minimal profile from the
    // authenticated MongoDB account when no staff assignment exists yet.
    if (!teacher) {
      const email = String(user.email || "").trim().toLowerCase();
      const account = await db.collection("users").findOne({
        $or: [{ uid: String(user.uid || "") }, ...(email ? [{ email }] : [])]
      }, { projection: { _id: 0, uid: 1, email: 1, fullName: 1, name: 1, displayName: 1, role: 1, status: 1 } });
      const isTeacherAccount = String((user as any).role || "").toLowerCase() === "teacher" ||
        String(account?.role || "").toLowerCase() === "teacher" ||
        Boolean(readTeacherSession(request));
      if (!account || !isTeacherAccount || ["deleted", "suspended", "rejected"].includes(String(account.status || "").toLowerCase())) {
        return NextResponse.json({ error: "TEACHER_ACCESS_REQUIRED" }, { status: 403 });
      }
      teacher = {
        uid: String(account.uid || user.uid || ""),
        email: String(account.email || user.email || ""),
        fullName: String(account.fullName || account.name || account.displayName || ""),
        role: "teacher", status: "active", classes: [], tradeIds: [], levels: [], courseIds: []
      } as any;
    }
    const { classOptions } = await catalogue(db);
    const allowed = new Set([...(teacher.classes || []), ...(teacher.tradeIds || [])]);
    const courseDocs = await db.collection("syllabi").find({ status: "published" }, { projection: { _id: 1, id: 1, courseCode: 1, title: 1, tradeId: 1, level: 1 } }).limit(5000).toArray();
    const courseOptions = courseDocs.map((doc: any) => ({ id: String(doc.id || doc._id), courseCode: doc.courseCode || "", title: doc.title || "", tradeId: doc.tradeId || "", level: doc.level || "" })).filter((course: any) => (teacher.courseIds || []).includes(course.id));
    return NextResponse.json({ teacher: { ...teacher, classes: teacher.classes || [], tradeIds: teacher.tradeIds || [], levels: teacher.levels || [], courseIds: teacher.courseIds || [], classOptions: classOptions.filter((trade: any) => allowed.has(String(trade.id))), courseOptions } });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to load staff";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}

export async function POST(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!admin(user)) return NextResponse.json({ error: "ADMIN_REQUIRED" }, { status: 403 });
    const body = await request.json();
    const email = String(body.email || "").trim().toLowerCase();
    const fullName = String(body.fullName || "").trim();
    const requestedClasses: string[] = Array.isArray(body.classes) ? body.classes.map((v: unknown) => String(v).trim()).filter((v: string) => Boolean(v)).slice(0, 50) : [];
    const levelsAssigned: string[] = Array.isArray(body.levels) ? Array.from(new Set<string>(body.levels.map((v: unknown) => String(v).trim()).filter((v: string) => Boolean(v)))) : [];
    const courseIds: string[] = Array.isArray(body.courseIds) ? Array.from(new Set<string>(body.courseIds.map((v: unknown) => String(v).trim()).filter(Boolean))) : [];
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName || !requestedClasses.length || !levelsAssigned.length || !courseIds.length) {
      return NextResponse.json({ error: "Enter the teacher name and email, then select at least one class/trade and level." }, { status: 400 });
    }
    const db = await practicalDb();
    const account = await db.collection("users").findOne({ email });
    if (!account || account.status === "deleted" || account.status === "rejected") {
      return NextResponse.json({ error: "No active SkillTrack account uses this email. Ask the teacher to create or activate their SkillTrack account first, then assign the same email here." }, { status: 404 });
    }
    const { classOptions, levelOptions } = await catalogue(db);
    const publishedCourses = await db.collection("syllabi").find({ status: "published" }, { projection: { _id: 1, id: 1 } }).limit(5000).toArray();
    const allowedCourseIds = new Set(publishedCourses.map((doc: any) => String(doc.id || doc._id)));
    const invalidCourses = courseIds.filter((id: string) => !allowedCourseIds.has(id));
    if (invalidCourses.length) return NextResponse.json({ error: "Select only published courses from the school catalogue." }, { status: 400 });
    const allowedClasses = new Set(classOptions.map((item: any) => String(item.id)));
    const allowedLevels = new Set(levelOptions);
    const invalidClasses = requestedClasses.filter((id: string) => !allowedClasses.has(id));
    const invalidLevels = levelsAssigned.filter((level: string) => !allowedLevels.has(level));
    if (invalidClasses.length || invalidLevels.length) return NextResponse.json({ error: "One or more selected classes or levels are no longer in the school catalogue. Refresh and select them again." }, { status: 400 });
    const record = {
      uid: account.uid, email, fullName, role: "teacher", classes: requestedClasses,
      tradeIds: requestedClasses, levels: levelsAssigned, courseIds, status: "active",
      updatedAt: new Date(), updatedBy: user.uid,
    };
    await db.collection("staff").updateOne({ email, role: "teacher" }, {
      $set: record, $setOnInsert: { createdAt: new Date(), createdBy: user.uid },
    }, { upsert: true });
    return NextResponse.json({ saved: true, teacher: record });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to save teacher";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}

export async function PATCH(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!admin(user)) return NextResponse.json({ error: "ADMIN_REQUIRED" }, { status: 403 });
    const body = await request.json();
    const email = String(body.email || "").trim().toLowerCase();
    const status = body.status === "deleted" ? "deleted" : body.status === "suspended" ? "suspended" : "active";
    if (!email) return NextResponse.json({ error: "Teacher email is required." }, { status: 400 });
    const result = await (await practicalDb()).collection("staff").updateOne({ email, role: "teacher" }, { $set: { status, updatedAt: new Date() } });
    if (!result.matchedCount) return NextResponse.json({ error: "Teacher not found." }, { status: 404 });
    return NextResponse.json({ updated: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update teacher";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}
