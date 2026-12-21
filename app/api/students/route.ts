import { NextResponse } from "next/server";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { practicalDb } from "@/lib/server/practical-db";
import { isTeacher, isPrimaryAdmin, requirePracticalUser, studentCookie, teacherCookie } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type Student = {
  uid: string; fullName: string; email: string; username: string; tradeId: string;
  level: string; role: "student"; status: string; passwordHash: string;
  createdAt: string; unfocusedCount?: number; suspensionReason?: string;
  recoveryCode?: string; recoveryCodeExpiresAt?: number; resetRequested?: boolean;
  resetRequestedAt?: string;
};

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
    if (!isTeacher(user, request)) {
      const uid = new URL(request.url).searchParams.get("uid") || user.uid;
      if (uid !== user.uid) throw new Error("TEACHER_REQUIRED");
      const student = await collection.findOne({ uid: user.uid, role: "student", status: { $ne: "deleted" } });
      return NextResponse.json({ user: student ? publicStudent(student) : null }, { headers: { "Cache-Control": "no-store" } });
    }
    const assignments = (user as any).staffAssignments;
    const staffFilter: any = isPrimaryAdmin(user)
      ? { role: "student", status: { $ne: "deleted" } }
      : { role: "student", status: { $ne: "deleted" }, tradeId: { $in: [...(assignments?.classes || []), ...(assignments?.tradeIds || [])] }, level: { $in: assignments?.levels || [] } };
    const users = await collection.find(staffFilter)
      .sort({ createdAt: -1 }).limit(2000).toArray();
    const requestedUid = new URL(request.url).searchParams.get("uid");
    if (requestedUid) {
      const selected = users.find(student => student.uid === requestedUid);
      return NextResponse.json({ user: selected ? publicStudent(selected) : null }, { headers: { "Cache-Control": "no-store" } });
    }
    return NextResponse.json({ users: users.map(publicStudent) }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return errorResponse(error); }
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = String(body.action || "");
    const collection = (await practicalDb()).collection<Student>("users");

    if (action === "record-unfocused" || action === "suspend-self") {
      const user = await requirePracticalUser(request);
      const uid = String(body.uid || "").trim();
      if (user.role !== "student" || uid !== user.uid) throw new Error("AUTH_REQUIRED");
      const reason = action === "suspend-self"
        ? String(body.reason || "Account suspended after the active-learning focus timeout.")
        : "Account suspended after reaching the maximum number of focus violations.";
      if (action === "suspend-self") {
        await collection.updateOne({ uid, role: "student" }, { $set: { status: "rejected", suspensionReason: reason, updatedAt: new Date().toISOString() } });
        return NextResponse.json({ success: true, suspended: true });
      }
      const result = await collection.findOneAndUpdate(
        { uid, role: "student" },
        { $inc: { unfocusedCount: 1 }, $set: { updatedAt: new Date().toISOString() } },
        { returnDocument: "after" }
      );
      const updated = result;
      if (!updated) return NextResponse.json({ error: "Student account not found." }, { status: 404 });
      const count = Number(updated.unfocusedCount || 0);
      const suspended = count >= 10;
      if (suspended) await collection.updateOne({ uid, role: "student" }, { $set: { status: "rejected", suspensionReason: reason, updatedAt: new Date().toISOString() } });
      return NextResponse.json({ success: true, suspended, unfocusedCount: count });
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
      const assignments = (user as any).staffAssignments;
      const targetFilter: any = isPrimaryAdmin(user) ? { uid, role: "student" } : { uid, role: "student", tradeId: { $in: [...(assignments?.classes || []), ...(assignments?.tradeIds || [])] }, level: { $in: assignments?.levels || [] } };
      if (action === "clear-reset") {
        const result = await collection.updateOne(targetFilter, { $unset: { recoveryCode: "", recoveryCodeExpiresAt: "", resetRequestedAt: "" }, $set: { resetRequested: false } });
        if (!result.matchedCount) return NextResponse.json({ error: "Student account not found." }, { status: 404 });
        return NextResponse.json({ success: true });
      }
      const code = String(randomBytes(4).readUInt32BE(0) % 900000 + 100000);
      const expiresAt = Date.now() + 30 * 60 * 1000;
      const result = await collection.updateOne(targetFilter, { $set: { recoveryCode: code, recoveryCodeExpiresAt: expiresAt, resetRequested: true, resetRequestedAt: new Date().toISOString() } });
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
      if (!fullName || !username || !tradeId || password.length < 6) return NextResponse.json({ error: "Please complete all required fields." }, { status: 400 });
      if (!/^[a-z0-9._-]{3,32}$/.test(username)) return NextResponse.json({ error: "Username must be 3–32 characters and use letters, numbers, dots, dashes or underscores." }, { status: 400 });
      if (!["Level 3", "Level 4", "Level 5"].includes(level)) return NextResponse.json({ error: "Choose a valid student level." }, { status: 400 });
      const duplicate = await collection.findOne({ $or: [{ username }, ...(email ? [{ email }] : [])] });
      if (duplicate) return NextResponse.json({ error: duplicate.username === username ? "Username is already taken." : "An account with this email already exists." }, { status: 409 });
      const student: Student = { uid: "student-" + randomBytes(16).toString("hex"), fullName, email, username, tradeId, level, role: "student", status: "pending_approval", passwordHash: hashPassword(password), createdAt: new Date().toISOString(), unfocusedCount: 0, suspensionReason: "" };
      await collection.insertOne(student);
      // The user record is the critical write. Audit logging runs in the background
      // so a slow secondary write cannot hold the registration form open.
      void practicalDb().then(database => database.collection("activity_logs").insertOne({
        userId: student.uid, userName: fullName, userEmail: email || username + " (No Email)",
        userLevel: level, action: "STUDENT_REGISTER",
        details: "Registered account requested level " + level + " (Pending Approval)",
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
      const account = await collection.findOne({ $or: [{ username: identifier }, { email: identifier }] });
      if (!account || !verifyPassword(password, account.passwordHash || "")) return NextResponse.json({ error: "Incorrect username/email or password." }, { status: 401 });
      const staff = await (await practicalDb()).collection("staff").findOne({ uid: account.uid, email: String(account.email || "").toLowerCase(), role: "teacher", status: "active" });
      if (!staff && account.status === "pending_approval") return NextResponse.json({ error: "Your registration is pending approval by your teacher." }, { status: 403 });
      if (account.status === "rejected" || account.status === "deleted") return NextResponse.json({ error: account.suspensionReason || "Your account is not active. Contact your teacher." }, { status: 403 });
      if (!String(account.passwordHash || "").startsWith("scrypt$")) await collection.updateOne({ uid: account.uid }, { $set: { passwordHash: hashPassword(password) } });
      const response = NextResponse.json({ success: true, user: staff ? { ...publicStudent(account), role: "teacher" } : publicStudent(account), teacher: Boolean(staff) });
      if (staff) response.headers.append("Set-Cookie", teacherCookie(account.uid, account.email || ""));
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
    const uid = String(body.uid || "").trim();
    const status = String(body.status || "");
    if (!uid || !["approved", "rejected", "pending_approval"].includes(status)) return NextResponse.json({ error: "Invalid student update." }, { status: 400 });
    const update: Record<string, unknown> = { status, updatedAt: new Date().toISOString() };
    if (status === "approved") { update.unfocusedCount = 0; update.suspensionReason = ""; }
    if (body.unfocusedCount !== undefined) update.unfocusedCount = Math.max(0, Number(body.unfocusedCount) || 0);
    if (body.suspensionReason !== undefined) update.suspensionReason = String(body.suspensionReason);
    const result = await (await practicalDb()).collection<Student>("users").updateOne({ uid, role: "student" }, { $set: update });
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
    const result = await (await practicalDb()).collection<Student>("users").updateOne(
      { uid, role: "student" },
      { $set: { status: "deleted", deletedAt: new Date().toISOString() } }
    );
    if (!result.matchedCount) return NextResponse.json({ error: "Student account not found." }, { status: 404 });
    return NextResponse.json({ success: true });
  } catch (error) { return errorResponse(error); }
}
