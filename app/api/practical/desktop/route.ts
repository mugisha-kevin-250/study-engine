import { NextResponse } from "next/server";
import { adminDb, studentCookie } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const attempts = new Map<string, { count: number; resetAt: number }>();
function clientKey(request: Request) {
  return (request.headers.get("x-forwarded-for") || "unknown").split(",")[0].trim();
}
function fail(message: string, status: number) {
  return NextResponse.json({ error: message }, { status, headers: { "Cache-Control": "no-store" } });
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

    const users = adminDb().collection("users");
    const field = identifier.includes("@") ? "email" : "username";
    const snapshot = await users.where(field, "==", identifier).limit(1).get();
    if (snapshot.empty) return fail("Account not found or password incorrect.", 401);

    const profile = snapshot.docs[0].data();
    if (String(profile.passwordHash || "") !== password) {
      return fail("Account not found or password incorrect.", 401);
    }
    if (profile.status === "pending_approval") {
      return fail("Your registration is awaiting teacher approval.", 403);
    }
    if (profile.status !== "approved") {
      return fail("This student account is not approved for examinations.", 403);
    }
    if (String(profile.role || "student").toLowerCase() !== "student") {
      return fail("Use a student account to start a practical examination.", 403);
    }

    attempts.delete(ip);
    const response = NextResponse.json({
      authenticated: true,
      student: {
        uid: snapshot.docs[0].id,
        fullName: String(profile.fullName || profile.username || "Student"),
        username: String(profile.username || ""),
        email: String(profile.email || ""),
      },
    }, { headers: { "Cache-Control": "no-store" } });
    response.headers.set("Set-Cookie", studentCookie(snapshot.docs[0].id, String(profile.email || "")));
    return response;
  } catch (error) {
    const message = error instanceof Error ? error.message : "Desktop sign-in failed.";
    console.error("[practical-desktop] sign-in failed", message);
    return fail(message.includes("not configured") ? message : "Unable to sign in. Check the connection and try again.", 503);
  }
}
