import { NextResponse } from "next/server";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { practicalDb } from "@/lib/server/practical-db";
import { isTeacher, isPrimaryAdmin, requirePracticalUser, studentCookie, teacherCookie } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Student = {
  uid: string; fullName: string; email: string; username: string; tradeId: string;
  level: string; role: "student" | "teacher"; status: string; passwordHash: string;
  createdAt: string; unfocusedCount?: number; suspensionReason?: string; suspendedUntil?: string; suspendedAt?: string;
  recoveryCode?: string; recoveryCodeExpiresAt?: number; resetRequested?: boolean;
  resetRequestedAt?: string;
};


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


function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return "scrypt$" + salt + "$" + scryptSync(password, salt, 64).toString("hex");
}
function verifyPassword(password: string, stored: string) {
  if (!stored.startsWith("scrypt$")) return stored === password; // migrate legacy records at next successful login
  const [, salt, hash] = stored.split("$");
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
function publicStudent(student: Student) {
  const { passwordHash, recoveryCode, recoveryCodeExpiresAt, ...safe } = student;
  return safe;
}

async function teacherStudentScope(user: any, db: any): Promise<any> {
  if (isPrimaryAdmin(user)) return { role: "student" };
  const assignments = user.staffAssignments || {};
  const assignedIds = [...new Set([...(assignments.classes || []), ...(assignments.tradeIds || [])].map((v: unknown) => String(v).trim()).filter(Boolean))];
  const assignedLevels = [...new Set((assignments.levels || []).map((v: unknown) => String(v).trim()).filter(Boolean))];
  if (!assignedIds.length || !assignedLevels.length) return { uid: "__no_assigned_students__", role: "student" };
  const trades = await db.collection("academic_trades").find({ id: { $in: assignedIds } }, { projection: { _id: 0, id: 1, name: 1 } }).toArray();
  const allowedTradeValues = [...new Set([...assignedIds, ...trades.map((t: any) => String(t.name || "").trim()).filter(Boolean)])];
  return { role: "student", tradeId: { $in: allowedTradeValues }, level: { $in: assignedLevels } };
}

async function assignedStudentFilter(user: any, db: any, uid: string): Promise<any> {
  const scope = await teacherStudentScope(user, db);
  return { ...scope, uid };
}
const DEFAULT_SUSPENSION_POLICY = { maxStrikes: 10, durationHours: 24 };
async function getSuspensionPolicy(db: any) {
  const saved = await db.collection("system_settings").findOne({ key: "student_suspension_policy" });
  return {
    maxStrikes: Math.min(50, Math.max(1, Number(saved?.maxStrikes) || DEFAULT_SUSPENSION_POLICY.maxStrikes)),
    durationHours: Math.min(720, Math.max(1, Number(saved?.durationHours) || DEFAULT_SUSPENSION_POLICY.durationHours)),
  };
}

function errorResponse(error: unknown) {
  const message = error instanceof Error ? error.message : "Unexpected server error";
  const status = message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_REQUIRED" ? 403 :
    /Mongo|MONGODB_URI|TLS|SSL|ECONN|timeout|topology/i.test(message) ? 503 : 400;
  console.error("[students-api]", message);
  return NextResponse.json({ error: status === 503 ? "MongoDB is temporarily unavailable." : message }, { status });
}

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const collection = (await practicalDb()).collection<Student>("users");
    if (isPrimaryAdmin(user)) {
      const [pendingTeachers, users] = await Promise.all([
        collection.find({ role: "teacher", status: "pending_approval" }, { projection: { passwordHash: 0, recoveryCode: 0, recoveryCodeExpiresAt: 0, _id: 0 } }).sort({ createdAt: -1 }).limit(500).toArray(),
        // Include every non-deleted student status, especially rejected/suspended
        // accounts, so the administrator can review and restore them.
        collection.find({ role: "student", status: { $ne: "deleted" } }, { projection: { passwordHash: 0, recoveryCode: 0, recoveryCodeExpiresAt: 0, _id: 0 } }).sort({ createdAt: -1 }).limit(2000).toArray(),
      ]);
      const suspensionPolicy = await getSuspensionPolicy(await practicalDb());
      return NextResponse.json({ users: users.map(publicStudent), pendingTeachers, suspensionPolicy }, { headers: { "Cache-Control": "no-store" } });
    }
    if (!isTeacher(user, request)) {
      const uid = new URL(request.url).searchParams.get("uid") || user.uid;
      if (uid !== user.uid) throw new Error("TEACHER_REQUIRED");
      const student = await collection.findOne({ uid: user.uid, role: "student", status: { $ne: "deleted" } });
      return NextResponse.json({ user: student ? publicStudent(student) : null }, { headers: { "Cache-Control": "no-store" } });
    }
    const staffFilter: any = await teacherStudentScope(user, await practicalDb());
    staffFilter.status = { $ne: "deleted" };
    const users = await collection.find(staffFilter)
      .sort({ createdAt: -1 }).limit(2000).toArray();
    const requestedUid = new URL(request.url).searchParams.get("uid");
    if (requestedUid) {
      const selected = users.find(student => student.uid === requestedUid);
      return NextResponse.json({ user: selected ? publicStudent(selected) : null }, { headers: { "Cache-Control": "no-store" } });
    }
    const suspensionPolicy = await getSuspensionPolicy(await practicalDb());
    return NextResponse.json({ users: users.map(publicStudent), suspensionPolicy }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = String(body.action || "");
    const collection = (await practicalDb()).collection<Student>("users");

    if (action === "update-suspension-policy") {
      const user = await requirePracticalUser(request);
      if (!isTeacher(user, request)) throw new Error("TEACHER_REQUIRED");
      const maxStrikes = Number(body.maxStrikes);
      const durationHours = Number(body.durationHours);
      if (!Number.isInteger(maxStrikes) || maxStrikes < 1 || maxStrikes > 50 ||
          !Number.isInteger(durationHours) || durationHours < 1 || durationHours > 720) {
        return NextResponse.json({ error: "Choose 1–50 strikes and a suspension duration of 1–720 hours." }, { status: 400 });
      }
      const database = await practicalDb();
      const policy = { maxStrikes, durationHours, updatedAt: new Date().toISOString(), updatedBy: user.uid };
      await database.collection("system_settings").updateOne(
        { key: "student_suspension_policy" },
        { $set: { key: "student_suspension_policy", ...policy } },
        { upsert: true }
      );
      return NextResponse.json({ success: true, policy });
    }

    if (action === "reinstate-student") {
      const user = await requirePracticalUser(request);
      if (!isTeacher(user, request)) throw new Error("TEACHER_REQUIRED");
      const uid = String(body.uid || "").trim();
      if (!uid) return NextResponse.json({ error: "Student ID is required." }, { status: 400 });
      const database = await practicalDb();
      const targetFilter = await assignedStudentFilter(user, database, uid);
      const result = await collection.updateOne(targetFilter as any, {
        $set: { status: "approved", unfocusedCount: 0, suspensionReason: "", updatedAt: new Date().toISOString() },
        $unset: { suspendedUntil: "", suspendedAt: "" }
      });
      if (!result.matchedCount) return NextResponse.json({ error: "Student not found in your assigned classes." }, { status: 404 });
      void database.collection("activity_logs").insertOne({
        userId: uid, userName: "", action: "STUDENT_MANUALLY_REINSTATED",
        details: "Teacher restored the student's account and reset focus strikes.",
        createdAt: new Date().toISOString()
      }).catch((error: unknown) => console.warn("[students-api] reinstatement audit log failed:", error));
      return NextResponse.json({ success: true });
    }

    if (action === "record-unfocused" || action === "suspend-self") {
      const user = await requirePracticalUser(request);
      const uid = String(body.uid || "").trim();
      if (user.role !== "student" || uid !== user.uid) throw new Error("AUTH_REQUIRED");
      const database = await practicalDb();
      const policy = await getSuspensionPolicy(database);
      const reason = action === "suspend-self"
        ? String(body.reason || "Account suspended after the active-learning focus timeout.")
        : "Account suspended after reaching the configured focus-strike limit.";
      if (action === "suspend-self") {
        const suspendedUntil = new Date(Date.now() + policy.durationHours * 60 * 60 * 1000).toISOString();
        await collection.updateOne({ uid, role: "student" }, { $set: { status: "rejected", suspensionReason: reason, suspendedAt: new Date().toISOString(), suspendedUntil, updatedAt: new Date().toISOString() } });
        return NextResponse.json({ success: true, suspended: true, suspendedUntil });
      }
      const result = await collection.findOneAndUpdate(
        { uid, role: "student", status: { $in: ["approved", "active"] } },
        { $inc: { unfocusedCount: 1 }, $set: { updatedAt: new Date().toISOString() } },
        { returnDocument: "after" }
      );
      const updated = result;
      if (!updated) return NextResponse.json({ error: "Active student account not found." }, { status: 404 });
      const count = Number(updated.unfocusedCount || 0);
      const suspended = count >= policy.maxStrikes;
      const suspendedUntil = suspended ? new Date(Date.now() + policy.durationHours * 60 * 60 * 1000).toISOString() : "";
      if (suspended) await collection.updateOne({ uid, role: "student" }, { $set: { status: "rejected", suspensionReason: reason, suspendedAt: new Date().toISOString(), suspendedUntil, updatedAt: new Date().toISOString() } });
      void database.collection("activity_logs").insertOne({
        userId: uid, userName: updated.fullName || "Student",
        userEmail: updated.email || updated.username || "", userLevel: updated.level || "",
        action: suspended ? "STUDENT_FOCUS_SUSPENDED" : "STUDENT_FOCUS_STRIKE",
        details: suspended
          ? "Student reached " + count + "/" + policy.maxStrikes + " focus strikes and was suspended until " + suspendedUntil + "."
          : "Student switched away from the active study tab. Focus strike " + count + "/" + policy.maxStrikes + ".",
        unfocusedCount: count, maxStrikes: policy.maxStrikes, suspendedUntil,
        tradeId: updated.tradeId || "", createdAt: new Date().toISOString()
      }).catch(error => console.warn("[students-api] focus audit log failed:", error));
      return NextResponse.json({ success: true, suspended, unfocusedCount: count, maxStrikes: policy.maxStrikes, suspendedUntil: suspended ? suspendedUntil : null });
    }

    if (action === "username-check") {
      const username = String(body.username || "").trim().toLowerCase();
      const exists = await collection.findOne({ username }, { projection: { _id: 1 } });
      return NextResponse.json({ available: !exists, message: exists ? "Username is already taken." : "Username is available!" });
    }

    if (action === "teacher-reset-code" || action === "clear-reset") {
      const user = await requirePracticalUser(request);
      if (!isTeacher(user, request)) throw new Error("TEACHER_REQUIRED");
      const uid = String(body.uid || "").trim();
      if (!uid) return NextResponse.json({ error: "Student ID is required." }, { status: 400 });
      const database = await practicalDb();
      const targetFilter: any = await assignedStudentFilter(user, database, uid);
      if (action === "clear-reset") {
        const result = await collection.updateOne(targetFilter as any, { $unset: { recoveryCode: "", recoveryCodeExpiresAt: "", resetRequestedAt: "" }, $set: { resetRequested: false } });
        if (!result.matchedCount) return NextResponse.json({ error: "Student account not found." }, { status: 404 });
        return NextResponse.json({ success: true });
      }
      const code = String(randomBytes(4).readUInt32BE(0) % 900000 + 100000);
      const expiresAt = Date.now() + 30 * 60 * 1000;
      const result = await collection.updateOne(targetFilter as any, { $set: { recoveryCode: code, recoveryCodeExpiresAt: expiresAt, resetRequested: true, resetRequestedAt: new Date().toISOString() } });
      if (!result.matchedCount) return NextResponse.json({ error: "Student account not found." }, { status: 404 });
      return NextResponse.json({ success: true, code });
    }

    if (action === "request-password-reset") {
      const identifier = String(body.identifier || "").trim().toLowerCase();
      if (!identifier) return NextResponse.json({ error: "Enter your username or email." }, { status: 400 });
      const account = await collection.findOne({ $or: [{ username: identifier }, { email: identifier }], role: "student", status: { $ne: "deleted" } });
      if (!account) return NextResponse.json({ error: "No active account found matching that username or email." }, { status: 404 });
      const code = String(randomBytes(4).readUInt32BE(0) % 900000 + 100000);
      const expiresAt = Date.now() + 30 * 60 * 1000;
      await collection.updateOne({ uid: account.uid }, { $set: { recoveryCode: code, recoveryCodeExpiresAt: expiresAt, resetRequested: true, resetRequestedAt: new Date().toISOString() } });
      void practicalDb().then(database => database.collection("activity_logs").insertOne({
        userId: account.uid, userName: account.fullName, userEmail: account.email || account.username,
        userLevel: account.level, action: "PASSWORD_RESET_REQUESTED",
        details: "Password recovery code generated (valid 30 minutes).", createdAt: new Date().toISOString()
      })).catch(error => console.warn("[students-api] password recovery audit log failed:", error));
      return NextResponse.json({ success: true, message: "Recovery code generated. Give the code to your instructor if assistance is required.", recoveryCode: code }, { headers: { "Cache-Control": "no-store" } });
    }

    if (action === "reset-password") {
      const identifier = String(body.identifier || "").trim().toLowerCase();
      const code = String(body.recoveryCode || "").trim();
      const newPassword = String(body.newPassword || "");
      if (!identifier || !code || newPassword.length < 6) return NextResponse.json({ error: "Enter your account, recovery code and a password of at least 6 characters." }, { status: 400 });
      const account = await collection.findOne({ $or: [{ username: identifier }, { email: identifier }], role: "student", status: { $ne: "deleted" } });
      if (!account) return NextResponse.json({ error: "Account not found." }, { status: 404 });
      const valid = account.recoveryCode === code && Number(account.recoveryCodeExpiresAt || 0) >= Date.now();
      if (!valid) return NextResponse.json({ error: "Invalid or expired recovery code. Request a new one." }, { status: 400 });
      await collection.updateOne({ uid: account.uid }, { $set: { passwordHash: hashPassword(newPassword), updatedAt: new Date().toISOString(), resetRequested: false }, $unset: { recoveryCode: "", recoveryCodeExpiresAt: "", resetRequestedAt: "" } });
      void practicalDb().then(database => database.collection("activity_logs").insertOne({
        userId: account.uid, userName: account.fullName, userEmail: account.email || account.username,
        userLevel: account.level, action: "PASSWORD_RESET_COMPLETED",
        details: "Password successfully updated using a recovery code.", createdAt: new Date().toISOString()
      })).catch(error => console.warn("[students-api] password reset audit log failed:", error));
      return NextResponse.json({ success: true, message: "Password reset successful. You can now sign in." }, { headers: { "Cache-Control": "no-store" } });
    }

    if (action === "register") {
      const fullName = String(body.fullName || "").trim();
      const email = String(body.email || "").trim().toLowerCase();
      const username = String(body.username || "").trim().toLowerCase();
      const tradeId = String(body.tradeId || "").trim();
      const level = String(body.level || "");
      const password = String(body.password || "");
      const accountType = body.accountType === "teacher" ? "teacher" : "student";
      if (!fullName || !username || !tradeId || password.length < 6 || (accountType === "teacher" && !email)) return NextResponse.json({ error: accountType === "teacher" ? "Teachers must provide a valid email address and complete all required fields." : "Please complete all required fields." }, { status: 400 });
      if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return NextResponse.json({ error: "Enter a valid email address." }, { status: 400 });
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) return NextResponse.json({ error: "Username must be 3–32 characters and use letters, numbers, dots, dashes or underscores." }, { status: 400 });
      if (!["Level 3", "Level 4", "Level 5"].includes(level)) return NextResponse.json({ error: "Choose a valid student level." }, { status: 400 });
      const duplicate = await collection.findOne({ $or: [{ username }, ...(email ? [{ email }] : [])] });
      if (duplicate) return NextResponse.json({ error: duplicate.username === username ? "Username is already taken." : "An account with this email already exists." }, { status: 409 });
      const student: any = { uid: (accountType === "teacher" ? "teacher-" : "student-") + randomBytes(16).toString("hex"), fullName, email, username, tradeId, level, role: accountType, status: "pending_approval", passwordHash: hashPassword(password), createdAt: new Date().toISOString(), unfocusedCount: 0, suspensionReason: "" };
      await collection.insertOne(student);
      // The user record is the critical write. Audit logging runs in the background
      // so a slow secondary write cannot hold the registration form open.
      void practicalDb().then(database => database.collection("activity_logs").insertOne({
        userId: student.uid, userName: fullName, userEmail: email || username + " (No Email)",
        userLevel: level, action: accountType === "teacher" ? "TEACHER_REGISTER" : "STUDENT_REGISTER",
        details: "Registered " + accountType + " account requested level " + level + " (Pending Approval)",
        createdAt: new Date().toISOString()
      })).catch(error => console.warn("[students-api] registration audit log failed:", error));
      return NextResponse.json({ success: true, user: publicStudent(student) }, {
        status: 201,
        headers: { "Cache-Control": "no-store" }
      });
    }

    if (action === "login") {
      const identifier = String(body.identifier || "").trim().toLowerCase();
      const password = String(body.password || "");
      const accountType = body.accountType === "teacher" ? "teacher" : "student";
      const account = await collection.findOne({ $or: [{ username: identifier }, { email: identifier }] });
      if (!account || !verifyPassword(password, account.passwordHash || "")) return NextResponse.json({ error: "Incorrect username/email or password." }, { status: 401 });
      // An administrator can assign an existing SkillTrack account as a teacher
      // in the staff collection without changing the original users.role field.
      // Resolve the active staff assignment by email as well as UID for teacher login.
      const staff = accountType === "teacher"
        ? await (await practicalDb()).collection("staff").findOne({
            role: "teacher", status: "active",
            $or: [
              { uid: String(account.uid || "") },
              ...(account.email ? [{ email: new RegExp("^" + String(account.email).trim().toLowerCase().replaceAll(".", "\\.").replaceAll("+", "\\+") + "$", "i") }] : [])
            ]
          })
        : null;
      const teacherAccount = accountType === "teacher" && String(account.role || "").toLowerCase() === "teacher" &&
        !["deleted", "rejected", "suspended", "pending_approval"].includes(String(account.status || "").toLowerCase());
      if (accountType === "teacher" && /^(pending_approval|pending|pending approval|awaiting_approval)$/i.test(String(account.status || ""))) return NextResponse.json({ error: "Your teacher registration is awaiting administrator approval." }, { status: 403 });
      if (accountType === "teacher" && !staff && !teacherAccount) return NextResponse.json({ error: "No active teacher account was found for this email. Ask the administrator to approve your teacher account." }, { status: 403 });
      if (accountType === "student" && (account.role === "teacher" || await (await practicalDb()).collection("staff").findOne({ role: "teacher", status: "active", email: String(account.email || "").trim().toLowerCase() }))) return NextResponse.json({ error: "This account is assigned as a teacher. Please use Teacher Login." }, { status: 403 });

      if (!staff && account.status === "pending_approval") return NextResponse.json({ error: "Your registration is pending approval by your teacher." }, { status: 403 });
      if (account.status === "rejected" && account.suspendedUntil && new Date(account.suspendedUntil).getTime() <= Date.now()) {
        await collection.updateOne({ uid: account.uid, status: "rejected" }, {
          $set: { status: "approved", unfocusedCount: 0, suspensionReason: "", updatedAt: new Date().toISOString() },
          $unset: { suspendedUntil: "", suspendedAt: "" }
        });
        account.status = "approved";
        account.unfocusedCount = 0;
        account.suspensionReason = "";
        delete account.suspendedUntil;
      }
      if (account.status === "rejected" || account.status === "suspended" || account.status === "deleted") {
        const until = account.suspendedUntil ? " Suspension ends: " + new Date(account.suspendedUntil).toLocaleString() + "." : "";
        return NextResponse.json({ error: (account.suspensionReason || "Your account is not active. Contact your teacher.") + until, suspendedUntil: account.suspendedUntil || null }, { status: 403 });
      }
      if (!String(account.passwordHash || "").startsWith("scrypt$")) await collection.updateOne({ uid: account.uid }, { $set: { passwordHash: hashPassword(password) } });
      const isTeacherLogin = Boolean(staff || teacherAccount);
      const teacherEmail = String(staff?.email || account.email || (identifier.includes("@") ? identifier : "")).trim().toLowerCase();
      const teacherUid = String(staff?.uid || account.uid || "");
      const response = NextResponse.json({
        success: true,
        user: isTeacherLogin ? {
          ...publicStudent(account), role: "teacher",
          classes: staff?.classes || staff?.tradeIds || [],
          tradeIds: staff?.tradeIds || staff?.classes || [],
          levels: staff?.levels || [],
          courseIds: staff?.courseIds || [],
          staffAssignments: { classes: staff?.classes || [], tradeIds: staff?.tradeIds || staff?.classes || [], levels: staff?.levels || [], courseIds: staff?.courseIds || [] }
        } : publicStudent(account),
        teacher: isTeacherLogin
      });
      if (isTeacherLogin) response.headers.append("Set-Cookie", teacherCookie(teacherUid, teacherEmail));
      else response.headers.append("Set-Cookie", studentCookie(account.uid, account.email || ""));
      return response;
    }

    return NextResponse.json({ error: "Unsupported student action." }, { status: 400 });
  } catch (error) { return errorResponse(error); }
}

export async function PATCH(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!isTeacher(user, request)) throw new Error("TEACHER_REQUIRED");
    const body = await request.json();
    if (body.action === "teacher-application") {
      if (!isPrimaryAdmin(user)) return NextResponse.json({ error: "ADMIN_REQUIRED" }, { status: 403 });
      const uid = String(body.uid || "").trim();
      const decision = body.decision === "approve" ? "approve" : body.decision === "reject" ? "reject" : "";
      if (!uid || !decision) return NextResponse.json({ error: "Choose approve or reject." }, { status: 400 });
      const database = await practicalDb();
      const applicant = await database.collection("users").findOne({
        uid,
        $and: [
          { $or: [
            { role: /^(teacher|instructor)$/i },
            { roles: { $in: ["teacher", "instructor"] } },
            { accountType: /^(teacher|instructor)$/i },
            { userType: /^(teacher|instructor)$/i },
            { isTeacher: true }
          ] },
          { $or: [
            { status: /^(pending_approval|pending|pending approval|awaiting_approval)$/i },
            { status: { $exists: false } }
          ] }
        ]
      });
      if (!applicant) return NextResponse.json({ error: "Pending teacher application not found." }, { status: 404 });
      if (decision === "reject") {
        await database.collection("users").updateOne({ uid }, { $set: { status: "rejected", rejectionReason: "Teacher registration was not approved by the administrator.", updatedAt: new Date().toISOString() } });
        return NextResponse.json({ success: true, decision });
      }
      const tradeId = String(applicant.tradeId || "").trim();
      const level = String(applicant.level || "").trim();
      if (!tradeId || !level) return NextResponse.json({ error: "Applicant is missing the requested trade or level. Reject and ask them to register again, or assign them manually." }, { status: 400 });
      const { classOptions, levelOptions } = await catalogue(database);
      if (!classOptions.some((item: any) => String(item.id) === tradeId) || !levelOptions.includes(level)) return NextResponse.json({ error: "The applicant's selected trade or level is no longer available. Update the school catalogue first." }, { status: 400 });
      const email = String(applicant.email || "").trim().toLowerCase();
      await database.collection("staff").updateOne(
        { role: "teacher", $or: [{ uid }, { email }] },
        { $set: { uid, email, fullName: applicant.fullName, role: "teacher", classes: [tradeId], tradeIds: [tradeId], levels: [level], status: "active", updatedAt: new Date(), updatedBy: user.uid }, $setOnInsert: { createdAt: new Date(), createdBy: user.uid } },
        { upsert: true }
      );
      await database.collection("users").updateOne({ uid }, { $set: { role: "teacher", status: "active", approvedAt: new Date().toISOString(), approvedBy: user.uid, updatedAt: new Date().toISOString() } });
      return NextResponse.json({ success: true, decision });
    }
    const uid = String(body.uid || "").trim();
    const status = String(body.status || "");
    if (!uid || !["approved", "rejected", "pending_approval"].includes(status)) return NextResponse.json({ error: "Invalid student update." }, { status: 400 });
    const update: Record<string, unknown> = { status, updatedAt: new Date().toISOString() };
    if (status === "approved") { update.unfocusedCount = 0; update.suspensionReason = ""; }
    if (body.unfocusedCount !== undefined) update.unfocusedCount = Math.max(0, Number(body.unfocusedCount) || 0);
    if (body.suspensionReason !== undefined) update.suspensionReason = String(body.suspensionReason);
    const database = await practicalDb();
    const targetFilter = await assignedStudentFilter(user, database, uid);
    const result = await database.collection<Student>("users").updateOne(targetFilter as any, { $set: update });
    if (!result.matchedCount) return NextResponse.json({ error: "Student account not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) { return errorResponse(error); }
}


export async function DELETE(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!isTeacher(user, request)) throw new Error("TEACHER_REQUIRED");
    const body = await request.json();
    const uid = String(body.uid || "").trim();
    if (!uid) return NextResponse.json({ error: "Student ID is required." }, { status: 400 });
    const database = await practicalDb();
    const targetFilter = await assignedStudentFilter(user, database, uid);
    const result = await database.collection<Student>("users").updateOne(
      targetFilter as any,
      { $set: { status: "deleted", deletedAt: new Date().toISOString() } }
    );
    if (!result.matchedCount) return NextResponse.json({ error: "Student account not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) { return errorResponse(error); }
}
