import { createHmac, timingSafeEqual } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";
import type { DecodedIdToken } from "firebase-admin/auth";
import { practicalDb } from "@/lib/server/practical-db";

function ensureAdminApp() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured");
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
}
export function adminAuth() { ensureAdminApp(); return getAuth(); }
export function adminDb() { ensureAdminApp(); return getFirestore(); }
export type PracticalUser = DecodedIdToken & { role?: string; roles?: string[] };

function cookieValue(request: Request, name: string) {
  const pair = (request.headers.get("cookie") || "").split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : "";
}
function signPayload(payload: object) {
  const secret = process.env.PRACTICAL_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("PRACTICAL_SESSION_SECRET must contain at least 32 characters");
  const encoded = Buffer.from(JSON.stringify(payload)).toString("base64url");
  const signature = createHmac("sha256", secret).update(encoded).digest("hex");
  return encoded + "." + signature;
}
function readSignedCookie(request: Request, name: string): { uid: string; email?: string; role: string; exp: number } | null {
  const value = cookieValue(request, name), [encoded, signature] = value.split(".");
  const secret = process.env.PRACTICAL_SESSION_SECRET;
  if (!encoded || !signature || !secret || secret.length < 32) return null;
  const expected = createHmac("sha256", secret).update(encoded).digest("hex");
  try {
    if (!timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex"))) return null;
    const payload = JSON.parse(Buffer.from(encoded, "base64url").toString("utf8"));
    if (!payload.uid || !payload.exp || payload.exp < Date.now()) return null;
    return payload;
  } catch { return null; }
}
export async function findActiveTeacherRecord(db: any, uid: string, email: string) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const escapedEmail = normalizedEmail.replaceAll(".", "\\.").replaceAll("+", "\\+");
  const emailPattern = normalizedEmail ? new RegExp("^" + escapedEmail + "$", "i") : null;
  const alternatives: any[] = [];
  if (uid) alternatives.push({ uid });
  if (emailPattern) alternatives.push({ email: emailPattern });
  if (!alternatives.length) return null;
  return db.collection("staff").findOne({ role: /^teacher$/i, status: /^\s*(active|approved)\s*$/i, $or: alternatives });
}
export async function findTeacherAccount(db: any, uid: string, email: string) {
  const normalizedEmail = String(email || "").trim().toLowerCase();
  const escapedEmail = normalizedEmail.replace(/[.*+?^\${}()|[\]\\]/g, "\\export async function findTeacherForRequest(db: any, user: PracticalUser, request: Request) {");
  const identity: any[] = [];
  if (uid) identity.push({ uid: String(uid) });
  if (normalizedEmail) identity.push({ email: new RegExp("^" + escapedEmail + "$", "i") });
  if (!identity.length) return null;
  return db.collection("users").findOne({
    $or: identity,
    role: /^(teacher|instructor)$/i,
    status: { $nin: ["deleted", "rejected", "suspended", "pending_approval"] }
  }, { projection: { _id: 0, uid: 1, email: 1, fullName: 1, name: 1, displayName: 1, role: 1, status: 1 } });
}
export async function findTeacherForRequest(db: any, user: PracticalUser, request: Request) {
  const session = readSignedCookie(request, "practical_teacher_session");
  const sessionUid = String(session?.uid || "");
  const userUid = String(user.uid || "");
  const candidateEmails = [
    String(user.email || ""),
    String(session?.email || "")
  ].map(value => value.trim().toLowerCase()).filter(Boolean);

  // Old teacher cookies may contain only a UID. Recover the email from the
  // corresponding account record before attempting the staff assignment lookup.
  for (const uid of [...new Set([userUid, sessionUid].filter(Boolean))]) {
    const byUid = await findActiveTeacherRecord(db, uid, "");
    if (byUid) return byUid;
    const account = await db.collection("users").findOne(
      { uid },
      { projection: { email: 1, _id: 0 } }
    );
    if (account?.email) candidateEmails.push(String(account.email).trim().toLowerCase());
  }

  for (const email of [...new Set(candidateEmails)]) {
    const escaped = email.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    const staff = await db.collection("staff").findOne({
      role: /^teacher$/i,
      status: /^\s*(active|approved)\s*$/i,
      email: new RegExp("^" + escaped + "$", "i")
    });
    if (staff) return staff;
  }
  return null;
}
export async function requirePracticalUser(request: Request): Promise<PracticalUser> {
  // The teacher login endpoint issues this signed Mongo-backed cookie after
  // verifying the account password. Resolve it before any Firebase bearer
  // token: browsers can retain an older student/admin token which otherwise
  // masks the valid teacher session and makes /api/staff report no profile.
  const signedTeacherSession = readSignedCookie(request, "practical_teacher_session");
  if (signedTeacherSession?.role === "teacher") {
    const db = await practicalDb();
    const sessionUid = String(signedTeacherSession.uid || "");
    const sessionEmail = String(signedTeacherSession.email || "").trim().toLowerCase();
    const staff = await findActiveTeacherRecord(db, sessionUid, sessionEmail);
    if (staff) {
      return {
        uid: String(staff.uid || sessionUid),
        email: String(staff.email || sessionEmail),
        role: "teacher",
        staffAssignments: {
          classes: staff.classes || [],
          tradeIds: staff.tradeIds || staff.classes || [],
          levels: staff.levels || [],
          courseIds: staff.courseIds || []
        }
      } as unknown as PracticalUser;
    }
    const account = await findTeacherAccount(db, sessionUid, sessionEmail);
    if (account) {
      return {
        uid: String(account.uid || sessionUid),
        email: String(account.email || sessionEmail),
        role: "teacher",
        staffAssignments: { classes: [], tradeIds: [], levels: [], courseIds: [] }
      } as unknown as PracticalUser;
    }
    throw new Error("TEACHER_ACCESS_REQUIRED");
  }

  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (token) {
    try {
      const decoded = await adminAuth().verifyIdToken(token) as PracticalUser;
      // Enrich staff tokens from MongoDB so newly assigned teachers receive
      // scoped teacher permissions without granting administrator access.
      if (String(decoded.email || "").trim().toLowerCase() !== "mugishaaimekevin@gmail.com" && !decoded.admin && !(decoded.roles || []).includes("admin")) {
        try {
          const db = await practicalDb();
          let staff = await findActiveTeacherRecord(db, decoded.uid, String(decoded.email || ""));
          // The browser may hold a valid Firebase token for the original account
          // while the teacher portal session was issued from the Mongo staff UID.
          // Resolve that signed teacher session before treating the user as unassigned.
          if (!staff) {
            const session = readSignedCookie(request, "practical_teacher_session");
            if (session?.role === "teacher") {
              staff = await findActiveTeacherRecord(db, String(session.uid || ""), String(session.email || decoded.email || ""));
            }
          }
          if (staff) return { ...decoded, uid: String(staff.uid || decoded.uid), email: String(staff.email || decoded.email || ""), role: "teacher", staffAssignments: { classes: staff.classes || [], tradeIds: staff.tradeIds || [], levels: staff.levels || [], courseIds: staff.courseIds || [] } } as unknown as PracticalUser;
          const teacherAccount = await findTeacherAccount(db, decoded.uid, String(decoded.email || ""));
          if (teacherAccount) return { ...decoded, uid: String(teacherAccount.uid || decoded.uid), email: String(teacherAccount.email || decoded.email || ""), role: "teacher", staffAssignments: { classes: [], tradeIds: [], levels: [], courseIds: [] } } as unknown as PracticalUser;
        } catch (staffLookupError) {
          console.warn("[auth] staff assignment lookup unavailable", staffLookupError);
        }
      }
      return decoded;
    } catch (tokenError) {
      // A stale Firebase token must not block a student who already has a
      // valid, signed Mongo-backed practical-session cookie.
      const teacherSession = readSignedCookie(request, "practical_teacher_session");
      if (teacherSession?.role === "teacher") {
        const staff = await findActiveTeacherRecord(await practicalDb(), teacherSession.uid, String(teacherSession.email || ""));
        if (staff) return { uid: staff.uid, email: staff.email || teacherSession.email || "", role: "teacher", staffAssignments: { classes: staff.classes || [], tradeIds: staff.tradeIds || [], levels: staff.levels || [], courseIds: staff.courseIds || [] } } as unknown as PracticalUser;
      }
      const session = readSignedCookie(request, "practical_student_session");
      if (session?.role === "student") return { uid: session.uid, email: session.email || "", role: "student" } as unknown as PracticalUser;
      throw tokenError;
    }
  }
  const teacherSession = readSignedCookie(request, "practical_teacher_session");
  if (teacherSession?.role === "teacher") {
    const db = await practicalDb();
    const staff = await findActiveTeacherRecord(db, String(teacherSession.uid || ""), String(teacherSession.email || ""));
    if (staff) {
      return { uid: String(staff.uid || teacherSession.uid), email: String(staff.email || teacherSession.email || ""), role: "teacher", staffAssignments: { classes: staff.classes || [], tradeIds: staff.tradeIds || [], levels: staff.levels || [], courseIds: staff.courseIds || [] } } as unknown as PracticalUser;
    }
    // A teacher account is allowed into the workspace before class/course
    // assignments exist. The signed cookie is issued only after password login;
    // verify the matching MongoDB account is still an active teacher.
    const email = String(teacherSession.email || "").trim().toLowerCase();
    const account = await db.collection("users").findOne({
      uid: String(teacherSession.uid || ""),
      role: /^teacher$/i,
      status: { $nin: ["deleted", "rejected", "suspended", "pending_approval"] }
    }, { projection: { _id: 0, uid: 1, email: 1, role: 1, status: 1 } }) ||
      (email ? await db.collection("users").findOne({
        email, role: /^teacher$/i,
        status: { $nin: ["deleted", "rejected", "suspended", "pending_approval"] }
      }, { projection: { _id: 0, uid: 1, email: 1, role: 1, status: 1 } }) : null);
    if (account) return { uid: String(account.uid || teacherSession.uid), email: String(account.email || email), role: "teacher", staffAssignments: { classes: [], tradeIds: [], levels: [], courseIds: [] } } as unknown as PracticalUser;
    const studentSession = readSignedCookie(request, "practical_student_session");
    if (studentSession?.role === "student") return { uid: studentSession.uid, email: studentSession.email || "", role: "student" } as unknown as PracticalUser;
    throw new Error("TEACHER_ACCESS_REQUIRED");
  }
  const session = readSignedCookie(request, "practical_student_session");
  if (!session || session.role !== "student") throw new Error("AUTH_REQUIRED");
  return { uid: session.uid, email: session.email || "", role: "student" } as unknown as PracticalUser;
}
export function isTeacher(user: PracticalUser, request?: Request) {
  const roles = [user.role, ...(user.roles || [])].filter(Boolean).map(value => String(value).toLowerCase());
  // The existing SkillTrack administrator signs in through Firebase email/password.
  // Firebase tokens do not necessarily carry a custom "teacher" role claim.
  const email = String(user.email || "").trim().toLowerCase();
  if (email === "mugishaaimekevin@gmail.com") return true;
  if (user.admin === true || roles.some(role => ["admin", "teacher", "instructor"].includes(role))) return true;
  if (!request) return false;
  const session = readSignedCookie(request, "practical_teacher_session");
  return Boolean(session && session.uid === user.uid && session.role === "teacher");
}
const cookieOptions = "HttpOnly; Secure; SameSite=Strict; Path=/api";
export function teacherCookie(uid: string, email?: string) {
  const lifetime = email ? 8 * 60 * 60 * 1000 : 30 * 60 * 1000;
  const path = email ? "/" : "/api";
  const sameSite = email ? "Lax" : "Strict";
  return "practical_teacher_session=" + encodeURIComponent(signPayload({ uid, ...(email ? { email } : {}), role: "teacher", exp: Date.now() + lifetime })) + "; HttpOnly; Secure; SameSite=" + sameSite + "; Path=" + path + "; Max-Age=" + Math.floor(lifetime / 1000);
}
export function studentCookie(uid: string, email: string) {
  return "practical_student_session=" + encodeURIComponent(signPayload({ uid, email, role: "student", exp: Date.now() + 12 * 60 * 60 * 1000 })) + "; " + cookieOptions + "; Max-Age=43200";
}

export function canAccessTeacherAssignment(user: PracticalUser, trade: string, level: string): boolean {
  const assignment = (user as any).staffAssignments;
  if (!assignment) return true; // Preserve existing administrator and legacy instructor accounts.
  return Array.isArray(assignment.classes) && assignment.classes.includes(trade) &&
    Array.isArray(assignment.levels) && assignment.levels.includes(level);
}

export function isPrimaryAdmin(user: PracticalUser): boolean {
  return String(user.email || "").trim().toLowerCase() === "mugishaaimekevin@gmail.com" ||
    user.admin === true || (user.roles || []).includes("admin");
}
