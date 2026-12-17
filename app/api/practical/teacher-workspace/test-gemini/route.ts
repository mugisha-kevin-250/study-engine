import { NextResponse } from "next/server";
import { practicalGeminiModelName } from "@/lib/server/practical-gemini";
import { GoogleGenerativeAI } from "@google/generative-ai";
import { isTeacher, requirePracticalUser } from "@/lib/server/practical-auth";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  try {
    const user = await requirePracticalUser(request);
    if (!isTeacher(user, request)) return NextResponse.json({ error: "TEACHER_REQUIRED" }, { status: 403 });
    const apiKey = process.env.GEMINI_API_KEY;
    if (!apiKey) return NextResponse.json({ ok: false, error: "GEMINI_API_KEY is missing on Render." }, { status: 503 });
    const modelName = practicalGeminiModelName();
    const model = new GoogleGenerativeAI(apiKey).getGenerativeModel({
      model: modelName,
      generationConfig: { responseMimeType: "application/json", temperature: 0.1 },
    });
    const result = await model.generateContent('Return exactly this JSON object and nothing else: {"status":"ok","purpose":"TVET practical assessment"}');
    const raw = result.response.text();
    const parsed = JSON.parse(raw);
    if (parsed.status !== "ok" || parsed.purpose !== "TVET practical assessment") {
      throw new Error("Gemini responded, but its output did not pass the expected JSON validation.");
    }
    return NextResponse.json({ ok: true, provider: "Google Gemini", model: modelName, test: "text-and-JSON", message: "Gemini API key authenticated and the selected model returned valid JSON." });
  } catch (error) {
    const message = error instanceof Error ? error.message : "Gemini connection test failed";
    console.error("[practical-gemini-test] failed", { message });
    const status = message === "AUTH_REQUIRED" ? 401 : message === "TEACHER_REQUIRED" ? 403 : 502;
    return NextResponse.json({ ok: false, error: message }, { status });
  }
}
