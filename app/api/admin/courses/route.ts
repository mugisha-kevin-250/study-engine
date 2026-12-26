import { NextResponse } from "next/server";
import { practicalDb } from "@/lib/server/practical-db";
import { isPrimaryAdmin, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const text = (value: unknown) => String(value ?? "").trim();
const escapeRegex = (value: string) => value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

async function authorize(request: Request) {
  const user = await requirePracticalUser(request);
  if (!isPrimaryAdmin(user)) throw new Error("ADMIN_REQUIRED");
  return user;
}

export async function GET(request: Request) {
  try {
    await authorize(request);
    const db = await practicalDb();
    const [courses, trades, levels, users] = await Promise.all([
      db.collection("syllabi").find({}, { projection: { _id: 0, id: 1, title: 1, courseCode: 1, description: 1, tradeId: 1, level: 1, status: 1, createdAt: 1, updatedAt: 1 } }).sort({ updatedAt: -1 }).limit(2000).toArray(),
      db.collection("academic_trades").find({}, { projection: { _id: 0, id: 1, name: 1, levels: 1 } }).sort({ name: 1 }).toArray(),
      db.collection("academic_levels").find({}, { projection: { _id: 0, id: 1, name: 1, level: 1 } }).toArray().catch(() => []),
      db.collection("users").find({ level: { $exists: true, $ne: "" } }, { projection: { _id: 0, level: 1 } }).toArray()
    ]);
    const levelSet = new Set<string>();
    for (const item of levels) levelSet.add(text(item.name || item.level || item.id));
    for (const trade of trades) for (const level of Array.isArray(trade.levels) ? trade.levels : []) levelSet.add(text(level));
    for (const user of users) levelSet.add(text(user.level));
    return NextResponse.json({
      courses,
      trades: trades.map((trade: any) => ({ id: text(trade.id), name: text(trade.name), levels: Array.isArray(trade.levels) ? trade.levels.map(text).filter(Boolean) : [] })),
      levels: [...levelSet].filter(Boolean).sort()
    }, { headers: { "Cache-Control": "no-store" } });
  } catch (error: any) {
    const status = error?.message === "ADMIN_REQUIRED" ? 403 : error?.message === "AUTH_REQUIRED" ? 401 : 500;
    return NextResponse.json({ error: status === 403 ? "Only the primary administrator can manage courses." : status === 401 ? "Administrator sign-in required." : "Unable to load courses." }, { status });
  }
}

export async function POST(request: Request) {
  try {
    const user = await authorize(request);
    const body = await request.json();
    const title = text(body.title);
    const courseCode = text(body.courseCode).toUpperCase().replace(/\\s+/g, "-");
    const tradeId = text(body.tradeId);
    const level = text(body.level);
    const description = text(body.description);
    if (!title || !courseCode || !tradeId || !level) {
      return NextResponse.json({ error: "Course title, course code, trade and level are required." }, { status: 400 });
    }
    if (title.length > 160 || courseCode.length > 40 || description.length > 1200) {
      return NextResponse.json({ error: "Please shorten the course title, code or description." }, { status: 400 });
    }
    const db = await practicalDb();
    const trade = await db.collection("academic_trades").findOne({ id: tradeId }, { projection: { _id: 0, id: 1, name: 1, levels: 1 } });
    if (!trade) return NextResponse.json({ error: "Select a valid trade from the academic trade catalogue." }, { status: 400 });
    const allowedLevels = Array.isArray(trade.levels) ? trade.levels.map(text) : [];
    if (allowedLevels.length && !allowedLevels.includes(level)) {
      return NextResponse.json({ error: "The selected level is not available for this trade." }, { status: 400 });
    }
    const duplicate = await db.collection("syllabi").findOne({ courseCode: { $regex: "^" + escapeRegex(courseCode) + "$", $options: "i" } }, { projection: { _id: 1 } });
    if (duplicate) return NextResponse.json({ error: "That course code already exists. Choose a unique course code." }, { status: 409 });
    const now = new Date().toISOString();
    const course = {
      id: `course-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      title, courseCode, description, tradeId, tradeName: text(trade.name), level,
      department: text(body.department) || text(trade.name),
      instructor: text(user.email),
      status: "published",
      learningOutcomes: [],
      createdAt: now, updatedAt: now,
      createdBy: text(user.uid), createdByEmail: text(user.email)
    };
    await db.collection("syllabi").insertOne(course);
    const { _id, ...result } = course as any;
    return NextResponse.json({ course: result, message: "Course created and made available in Teacher Management for assignment." }, { status: 201, headers: { "Cache-Control": "no-store" } });
  } catch (error: any) {
    const status = error?.message === "ADMIN_REQUIRED" ? 403 : error?.message === "AUTH_REQUIRED" ? 401 : 500;
    return NextResponse.json({ error: status === 403 ? "Only the primary administrator can create courses." : status === 401 ? "Administrator sign-in required." : "Unable to create course. Please try again." }, { status });
  }
}
