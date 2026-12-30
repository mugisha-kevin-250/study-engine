import { NextResponse } from "next/server";
import { generateWithPracticalGemini } from "@/lib/server/practical-gemini";
import { isTeacher, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!isTeacher(user, request)) return NextResponse.json({ error: "TEACHER_REQUIRED" }, { status: 403 });
    const { result, model, provider } = await generateWithPracticalGemini('Return exactly this JSON object and nothing else: {"status":"ok","purpose":"TVET practical assessment"}',{ responseMimeType: "application/json", temperature: 0.1 });
    const raw = result.response.text();
    const parsed = JSON.parse(raw);
    if (parsed.status !== "ok" || parsed.purpose !== "TVET practical assessment") {
      throw new Error("Study Engine AI returned output that did not pass the expected JSON validation.");
    }
    return NextResponse.json({ ok: true, provider: provider || "Study Engine AI", model, test: "text-and-JSON", message: "The collaborative Study Engine AI provider chain returned valid JSON." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Study Engine AI connection test failed";
    console.error("[practical-gemini-test] failed", { message });
    const status = message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_REQUIRED" ? 403 : 502;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
