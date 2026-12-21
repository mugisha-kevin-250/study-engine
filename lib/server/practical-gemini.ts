import { GoogleGenerativeAI } from "@google/generative-ai";

const RETIRED_MODELS = new Set(["gemini-2.5-flash", "gemini-2.5-pro"]);
const FALLBACK_MODEL = (process.env.GEMINI_FALLBACK_MODEL || "gemini-3.8-flash").trim();

export function practicalGeminiModelName() {
  const configured = (process.env.GEMINI_MODEL || "").trim();
  if (!configured || RETIRED_MODELS.has(configured.toLowerCase())) return "gemini-4-hydrogen";
  return configured;
}

function isTemporaryCapacityError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || "");
  return /\b(429|500|502|503|504)\b|high demand|overloaded|temporarily unavailable|resource exhausted/i.test(message);
}

/** Retry transient Gemini capacity failures, then use a compatible fallback model. */
export async function generateWithPracticalGemini(
  contents: any,
  generationConfig?: Record<string, unknown>,
  systemInstruction?: string
) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");
  const client = new GoogleGenerativeAI(apiKey);
  const primary = practicalGeminiModelName();
  const candidates = [...new Set([primary, FALLBACK_MODEL])];
  let lastError: unknown;

  for (const modelName of candidates) {
    const model = client.getGenerativeModel({
      model: modelName,
      ...(generationConfig ? { generationConfig: generationConfig as any } : {}),
      ...(systemInstruction ? { systemInstruction } : {}),
    });
    for (let attempt = 0; attempt < 3; attempt++) {
      try {
        const result = await model.generateContent(contents);
        return { result, model: modelName };
      } catch (error) {
        lastError = error;
        if (!isTemporaryCapacityError(error)) throw error;
        if (attempt < 2) await new Promise(resolve => setTimeout(resolve, 700 * (2 ** attempt)));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Gemini is temporarily unavailable. Please retry shortly.");
}
