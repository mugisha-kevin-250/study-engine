import { NextResponse } from "next/server";
import { practicalDb } from "@/lib/server/practical-db";
import { requirePracticalUser, adminAuth, adminDb } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const ADMIN_EMAIL = "mugishaaimekevin@gmail.com";
const levels = new Set(["Level 3", "Level 4", "Level 5"]);
const admin = (user: any) => String(user.email || "").toLowerCase() === ADMIN_EMAIL || user.admin === true || (user.roles || []).includes("admin");

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    const db = await practicalDb();
    if (admin(user)) {
      const teachers = await db.collection("staff").find({ role: "teacher", status: { $ne: "deleted" } }).sort({ createdAt: -1 }).limit(500).toArray();
      const trades = await db.collection("academic_trades").find({}, { projection: { _id: 0, id: 1, name: 1 } }).toArray();
      const names = new Map(trades.map((trade: any) => [trade.id, trade.name]));
      const enrichedTeachers = teachers.map((item: any) => ({ ...item, classNames: (item.classes || []).map((id: string) => names.get(id) || id) }));
      const classes = [...new Set(teachers.flatMap((item: any) => item.classes || []))];
      const assignedLevels = [...new Set(teachers.flatMap((item: any) => item.levels || []))];
      return NextResponse.json({ teachers: enrichedTeachers, classes, classOptions: trades, levels: assignedLevels });
    }
    const teacher = await db.collection("staff").findOne({ uid: user.uid, role: "teacher", status: "active" });
    if (!teacher) return NextResponse.json({ error: "TEACHER_ACCESS_REQUIRED" }, { status: 403 });
    const trades = await db.collection("academic_trades").find({ id: { $in: teacher.classes || [] } }, { projection: { _id: 0, id: 1, name: 1 } }).toArray();
    return NextResponse.json({ teacher: { ...teacher, classOptions: trades } });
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
    let uid = String(body.uid || "").trim();
    const temporaryPassword = String(body.temporaryPassword || "");
    const requestedClasses = Array.isArray(body.classes) ? body.classes.map((v: unknown) => String(v).trim()).filter(Boolean).slice(0, 50) : [];
    const levelsAssigned = Array.isArray(body.levels) ? body.levels.map((v: unknown) => String(v)).filter((v: string) => levels.has(v)) : [];
    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || !fullName || !requestedClasses.length || !levelsAssigned.length) {
      return NextResponse.json({ error: "Provide teacher name, valid email, at least one existing class/trade and level." }, { status: 400 });
    }
    const db = await practicalDb();
    const trades = await db.collection("academic_trades").find({ $or: [{ id: { $in: requestedClasses } }, { name: { $in: requestedClasses } }] }).toArray();
    const classes = [...new Set(trades.map((trade: any) => String(trade.id)))];
    const matchedInputs = new Set(trades.flatMap((trade: any) => [String(trade.id), String(trade.name)]));
    const missingClasses = requestedClasses.filter((value: string) => !matchedInputs.has(value));
    if (missingClasses.length) return NextResponse.json({ error: "One or more assigned classes were not found. Use the exact class/trade names from the academic trade list." }, { status: 400 });
    if (!uid) {
      const auth = adminAuth();
      try {
        uid = (await auth.getUserByEmail(email)).uid;
      } catch (error: any) {
        if (error?.code !== "auth/user-not-found") throw error;
        if (temporaryPassword.length < 10) return NextResponse.json({ error: "For a new teacher account, enter a temporary password of at least 10 characters." }, { status: 400 });
        uid = (await auth.createUser({ email, password: temporaryPassword, displayName: fullName, emailVerified: false, disabled: false })).uid;
      }
    }
    let tradeIds = classes.filter(value => value.startsWith("trade-"));
    try {
      const tradesSnapshot = await adminDb().collection("trades").get();
      const assignedNames = new Set(classes.map(value => value.toLowerCase()));
      tradeIds = [...new Set([...tradeIds, ...tradesSnapshot.docs.filter(item => assignedNames.has(String(item.data().name || "").toLowerCase())).map(item => item.id)])];
    } catch (error) { console.warn("[staff] could not resolve trade IDs; keeping configured class values", error); }
    const record = { uid, email, fullName, role: "teacher", classes, tradeIds, levels: [...new Set(levelsAssigned)], status: "active", updatedAt: new Date() };
    await db.collection("staff").updateOne({ email }, { $set: record, $setOnInsert: { createdAt: new Date(), createdBy: user.uid } }, { upsert: true });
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
    const status = body.status === "deleted" ? "deleted" : body.status === "suspended" ? "suspended" : "active";
    if (!email) return NextResponse.json({ error: "Teacher email is required." }, { status: 400 });
    const result = await (await practicalDb()).collection("staff").updateOne({ email, role: "teacher" }, { $set: { status, updatedAt: new Date() } });
    if (!result.matchedCount) return NextResponse.json({ error: "Teacher not found." }, { status: 404 });
    return NextResponse.json({ updated: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to update teacher";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}
