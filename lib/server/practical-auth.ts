import { createHmac, timingSafeEqual } from "node:crypto";
import { practicalDb } from "@/lib/server/practical-db";

export type PracticalUser = {
  uid: string;
  email?: string;
  role?: string;
  roles?: string[];
  admin?: boolean;
  staffAssignments?: { classes?: string[]; tradeIds?: string[]; levels?: string[]; courseIds?: string[]; assignments?: Array<{ tradeId?: string; classId?: string; level?: string; courseIds?: string[]; responsibilities?: string[] }> };
};

type SessionPayload = { uid: string; email?: string; role: string; exp: number };
function cookieValue(request: Request, name: string) {
  const pair = (request.headers.get("cookie") || "").split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  if (!pair) return "";
  try { return decodeURIComponent(pair.slice(name.length + 1)); } catch { return ""; }
}
function signPayload(payload: object) {
  const secret = process.env.PRACTICAL_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("PRACTICAL_SESSION_SECRET must contain at least 32 characters");
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("hex");
  return encoded + "." + signature;
}
function readSignedCookie(request: Request, name: string): SessionPayload | null {
  const value = cookieValue(request, name);
  const [encoded, signature] = value.split(".");
  const secret = process.env.PRACTICAL_SESSION_SECRET;
  if (!encoded || !signature || !secret || secret.length < 32) return null;
  try {
    const actual = Buffer.from(signature, "hex");
    const expected = Buffer.from(createHmac("sha256", secret).update(encoded).digest("hex"), "hex");
    if (actual.length !== expected.length || !timingSafeEqual(actual, expected)) return null;
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8")) as SessionPayload;
    if (!payload.uid || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch { return null; }
}
const cookieBase = "HttpOnly; Secure; SameSite=Lax; Path=/";
export function adminCookie(uid: string, email: string) {
  return "study_engine_admin_session=" + encodeURIComponent(signPayload({ uid, email, role: "admin", exp: Date.now() + 8 * 60 * 60 * 1000 })) + "; " + cookieBase + "; Max-Age=28800";
}
export function clearAdminCookie() {
  return "study_engine_admin_session=; " + cookieBase + "; Max-Age=0";
}
export function teacherCookie(uid: string, email?: string) {
  const lifetime = email ? 8 * 60 * 60 * 1000 : 30 * 60 * 1000;
  return "practical_teacher_session=" + encodeURIComponent(signPayload({ uid, ...(email ? { email } : {}), role: "teacher", exp: Date.now() + lifetime })) + "; " + cookieBase + "; Max-Age=" + Math.floor(lifetime / 1000);
}
export function studentCookie(uid: string, email: string) {
  return "practical_student_session=" + encodeURIComponent(signPayload({ uid, email, role: "student", exp: Date.now() + 12 * 60 * 60 * 1000 })) + "; " + cookieBase + "; Max-Age=43200";
}
export async function findActiveTeacherRecord(db: any, uid: string, email: string) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const alternatives: any[] = [];
  if (uid) alternatives.push({ uid });
  if (normalizedEmail) alternatives.push({ email: new RegExp("^" + normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i") });
  if (!alternatives.length) return null;
  return db.collection("staff").findOne({ role: /^teacher$/i, status: /^\s*(active|approved)\s*$/i, $or: alternatives });
}
export async function findTeacherAccount(db: any, uid: string, email: string) {
  const alternatives: any[] = [];
  if (uid) alternatives.push({ uid: String(uid) });
  const normalizedEmail = String(email || "").trim().toLowerCase();
  if (normalizedEmail) alternatives.push({ email: new RegExp("^" + normalizedEmail.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$", "i") });
  if (!alternatives.length) return null;
  return db.collection("users").findOne({
    $or: alternatives,
    role: /^(teacher|instructor)$/i,
    status: { $nin: ["deleted", "rejected", "suspended", "pending_approval"] }
  }, { projection: { _id: 0, uid: 1, email: 1, fullName: 1, name: 1, displayName: 1, role: 1, status: 1 } });
}
export async function findTeacherForRequest(db: any, user: PracticalUser, request: Request) {
  const session = readSignedCookie(request, "practical_teacher_session");
  const uid = String(session?.uid || user.uid || "");
  const emails = [...new Set([user.email, session?.email].map(v => String(v || "").trim().toLowerCase()).filter(Boolean))];
  const byUid = uid ? await findActiveTeacherRecord(db, uid, "") : null;
  if (byUid) return byUid;
  for (const email of emails) {
    const record = await findActiveTeacherRecord(db, "", email);
    if (record) return record;
  }
  return null;
}
export async function requirePracticalUser(request: Request): Promise<PracticalUser> {
  const db = await practicalDb();
  const adminSession = readSignedCookie(request, "study_engine_admin_session");
  if (adminSession?.role === "admin") {
    const admin = await db.collection("admin_accounts").findOne(
      { uid: adminSession.uid, email: "mugishaaimekevin@gmail.com", status: "active" },
      { projection: { _id: 0, uid: 1, email: 1, fullName: 1, role: 1, status: 1 } }
    );
    if (admin) return { uid: String(admin.uid), email: String(admin.email), role: "admin", admin: true, roles: ["admin"] };
    throw new Error("ADMIN_SESSION_INVALID");
  }
  const teacherSession = readSignedCookie(request, "practical_teacher_session");
  if (teacherSession?.role === "teacher") {
    const staff = await findActiveTeacherRecord(db, String(teacherSession.uid || ""), String(teacherSession.email || ""));
    if (staff) return {
      uid: String(staff.uid || teacherSession.uid),
      email: String(staff.email || teacherSession.email || ""),
      role: "teacher",
      staffAssignments: { classes: staff.classes || [], tradeIds: staff.tradeIds || staff.classes || [], levels: staff.levels || [], courseIds: staff.courseIds || [], assignments: Array.isArray(staff.assignments) ? staff.assignments : [] }
    };
    const account = await findTeacherAccount(db, String(teacherSession.uid || ""), String(teacherSession.email || ""));
    if (account) return { uid: String(account.uid || teacherSession.uid), email: String(account.email || teacherSession.email || ""), role: "teacher", staffAssignments: { classes: [], tradeIds: [], levels: [], courseIds: [] } };
    throw new Error("TEACHER_ACCESS_REQUIRED");
  }
  const studentSession = readSignedCookie(request, "practical_student_session");
  if (studentSession?.role === "student") {
    const account = await db.collection("users").findOne(
      { uid: studentSession.uid, role: "student", status: { $nin: ["deleted", "rejected", "suspended"] } },
      { projection: { _id: 0, uid: 1, email: 1, role: 1 } }
    );
    if (account) return { uid: String(account.uid), email: String(account.email || studentSession.email || ""), role: "student" };
  }
  throw new Error("AUTH_REQUIRED");
}
export function isTeacher(user: PracticalUser, request?: Request) {
  const role = String(user.role || "").toLowerCase();
  return user.admin === true || role === "admin" || role === "teacher" || role === "instructor" ||
    (request ? readSignedCookie(request, "practical_teacher_session")?.uid === user.uid : false);
}
export function isPrimaryAdmin(user: PracticalUser) {
  return String(user.email || "").trim().toLowerCase() === "mugishaaimekevin@gmail.com" || user.admin === true || (user.roles || []).includes("admin");
}
export function canAccessTeacherAssignment(user: PracticalUser, trade: string, level: string) {
  const assignment = user.staffAssignments;
  if (!assignment) return true;
  if (Array.isArray(assignment.assignments) && assignment.assignments.length) {
    return assignment.assignments.some((item: any) => String(item.tradeId || item.classId || "") === trade && String(item.level || "") === level);
  }
  return Array.isArray(assignment.classes) && assignment.classes.includes(trade) &&
    Array.isArray(assignment.levels) && assignment.levels.includes(level);
}
