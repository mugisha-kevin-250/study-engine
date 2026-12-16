import { NextResponse } from "next/server";
import { scryptSync, timingSafeEqual } from "node:crypto";
import { practicalDb } from "@/lib/server/practical-db";
import { studentCookie } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const attempts = new Map<string, { count: number; resetAt: number }>();
function clientKey(request: Request) {
  return (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
}
function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
}
function verifyPassword(password: string, stored: string) {
  if (!stored.startsWith("scrypt$")) return stored === password;
  const [, salt, hash] = stored.split("$");
  if (!salt || !hash) return false;
  try {
    const actual = scryptSync(password, salt, 64);
    const expected = Buffer.from(hash, "hex");
    return actual.length === expected.length && timingSafeEqual(actual, expected);
  } catch { return false; }
}

export async function GET() {
  return NextResponse.json({
    name: "Study Engine PC Monitor",
    platform: "windows",
    supported: true,
    login: "student-account",
    recording: "consent-based",
  }, { headers: { "Cache-Control": "no-store" } });
}

export async function POST(request: Request) {
  try {
    const body = await request.json();
    if (body.action !== "login") return fail("Unsupported desktop action.", 400);

    const ip = clientKey(request);
    const now = Date.now();
    const previous = attempts.get(ip);
    if (previous && previous.resetAt > now && previous.count >= 8) {
      return fail("Too many sign-in attempts. Wait 15 minutes and try again.", 429);
    }
    if (!previous || previous.resetAt <= now) attempts.set(ip, { count: 1, resetAt: now + 15 * 60 * 1000 });
    else attempts.set(ip, { count: previous.count + 1, resetAt: previous.resetAt });

    const identifier = String(body.identifier || "").trim().toLowerCase();
    const password = String(body.password || "");
    if (!identifier || !password || identifier.length > 254 || password.length > 256) {
      return fail("Enter your Study Engine username/email and password.", 400);
    }

    const collection = (await practicalDb()).collection("users");
    const student = await collection.findOne({
      $or: [{ username: identifier }, { email: identifier }],
      role: "student",
      status: { $ne: "deleted" },
    });
    if (!student || !verifyPassword(password, String(student.passwordHash || ""))) {
      return fail("Account not found or password incorrect.", 401);
    }
    if (student.status === "pending_approval") {
      return fail("Your registration is awaiting teacher approval.", 403);
    }
    if (student.status !== "approved") {
      return fail("This student account is not approved for examinations.", 403);
    }

    attempts.delete(ip);
    return NextResponse.json({
      authenticated: true,
      student: {
        uid: String(student.uid),
        fullName: String(student.fullName || student.username || "Student"),
        username: String(student.username || ""),
        email: String(student.email || ""),
      },
    }, {
      headers: {
        "Cache-Control": "no-store",
        "Set-Cookie": studentCookie(String(student.uid), String(student.email || "")),
      },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Desktop sign-in failed.";
    console.error("[practical-desktop] sign-in failed", message);
    return fail(message.includes("not configured") ? message : "Unable to sign in. Check the connection and try again.", 503);
  }
}
