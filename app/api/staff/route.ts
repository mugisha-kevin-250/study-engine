import { NextResponse } from "next/server";
import { practicalDb } from "@/lib/server/practical-db";
import { findActiveTeacherRecord, findTeacherForRequest, isTeacher, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADMIN_EMAIL = "mugishaaimekevin@gmail.com";
const admin = (user: any) => String(user.email || "").toLowerCase() === ADMIN_EMAIL || user.admin === true || (user.roles || []).includes("admin");

function teacherRoleFilter() {
  return {
    $or: [
      { role: /^(teacher|instructor)$/i },
      { roles: { $in: ["teacher", "instructor"] } },
      { accountType: /^(teacher|instructor)$/i },
      { userType: /^(teacher|instructor)$/i },
      { isTeacher: true }
    ]
  };
}
function isTeacherRecord(item: any) {
  const roles = Array.isArray(item.roles) ? item.roles : [];
  const values = [item.role, item.accountType, item.userType, ...roles].map((v: any) => String(v || "").trim().toLowerCase());
  return values.some((v: string) => v === "teacher" || v === "instructor") || item.isTeacher === true;
}
type TeacherAssignment = { id: string; tradeId: string; level: string; courseIds: string[]; responsibilities: string[] };

function normalizeAssignments(item: any): TeacherAssignment[] {
  if (Array.isArray(item.assignments) && item.assignments.length) return item.assignments.map((a: any, i: number) => ({
    id: String(a.id || `assignment-${i + 1}`), tradeId: String(a.tradeId || a.classId || ""),
    level: String(a.level || ""), courseIds: [...new Set((Array.isArray(a.courseIds) ? a.courseIds : []).map(String))],
    responsibilities: [...new Set((Array.isArray(a.responsibilities) ? a.responsibilities : []).map((v: any) => String(v).trim()).filter(Boolean))]
  })).filter((a: TeacherAssignment) => a.tradeId && a.level);
  const trades: string[] = Array.from(new Set<string>([...(Array.isArray(item.classes) ? item.classes : []), ...(Array.isArray(item.tradeIds) ? item.tradeIds : [])].map((v: any) => String(v)).filter(Boolean)));
  const levels: string[] = Array.from(new Set<string>((Array.isArray(item.levels) ? item.levels : []).map((v: any) => String(v)).filter(Boolean)));
  const courses: string[] = Array.from(new Set<string>((Array.isArray(item.courseIds) ? item.courseIds : []).map((v: any) => String(v)).filter(Boolean)));
  return trades.flatMap((tradeId: string, ti: number) => levels.map((level: string, li: number) => ({
    id: `legacy-${ti + 1}-${li + 1}`, tradeId, level, courseIds: courses, responsibilities: []
  })));
}
function assignmentSummary(assignments: TeacherAssignment[]) {
  return { assignments, classes: [...new Set(assignments.map(a => a.tradeId))], tradeIds: [...new Set(assignments.map(a => a.tradeId))],
    levels: [...new Set(assignments.map(a => a.level))], courseIds: [...new Set(assignments.flatMap(a => a.courseIds))] };
}

function normalizedStatus(item: any) {
  const status = String(item.status || "").trim().toLowerCase().replace(/[\s-]+/g, "_");
  if (!status) return "active"; // legacy accounts created before status was required
  if (["pending", "pending_approval", "awaiting_approval"].includes(status)) return "pending";
  if (["deleted", "rejected", "suspended", "disabled"].includes(status)) return status;
  if (["active", "approved", "verified", "enabled"].includes(status)) return "active";
  return status;
}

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
      // Read both canonical collections. Older teacher accounts may exist in
      // users without a corresponding staff assignment; do not hide those accounts.
      const teacherFilter = teacherRoleFilter();
      const [staffCandidates, userCandidates] = await Promise.all([
        db.collection("staff").find(teacherFilter, {
          projection: { _id: 0, uid: 1, email: 1, fullName: 1, name: 1, displayName: 1, role: 1, roles: 1, accountType: 1, userType: 1, isTeacher: 1, classes: 1, tradeIds: 1, levels: 1, courseIds: 1, assignments: 1, status: 1, createdAt: 1 }
        }).sort({ createdAt: -1 }).limit(1000).toArray(),
        db.collection("users").find(teacherFilter, {
          projection: { _id: 0, uid: 1, email: 1, fullName: 1, name: 1, displayName: 1, role: 1, roles: 1, accountType: 1, userType: 1, isTeacher: 1, tradeId: 1, level: 1, status: 1, createdAt: 1 }
        }).sort({ createdAt: -1 }).limit(2000).toArray(),
      ]);
      const staffRecords = staffCandidates.filter(isTeacherRecord).filter((item: any) => normalizedStatus(item) !== "deleted");
      const teacherAccounts = userCandidates.filter(isTeacherRecord).filter((item: any) => !["deleted", "rejected"].includes(normalizedStatus(item)));
      const pendingApplications = teacherAccounts.filter((item: any) => normalizedStatus(item) === "pending");
      const { classOptions, levelOptions } = await catalogue(db);
      const courseDocs = await db.collection("syllabi").find({ status: "published" }, { projection: { _id: 1, id: 1, courseCode: 1, title: 1, tradeId: 1, level: 1 } }).limit(5000).toArray();
      const courseOptions = courseDocs.map((doc: any) => ({ id: String(doc.id || doc._id), courseCode: doc.courseCode || "", title: doc.title || "", tradeId: doc.tradeId || "", level: doc.level || "" }));
      const teacherRecords: any[] = [];
      const seenTeacherIdentities = new Set<string>();
      const rememberTeacherIdentity = (item: any) => {
        for (const value of [item.uid, item.email]) {
          const key = String(value || "").trim().toLowerCase();
          if (key) seenTeacherIdentities.add(key);
        }
      };
      for (const item of staffRecords) {
        const identities = [item.uid, item.email].map((value: any) => String(value || "").trim().toLowerCase()).filter(Boolean);
        if (identities.some((key: string) => seenTeacherIdentities.has(key))) continue;
        teacherRecords.push(item);
        rememberTeacherIdentity(item);
      }
      for (const account of teacherAccounts) {
        if (normalizedStatus(account) === "pending") continue;
        const identities = [account.uid, account.email].map((value: any) => String(value || "").trim().toLowerCase()).filter(Boolean);
        if (!identities.length || identities.some((key: string) => seenTeacherIdentities.has(key))) continue;
        // Surface an existing approved/active teacher account even if its
        // staff assignment document is missing. The admin can then assign it.
        if (normalizedStatus(account) === "active") {
          const recovered = {
            uid: account.uid, email: account.email, fullName: account.fullName || account.name || account.displayName || "",
            role: "teacher", status: "active", classes: account.tradeId ? [account.tradeId] : [],
            tradeIds: account.tradeId ? [account.tradeId] : [], levels: account.level ? [account.level] : [],
            courseIds: [], assignments: account.tradeId && account.level ? [{ id: "legacy-1-1", tradeId: account.tradeId, level: account.level, courseIds: [], responsibilities: [] }] : [],
            createdAt: account.createdAt, recoveredFromUserAccount: true
          };
          teacherRecords.push(recovered);
          rememberTeacherIdentity(recovered);
        }
      }
      const names = new Map(classOptions.map((trade: any) => [String(trade.id), trade.name]));
      const enrichedTeachers = teacherRecords.map((item: any) => {
        const summary = assignmentSummary(normalizeAssignments(item));
        return { ...item, ...summary, classNames: summary.classes.map((id: string) => names.get(id) || id) };
      });
      const uniquePending = new Map<string, any>();
      for (const item of pendingApplications) {
        const key = String(item.uid || item.email || "").toLowerCase();
        if (key) uniquePending.set(key, { ...item, fullName: item.fullName || item.name || "" });
      }
      return NextResponse.json({
        teachers: enrichedTeachers,
        pendingApplications: [...uniquePending.values()],
        classOptions, levelOptions, courseOptions
      }, { headers: { "Cache-Control": "no-store" } });
    }
    let teacher = await findTeacherForRequest(db, user, request);
    // Authentication has already validated this teacher through the signed
    // teacher session and either the staff or users collection. Do not reject
    // the teacher merely because an older staff record uses a different ID or
    // the assignment profile has not been provisioned yet.
    if (!teacher) {
      const email = String(user.email || "").trim().toLowerCase();
      const identities: any[] = [];
      if (String(user.uid || "").trim()) identities.push({ uid: String(user.uid).trim() });
      if (email) identities.push({ $expr: { $eq: [{ $toLower: "$email" }, email] } });
      const account = identities.length ? await db.collection("users").findOne({ $or: identities }, {
        projection: { _id: 0, uid: 1, email: 1, fullName: 1, name: 1, displayName: 1, role: 1, status: 1 }
      }) : null;
      const authenticatedTeacher = isTeacher(user, request) || ["teacher", "instructor"].includes(String(account?.role || "").toLowerCase());
      const blocked = ["deleted", "suspended", "rejected", "disabled"].includes(String(account?.status || "").toLowerCase());
      if (!authenticatedTeacher || blocked) {
        return NextResponse.json({ error: "TEACHER_ACCESS_REQUIRED" }, { status: 403 });
      }
      teacher = {
        uid: String(account?.uid || user.uid || ""),
        email: String(account?.email || user.email || ""),
        fullName: String(account?.fullName || account?.name || account?.displayName || ""),
        role: "teacher", status: "active",
        classes: user.staffAssignments?.classes || [],
        tradeIds: user.staffAssignments?.tradeIds || user.staffAssignments?.classes || [],
        levels: user.staffAssignments?.levels || [],
        courseIds: user.staffAssignments?.courseIds || [],
        assignments: user.staffAssignments?.assignments || []
      } as any;
    }
    const { classOptions } = await catalogue(db);
    // Normalize older assignment records that stored a trade name instead of
    // the canonical academic_trades ID so the roster and student records align.
    const teacherAssignments = normalizeAssignments(teacher).map(assignment => {
      const match = classOptions.find((trade: any) =>
        String(trade.id) === assignment.tradeId ||
        String(trade.name || "").trim().toLowerCase() === assignment.tradeId.trim().toLowerCase()
      );
      return match ? { ...assignment, tradeId: String(match.id) } : assignment;
    });
    const summary = assignmentSummary(teacherAssignments);
    const allowed = new Set(summary.classes);
    const courseDocs = await db.collection("syllabi").find({ status: "published" }, { projection: { _id: 1, id: 1, courseCode: 1, title: 1, tradeId: 1, level: 1 } }).limit(5000).toArray();
    const tradeIdByAlias = new Map<string, string>();
    for (const item of classOptions) {
      const id = String(item.id || "").trim();
      const name = String(item.name || "").trim();
      if (id) tradeIdByAlias.set(id.toLowerCase(), id);
      if (id && name) tradeIdByAlias.set(name.toLowerCase(), id);
    }
    const allCourseOptions = courseDocs.map((doc: any) => {
      const rawTradeId = String(doc.tradeId || "").trim();
      return { id: String(doc.id || doc._id), courseCode: doc.courseCode || "", title: doc.title || "", tradeId: tradeIdByAlias.get(rawTradeId.toLowerCase()) || rawTradeId, level: String(doc.level || "").trim() };
    });
    const assignedCourseIds = new Set(summary.courseIds.map((id: string) => String(id).trim()));
    const courseOptions = allCourseOptions.filter((course: any) => assignedCourseIds.has(course.id));
    const assignments = teacherAssignments.map(a => ({ ...a, courseOptions: allCourseOptions.filter(c => a.courseIds.includes(c.id)) }));
    return NextResponse.json({ teacher: { ...teacher, ...summary, assignments, classOptions: classOptions.filter((trade: any) => allowed.has(String(trade.id))), courseOptions } });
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
    const account = await db.collection("users").findOne({ $expr: { $eq: [{ $toLower: "$email" }, email] } });
    if (!account || account.status === "deleted" || account.status === "rejected") {
      return NextResponse.json({ error: "No active SkillTrack account uses this email. Ask the teacher to create or activate their SkillTrack account first, then assign the same email here." }, { status: 404 });
    }
    const { classOptions, levelOptions } = await catalogue(db);
    const publishedCourses = await db.collection("syllabi").find({ status: "published" }, { projection: { _id: 1, id: 1, tradeId: 1, level: 1 } }).limit(5000).toArray();
    const allowedCourseIds = new Set(publishedCourses.map((doc: any) => String(doc.id || doc._id)));
    const courseDocsById = new Map<string, any>(publishedCourses.map((doc: any): [string, any] => [String(doc.id || doc._id), doc]));
    const invalidCourses = courseIds.filter((id: string) => !allowedCourseIds.has(id));
    if (invalidCourses.length) return NextResponse.json({ error: "Select only published courses from the school catalogue." }, { status: 400 });
    const allowedClasses = new Set(classOptions.map((item: any) => String(item.id)));
    const allowedLevels = new Set(levelOptions);
    const invalidClasses = requestedClasses.filter((id: string) => !allowedClasses.has(id));
    const invalidLevels = levelsAssigned.filter((level: string) => !allowedLevels.has(level));
    if (invalidClasses.length || invalidLevels.length) return NextResponse.json({ error: "One or more selected classes or levels are no longer in the school catalogue. Refresh and select them again." }, { status: 400 });
    const existingStaff = await db.collection("staff").findOne({ email, role: "teacher" });
    const assignments: TeacherAssignment[] = normalizeAssignments(existingStaff || {});
    const incomingAssignments: TeacherAssignment[] = requestedClasses.flatMap((tradeId: string, ti: number) => levelsAssigned.map((level: string, li: number) => ({
      id: `assignment-${Date.now()}-${ti + 1}-${li + 1}`, tradeId, level,
      courseIds: courseIds.filter((id: string) => { const course: any = courseDocsById.get(id); return !course || (String(course.tradeId || "") === tradeId && String(course.level || "") === level); }),
      responsibilities: []
    })));
    for (const incoming of incomingAssignments) {
      const current = assignments.find(a => a.tradeId === incoming.tradeId && a.level === incoming.level);
      if (current) current.courseIds = [...new Set<string>([...current.courseIds, ...incoming.courseIds])];
      else assignments.push(incoming);
    }
    const summary = assignmentSummary(assignments);
    const record = {
      uid: account.uid, email, fullName, role: "teacher", ...summary, status: "active",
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
    if (!email) return NextResponse.json({ error: "Teacher email is required." }, { status: 400 });
    const db = await practicalDb();
    let staff = await db.collection("staff").findOne({ email, role: "teacher" });
    if (!staff && ["assignment-add", "assignment-update", "assignment-delete"].includes(String(body.action || ""))) {
      // Some older approved teachers are recovered from users on the directory.
      // Create their staff record on first assignment edit instead of rejecting them.
      const account = await db.collection("users").findOne({ $expr: { $eq: [{ $toLower: "$email" }, email] } });
      if (account && isTeacherRecord(account)) {
        const recoveredStaff: Record<string, any> = {
          uid: account.uid, email, fullName: account.fullName || account.name || account.displayName || "",
          role: "teacher", status: "active", classes: account.tradeId ? [String(account.tradeId)] : [],
          tradeIds: account.tradeId ? [String(account.tradeId)] : [], levels: account.level ? [String(account.level)] : [],
          courseIds: []
        };
        await db.collection("staff").updateOne({ email, role: "teacher" }, { $set: recoveredStaff, $setOnInsert: { createdAt: new Date(), createdBy: user.uid } }, { upsert: true });
        staff = await db.collection("staff").findOne({ email, role: "teacher" });
      }
    }
    if (!staff) return NextResponse.json({ error: "Teacher not found." }, { status: 404 });

    if (["assignment-add", "assignment-update", "assignment-delete"].includes(String(body.action || ""))) {
      const assignments = normalizeAssignments(staff);
      if (body.action === "assignment-delete") {
        const next = assignments.filter(a => a.id !== String(body.assignmentId || ""));
        if (next.length === assignments.length) return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
        const summary = assignmentSummary(next);
        await db.collection("staff").updateOne({ email, role: "teacher" }, { $set: { ...summary, updatedAt: new Date(), updatedBy: user.uid } });
        return NextResponse.json({ updated: true, ...summary });
      }
      const tradeId = String(body.tradeId || "").trim(), level = String(body.level || "").trim();
      const courseIds: string[] = Array.isArray(body.courseIds) ? Array.from(new Set<string>(body.courseIds.map((v: any) => String(v).trim()).filter(Boolean))) : [];
      const responsibilities: string[] = Array.isArray(body.responsibilities) ? Array.from(new Set<string>(body.responsibilities.map((v: any) => String(v).trim()).filter(Boolean))).slice(0, 30) : [];
      if (!tradeId || !level) return NextResponse.json({ error: "Select a class/trade and level." }, { status: 400 });
      const { classOptions, levelOptions } = await catalogue(db);
      if (!classOptions.some((c: any) => String(c.id) === tradeId) || !levelOptions.includes(level)) return NextResponse.json({ error: "The selected class or level is not in the school catalogue." }, { status: 400 });
      const courseDocs = await db.collection("syllabi").find({ status: "published" }, { projection: { _id: 1, id: 1, tradeId: 1, level: 1 } }).limit(5000).toArray();
      const validCourses = new Map<string, any>(courseDocs.map((c: any): [string, any] => [String(c.id || c._id), c]));
      for (const id of courseIds) {
        const course: any = validCourses.get(id);
        if (!course) return NextResponse.json({ error: "Select only published courses." }, { status: 400 });
        if (String(course.tradeId || "") !== tradeId || String(course.level || "") !== level) return NextResponse.json({ error: "Each course must match this assignment's class/trade and level." }, { status: 400 });
      }
      const assignment: TeacherAssignment = { id: body.action === "assignment-update" ? String(body.assignmentId || "") : `assignment-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`, tradeId, level, courseIds, responsibilities };
      if (body.action === "assignment-update") {
        const index = assignments.findIndex(a => a.id === assignment.id);
        if (index < 0) return NextResponse.json({ error: "Assignment not found." }, { status: 404 });
        assignments[index] = assignment;
      } else assignments.push(assignment);
      const summary = assignmentSummary(assignments);
      await db.collection("staff").updateOne({ email, role: "teacher" }, { $set: { ...summary, updatedAt: new Date(), updatedBy: user.uid } });
      return NextResponse.json({ updated: true, ...summary });
    }

    const status = body.status === "deleted" ? "deleted" : body.status === "suspended" ? "suspended" : "active";
    await db.collection("staff").updateOne({ email, role: "teacher" }, { $set: { status, updatedAt: new Date() } });
    return NextResponse.json({ updated: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update teacher";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}
