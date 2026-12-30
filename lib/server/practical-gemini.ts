import { GoogleGenerativeAI } from "@google/generative-ai";

const DEFAULT_GEMINI_MODEL = "gemini-2.5-flash";
const DEFAULT_GEMINI_FALLBACKS = ["gemini-2.0-flash"];
const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";

export function practicalGeminiModelName() {
  return (process.env.GEMINI_MODEL || DEFAULT_GEMINI_MODEL).trim() || DEFAULT_GEMINI_MODEL;
}

function errorText(error: unknown) {
  if (error instanceof Error) {
    const cause = (error as any).cause;
    return `${error.name}: ${error.message} ${cause?.code || ""} ${cause?.message || ""}`;
  }
  return String(error || "");
}

function isTemporaryCapacityError(error: unknown) {
  return /\b(408|425|429|500|502|503|504)\b|high demand|overloaded|temporarily unavailable|resource exhausted|rate.?limit|fetch failed|ECONNRESET|ECONNREFUSED|ETIMEDOUT|EAI_AGAIN|ENOTFOUND|UND_ERR_CONNECT_TIMEOUT|network error/i.test(errorText(error));
}

function isProviderUnavailableError(error: unknown) {
  const message = errorText(error);
  return isTemporaryCapacityError(error) ||
    /\b(401|403|404)\b|api.?key|unauthorized|permission denied|model[^\n]*(not found|not supported|does not exist)/i.test(message);
}

function delay(ms: number) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function textOnlyPrompt(contents: any): string | null {
  if (typeof contents === "string") return contents;
  if (!Array.isArray(contents)) return null;
  const parts: string[] = [];
  for (const item of contents) {
    if (typeof item === "string") {
      parts.push(item);
      continue;
    }
    if (item && typeof item.text === "string" && Object.keys(item).every(key => key === "text")) {
      parts.push(item.text);
      continue;
    }
    // OpenAI fallback is deliberately text-only. Do not pretend it has reviewed
    // Gemini-hosted video or other binary evidence it cannot access.
    return null;
  }
  return parts.join("\n\n").trim() || null;
}

async function generateWithOpenAI(
  contents: any,
  generationConfig?: Record<string, unknown>,
  systemInstruction?: string
) {
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) throw new Error("OPENAI_API_KEY is not configured; no external AI fallback is available.");
  const prompt = textOnlyPrompt(contents);
  if (!prompt) throw new Error("The OpenAI fallback supports text-only practical draft generation. Video and other binary evidence still require a compatible Gemini model.");
  const model = (process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL).trim() || DEFAULT_OPENAI_MODEL;
  const temperature = typeof generationConfig?.temperature === "number" ? generationConfig.temperature : 0.2;
  const responseMimeType = generationConfig?.responseMimeType;
  const response = await fetch("https://api.openai.com/v1/chat/completions", {
    method: "POST",
    headers: {
      Authorization: `Bearer ${apiKey}`,
      "Content-Type": "application/json",
    },
    body: JSON.stringify({
      model,
      temperature,
      ...(responseMimeType === "application/json" ? { response_format: { type: "json_object" } } : {}),
      messages: [
        ...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []),
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(90000),
  });
  const payload = await response.json().catch(() => ({} as any));
  if (!response.ok) {
    const message = payload?.error?.message || `OpenAI request failed with HTTP ${response.status}`;
    const error = new Error(message);
    (error as any).status = response.status;
    throw error;
  }
  const output = payload?.choices?.[0]?.message?.content;
  if (typeof output !== "string" || !output.trim()) throw new Error("OpenAI returned an empty practical assessment response.");
  return {
    result: { response: { text: () => output } },
    model,
    provider: "openai",
  };
}

/**
 * Uses Gemini first, tries distinct Gemini fallback models for temporary outages,
 * then uses OpenAI for text-only practical assessment generation. Video evidence is never represented as reviewed by OpenAI.
 */
export async function generateWithPracticalGemini(
  contents: any,
  generationConfig?: Record<string, unknown>,
  systemInstruction?: string,
  options: { models?: string[]; attempts?: number; skipGemini?: boolean } = {}
) {
  const geminiApiKey = process.env.GEMINI_API_KEY;
  let lastError: unknown = null;
  const primary = practicalGeminiModelName();
  const configuredFallbacks = (process.env.GEMINI_FALLBACK_MODELS || "")
    .split(",").map(value => value.trim()).filter(Boolean);
  const candidates = [...new Set(options.models?.length
    ? options.models
    : [primary, ...configuredFallbacks, ...DEFAULT_GEMINI_FALLBACKS])];
  const maxAttempts = Math.max(1, Math.min(3, options.attempts ?? 2));

  if (geminiApiKey && !options.skipGemini) {
    const client = new GoogleGenerativeAI(geminiApiKey);
    for (const modelName of candidates) {
      const model = client.getGenerativeModel({
        model: modelName,
        ...(generationConfig ? { generationConfig: generationConfig as any } : {}),
        ...(systemInstruction ? { systemInstruction } : {}),
      });
      for (let attempt = 0; attempt < maxAttempts; attempt++) {
        try {
          const result = await model.generateContent(contents);
          return { result, model: modelName, provider: "gemini" };
        } catch (error) {
          lastError = error;
          if (!isProviderUnavailableError(error)) throw error;
          if (attempt + 1 < maxAttempts && isTemporaryCapacityError(error)) {
            await delay(Math.min(6000, 1500 * (2 ** attempt)));
          } else {
            break;
          }
        }
      }
    }
  } else {
    lastError = new Error("GEMINI_API_KEY is not configured.");
  }

  // OpenAI can safely take over teacher draft generation (text-only prompts).
  // It is intentionally not used for screen-recording/video marking.
  if (textOnlyPrompt(contents) && process.env.OPENAI_API_KEY) {
    try {
      return await generateWithOpenAI(contents, generationConfig, systemInstruction);
    } catch (error) {
      lastError = error;
    }
  }

  if (!process.env.OPENAI_API_KEY && textOnlyPrompt(contents)) {
    throw new Error("Gemini is temporarily unavailable and OPENAI_API_KEY is not configured. Add an OpenAI API key to enable automatic AI fallback; your assessment details have not been lost.");
  }
  if (lastError instanceof Error) throw lastError;
  throw new Error("All configured AI providers are temporarily unavailable. Please retry shortly.");
}
