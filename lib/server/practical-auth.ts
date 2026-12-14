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
export function isTeacher(user: PracticalUser) {
  const roles = [user.role, ...(user.roles || [])].filter(Boolean).map(value => String(value).toLowerCase());
  return user.admin === true || roles.some(role => ["admin", "teacher", "instructor"].includes(role));
}
