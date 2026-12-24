import { NextResponse } from "next/server";
import { randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import { practicalDb } from "@/lib/server/practical-db";
import { adminCookie, clearAdminCookie } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";
const ADMIN_EMAIL = "mugishaaimekevin@gmail.com";
function hashPassword(password: string) {
  const salt = randomBytes(16).toString("hex");
  return "scrypt$" + salt + "$" + scryptSync(password, salt, 64).toString("hex");
}
function verifyPassword(password: string, stored: string) {
  if (!stored.startsWith("scrypt$")) return false;
  const [, salt, hash] = stored.split("$");
  if (!salt || !hash) return false;
  const actual = scryptSync(password, salt, 64);
  const expected = Buffer.from(hash, "hex");
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
function safeEqual(a: string, b: string) {
  const left = Buffer.from(a), right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}
export async function POST(request: Request) {
  try {
    const body = await request.json();
    const action = String(body.action || "login");
    if (action === "logout") {
      const response = NextResponse.json({ success: true });
      response.headers.append("Set-Cookie", clearAdminCookie());
      return response;
    }
    const email = String(body.email || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (email !== ADMIN_EMAIL || !password) return NextResponse.json({ error: "Invalid administrator email or password." }, { status: 401 });
    const db = await practicalDb();
    const admins = db.collection("admin_accounts");
    let account: any = await admins.findOne({ email: ADMIN_EMAIL, status: "active" });
    if (!account) {
      // Migrate an existing Atlas user record, if this administrator already
      // has a SkillTrack password hash in the users collection.
      const legacy = await db.collection("users").findOne(
        { email: ADMIN_EMAIL },
        { projection: { _id: 0, uid: 1, email: 1, fullName: 1, role: 1, status: 1, passwordHash: 1 } }
      );
      if (legacy && verifyPassword(password, String(legacy.passwordHash || "")) &&
          !["deleted", "rejected", "suspended"].includes(String(legacy.status || "").toLowerCase())) {
        const migrated = {
          uid: String(legacy.uid || "admin-" + randomBytes(16).toString("hex")),
          email: ADMIN_EMAIL,
          fullName: legacy.fullName || "Mugisha Aime Kevin",
          role: "admin",
          status: "active",
          passwordHash: String(legacy.passwordHash),
          createdAt: new Date(),
          updatedAt: new Date()
        };
        await admins.updateOne({ email: ADMIN_EMAIL }, { $setOnInsert: migrated }, { upsert: true });
        account = await admins.findOne({ email: ADMIN_EMAIL, status: "active" });
      }
    }
    if (!account) {
      const bootstrapPassword = String(process.env.ADMIN_BOOTSTRAP_PASSWORD || "");
      if (!bootstrapPassword) return NextResponse.json({
        error: "Atlas administrator setup is required. Add ADMIN_BOOTSTRAP_PASSWORD in Render Environment, deploy, then sign in once with that password. It will be stored as a secure password hash in MongoDB Atlas."
      }, { status: 503 });
      if (!safeEqual(password, bootstrapPassword)) return NextResponse.json({ error: "Invalid administrator email or password." }, { status: 401 });
      account = {
        uid: "admin-" + randomBytes(16).toString("hex"),
        email: ADMIN_EMAIL,
        fullName: "Mugisha Aime Kevin",
        role: "admin",
        status: "active",
        passwordHash: hashPassword(password),
        createdAt: new Date(),
        updatedAt: new Date()
      };
      await admins.updateOne({ email: ADMIN_EMAIL }, { $setOnInsert: account }, { upsert: true });
      account = await admins.findOne({ email: ADMIN_EMAIL, status: "active" });
      if (!account) return NextResponse.json({ error: "Atlas administrator account could not be initialized. Check the admin_accounts collection permissions." }, { status: 503 });
    } else if (!verifyPassword(password, String(account.passwordHash || ""))) {
      return NextResponse.json({ error: "Invalid administrator email or password." }, { status: 401 });
    }
    const response = NextResponse.json({
      success: true,
      admin: { uid: String(account.uid), email: ADMIN_EMAIL, fullName: account.fullName || "Mugisha Aime Kevin", role: "teacher", status: "approved" }
    }, { headers: { "Cache-Control": "no-store" } });
    response.headers.append("Set-Cookie", adminCookie(String(account.uid), ADMIN_EMAIL));
    return response;
  } catch (error) {
    console.error("[admin-auth]", error);
    return NextResponse.json({ error: "MongoDB Atlas administrator authentication is unavailable." }, { status: 503 });
  }
}
