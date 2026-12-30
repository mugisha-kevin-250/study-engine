import { NextResponse } from "next/server";
import { practicalGeminiModelName } from "@/lib/server/practical-gemini";
import { practicalDb } from "@/lib/server/practical-db";
import { isTeacher, isPrimaryAdmin, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!isTeacher(user, request)) return NextResponse.json({ error: "TEACHER_REQUIRED" }, { status: 403 });
    // System configuration and infrastructure health are administrator-only.
    if (!isPrimaryAdmin(user)) return NextResponse.json({ adminDiagnostics: false }, { headers: { "Cache-Control": "no-store" } });
    let database = { configured: Boolean(process.env.MONGODB_URI), connected: false, databaseName: process.env.MONGODB_DATABASE || "study_engine", error: "" };
    try {
      const db = await practicalDb();
      await db.command({ ping: 1 });
      database.connected = true;
    } catch (dbError) {
      database.error = dbError instanceof Error ? dbError.message : "Unknown MongoDB connection error";
      console.error("[practical-workspace] MongoDB health check failed", database.error);
    }
    return NextResponse.json({
      adminDiagnostics: true,
      studyEngineAI: {
        configured: Boolean(process.env.GEMINI_API_KEY || process.env.GROQ_API_KEY || process.env.OPENROUTER_API_KEY || (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN) || process.env.OPENAI_API_KEY),
        videoConfigured: Boolean(process.env.GEMINI_API_KEY),
        model: "Collaborative multi-provider routing",
        primaryModel: practicalGeminiModelName(),
        provider: "Study Engine AI",
        providers: [
          ...(process.env.GEMINI_API_KEY ? ["Gemini"] : []),
          ...(process.env.GROQ_API_KEY ? ["Groq"] : []),
          ...(process.env.OPENROUTER_API_KEY ? ["OpenRouter"] : []),
          ...(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN ? ["Cloudflare Workers AI"] : []),
          ...(process.env.OPENAI_API_KEY ? ["OpenAI"] : []),
        ],
      },
      storage: { ...database, provider: "MongoDB Atlas + GridFS" },
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Unable to read workspace status";
    return NextResponse.json({ error: message }, { status: message === "AUTH_REQUIRED" ? 401 : 500 });
  }
}

export async function POST() {
  return NextResponse.json({
    error: "Teacher demonstration video uploads have been retired. Enter written AI marking instructions directly in the practical assessment form."
  }, { status: 410 });
}
