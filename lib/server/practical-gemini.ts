import { GoogleGenerativeAI } from "@google/generative-ai";

const DEFAULT_MODEL = "gemini-3.8-flash";
const FALLBACK_MODEL = (process.env.GEMINI_FALLBACK_MODEL || "gemini-3.8-flash").trim();
const SECONDARY_MODEL = "gemini-3.8-flash";

export function practicalGeminiModelName() {
  return (process.env.GEMINI_MODEL || DEFAULT_MODEL).trim() || DEFAULT_MODEL;
}

function isModelConfigurationError(error: unknown) {
  const message = error instanceof Error ? error.message : String(error || "");
  return /\b404\b|model[^\n]*(not found|not supported|does not exist)|not a supported model/i.test(message);
}

function isTemporaryCapacityError(error: unknown) {
  const message = error instanceof Error ? `${error.name}: ${error.message} ${(error as any).cause?.code || ""} ${(error as any).cause?.message || ""}` : String(error || "");
  return /\b(429|500|502|503|504)\b|high demand|overloaded|temporarily unavailable|resource exhausted|fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR_CONNECT_TIMEOUT|network error/i.test(message);
}

/** Retry transient Gemini capacity failures, then use a compatible fallback model. */
export async function generateWithPracticalGemini(
  contents: any,
  generationConfig?: Record<string, unknown>,
  systemInstruction?: string,
  options: { models?: string[]; attempts?: number } = {}
) {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey) throw new Error("GEMINI_API_KEY is not configured.");
  const client = new GoogleGenerativeAI(apiKey);
  const primary = practicalGeminiModelName();
  const candidates = [...new Set(options.models?.length ? options.models : [primary, FALLBACK_MODEL, SECONDARY_MODEL])];
  const maxAttempts = Math.max(1, Math.min(5, options.attempts ?? 5));
  let lastError: unknown;

  for (const modelName of candidates) {
    const model = client.getGenerativeModel({
      model: modelName,
      ...(generationConfig ? { generationConfig: generationConfig as any } : {}),
      ...(systemInstruction ? { systemInstruction } : {}),
    });
    for (let attempt = 0; attempt < maxAttempts; attempt++) {
      try {
        const result = await model.generateContent(contents);
        return { result, model: modelName };
      } catch (error) {
        lastError = error;
        if (isModelConfigurationError(error)) break;
        if (!isTemporaryCapacityError(error)) throw error;
        if (attempt + 1 < maxAttempts) await new Promise(resolve => setTimeout(resolve, Math.min(8000, 1000 * (2 ** attempt))));
      }
    }
  }
  throw lastError instanceof Error ? lastError : new Error("Gemini is temporarily unavailable. Please retry shortly.");
}
