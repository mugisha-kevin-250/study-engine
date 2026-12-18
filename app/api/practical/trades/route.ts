import { NextResponse } from "next/server";
import { practicalDb } from "@/lib/server/practical-db";
import { isTeacher, isPrimaryAdmin, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

async function authorize(request: Request) {
  const user = await requirePracticalUser(request);
  if (!isTeacher(user, request)) throw new Error("TEACHER_REQUIRED");
  return user;
}

function failure(error: unknown) {
  const message = error instanceof Error ? error.message : "Unexpected error";
  const status = message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_REQUIRED" ? 403 :
    /MONGODB_URI|Mongo|TLS|SSL|ECONN|ETIMEDOUT|server selection|topology|connection/i.test(message) ? 503 : 400;
  console.error("[academic-trades-api]", message);
  return NextResponse.json({ error: status === 503 ? "The MongoDB database is unavailable. Check the Render MONGODB_URI and Atlas Network Access settings. " + message : message }, { status });
}

export async function GET() {
  try {
    const db = await practicalDb();
    // Only expose the public course-catalogue fields; never return internal ownership metadata.
    const trades = await db.collection("academic_trades").find({}, {
      projection: { _id: 0, id: 1, name: 1, description: 1, levels: 1, createdAt: 1 }
    }).sort({ createdAt: -1 }).limit(500).toArray();
    return NextResponse.json({ trades }, { headers: { "Cache-Control": "no-store" } });
  } catch (error) { return failure(error); }
}

export async function POST(request: Request) {
  try {
    const user = await authorize(request);
    if (!isPrimaryAdmin(user)) return NextResponse.json({ error: "ADMIN_REQUIRED" }, { status: 403 });
    const body = await request.json();
    const action = String(body.action || "");
    const collection = (await practicalDb()).collection("academic_trades");

    if (action === "create") {
      const name = String(body.name || "").trim().replace(/\s+/g, " ");
      const description = String(body.description || "").trim();
      if (!name) return NextResponse.json({ error: "Trade name is required." }, { status: 400 });
      if (name.length > 120 || description.length > 1000) return NextResponse.json({ error: "Trade name or description is too long." }, { status: 400 });
      const duplicate = await collection.findOne({ nameKey: name.toLocaleLowerCase() });
      if (duplicate) return NextResponse.json({ error: "A trade with this name already exists." }, { status: 409 });
      const trade = { id: `trade-${crypto.randomUUID()}`, name, nameKey: name.toLocaleLowerCase(), description, levels: ["Level 3", "Level 4", "Level 5"], createdBy: user.uid, createdAt: new Date(), updatedAt: new Date() };
      await collection.insertOne(trade);
      return NextResponse.json({ trade }, { status: 201 });
    }

    if (action === "delete") {
      const id = String(body.id || "").trim();
      if (!id) return NextResponse.json({ error: "Trade ID is required." }, { status: 400 });
      const result = await collection.deleteOne({ id });
      if (!result.deletedCount) return NextResponse.json({ error: "Trade was not found. Refresh the list and try again." }, { status: 404 });
      return NextResponse.json({ deleted: true, id });
    }

    return NextResponse.json({ error: "Unsupported trade action." }, { status: 400 });
  } catch (error) { return failure(error); }
}
