import { createHmac, timingSafeEqual } from "node:crypto";
import { cert, getApps, initializeApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import type { DecodedIdToken } from "firebase-admin/auth";

function adminAuth() {
  if (!getApps().length) {
    const raw = process.env.FIREBASE_SERVICE_ACCOUNT_JSON;
    if (!raw) throw new Error("FIREBASE_SERVICE_ACCOUNT_JSON is not configured");
    initializeApp({ credential: cert(JSON.parse(raw)) });
  }
  return getAuth();
}
export type PracticalUser = DecodedIdToken & { role?: string; roles?: string[] };
export async function requirePracticalUser(request: Request): Promise<PracticalUser> {
  const header = request.headers.get("authorization") || "";
  const token = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!token) throw new Error("AUTH_REQUIRED");
  return await adminAuth().verifyIdToken(token) as PracticalUser;
}
function cookieValue(request: Request, name: string) {
  const pair = (request.headers.get("cookie") || "").split(";").map(v => v.trim()).find(v => v.startsWith(name + "="));
  return pair ? decodeURIComponent(pair.slice(name.length + 1)) : "";
}
export function isTeacher(user: PracticalUser, request?: Request) {
  const roles = [user.role, ...(user.roles || [])].filter(Boolean).map(value => String(value).toLowerCase());
  if (user.admin === true || roles.some(role => ["admin", "teacher", "instructor"].includes(role))) return true;
  if (!request) return false;
  const secret = process.env.PRACTICAL_SESSION_SECRET;
  if (!secret) return false;
  const [uid, expiresRaw, signature] = cookieValue(request, "practical_teacher_session").split(".");
  const expires = Number(expiresRaw);
  if (!uid || uid !== user.uid || !Number.isFinite(expires) || expires < Date.now() || !signature) return false;
  const expected = createHmac("sha256", secret).update(uid + "." + expiresRaw).digest("hex");
  try { return timingSafeEqual(Buffer.from(signature, "hex"), Buffer.from(expected, "hex")); } catch { return false; }
}
export function teacherCookie(uid: string) {
  const secret = process.env.PRACTICAL_SESSION_SECRET;
  if (!secret) throw new Error("PRACTICAL_SESSION_SECRET is not configured");
  const expires = String(Date.now() + 30 * 60 * 1000);
  const signature = createHmac("sha256", secret).update(uid + "." + expires).digest("hex");
  return `practical_teacher_session=${uid}.${expires}.${signature}; HttpOnly; Secure; SameSite=Strict; Path=/api/practical; Max-Age=1800`;
}
