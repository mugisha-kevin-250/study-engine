import { GoogleGenerativeAI } from "@google/generative-ai";

const DEFAULT_GEMINI_MODEL = "gemini-3.8-flash";
const DEFAULT_GEMINI_FALLBACKS = ["gemini-2.5-flash"];
const DEFAULT_OPENAI_MODEL = "gpt-4.1-mini";
const DEFAULT_GROQ_MODEL = "openai/gpt-oss-120b";

export function practicalGeminiModelName() {
  const configured = (process.env.GEMINI_MODEL || "").trim();
  // gemini-2.0-flash has been retired; never select it even if an old Render
  // environment variable still contains that model name.
  return !configured || /^gemini-2\.0-flash$/i.test(configured) ? DEFAULT_GEMINI_MODEL : configured;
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

async function generateOpenAICompatible(
  provider: "groq" | "openrouter" | "openai",
  contents: any,
  generationConfig?: Record<string, unknown>,
  systemInstruction?: string
) {
  const prompt = textOnlyPrompt(contents);
  if (!prompt) throw new Error("This provider supports text-only requests; video and binary evidence require a video-capable provider.");
  const configs = {
    groq: {
      key: process.env.GROQ_API_KEY,
      model: (() => { const configured = (process.env.GROQ_MODEL || "").trim(); return !configured || configured === "llama-3.3-70b-versatile" ? DEFAULT_GROQ_MODEL : configured; })(),
      url: "https://api.groq.com/openai/v1/chat/completions",
    },
    openrouter: {
      key: process.env.OPENROUTER_API_KEY,
      model: process.env.OPENROUTER_MODEL || "openrouter/free",
      url: "https://openrouter.ai/api/v1/chat/completions",
    },
    openai: {
      key: process.env.OPENAI_API_KEY,
      model: process.env.OPENAI_MODEL || DEFAULT_OPENAI_MODEL,
      url: "https://api.openai.com/v1/chat/completions",
    },
  } as const;
  const config = configs[provider];
  if (!config.key) throw new Error(provider.toUpperCase() + "_API_KEY is not configured.");
  const temperature = typeof generationConfig?.temperature === "number" ? generationConfig.temperature : 0.2;
  const responseMimeType = generationConfig?.responseMimeType;
  const response = await fetch(config.url, {
    method: "POST",
    headers: {
      Authorization: "Bearer " + config.key,
      "Content-Type": "application/json",
      ...(provider === "openrouter" ? {
        "HTTP-Referer": process.env.OPENROUTER_SITE_URL || "https://study-engine-w4fq.onrender.com",
        "X-Title": "Study Engine",
      } : {}),
    },
    body: JSON.stringify({
      model: config.model,
      temperature,
      ...(responseMimeType === "application/json" ? { response_format: { type: "json_object" } } : {}),
      messages: [
        ...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []),
        { role: "user", content: prompt },
      ],
    }),
    signal: AbortSignal.timeout(35000),
  });
  const payload = await response.json().catch(() => ({} as any));
  if (!response.ok) {
    const error = new Error(payload?.error?.message || provider + " request failed with HTTP " + response.status);
    (error as any).status = response.status;
    throw error;
  }
  const output = payload?.choices?.[0]?.message?.content;
  if (typeof output !== "string" || !output.trim()) throw new Error(provider + " returned an empty response.");
  return { result: { response: { text: () => output } }, model: config.model, provider };
}

async function generateWithCloudflare(
  contents: any,
  generationConfig?: Record<string, unknown>,
  systemInstruction?: string
) {
  const prompt = textOnlyPrompt(contents);
  if (!prompt) throw new Error("Cloudflare Workers AI fallback supports text-only requests; video and binary evidence require a video-capable provider.");
  const accountId = (process.env.CLOUDFLARE_ACCOUNT_ID || "").trim();
  const apiToken = (process.env.CLOUDFLARE_API_TOKEN || "").trim();
  if (!accountId || !apiToken) throw new Error("CLOUDFLARE_ACCOUNT_ID or CLOUDFLARE_API_TOKEN is not configured.");
  const model = (process.env.CLOUDFLARE_AI_MODEL || "@cf/meta/llama-3.1-8b-instruct").trim();
  // Keep the model path separators intact: Cloudflare expects /ai/run/@cf/meta/...
  const requestBody = {
    messages: [
      ...(systemInstruction ? [{ role: "system", content: systemInstruction }] : []),
      { role: "user", content: prompt },
    ],
    temperature: typeof generationConfig?.temperature === "number" ? generationConfig.temperature : 0.2,
    max_tokens: typeof generationConfig?.maxOutputTokens === "number" ? generationConfig.maxOutputTokens : 2400,
  };
  let lastEmptyShape = "";
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await fetch("https://api.cloudflare.com/client/v4/accounts/" + encodeURIComponent(accountId) + "/ai/run/" + model, {
      method: "POST",
      headers: { Authorization: "Bearer " + apiToken, "Content-Type": "application/json" },
      body: JSON.stringify(requestBody),
      signal: AbortSignal.timeout(35000),
    });
    const payload = await response.json().catch(() => ({} as any));
    if (!response.ok || payload?.success === false) {
      throw new Error(payload?.errors?.[0]?.message || "Cloudflare Workers AI request failed with HTTP " + response.status);
    }
    const result = payload?.result;
    const candidates = [
      result?.response,
      result?.output,
      result?.generated_text,
      result?.text,
      result?.choices?.[0]?.message?.content,
      result?.choices?.[0]?.text,
    ];
    const output = candidates.find((value: unknown) => typeof value === "string" && value.trim());
    if (typeof output === "string" && output.trim()) {
      return { result: { response: { text: () => output.trim() } }, model, provider: "cloudflare" };
    }
    lastEmptyShape = JSON.stringify({
      resultType: Array.isArray(result) ? "array" : typeof result,
      resultKeys: result && typeof result === "object" ? Object.keys(result).slice(0, 12) : [],
      success: payload?.success,
      errors: Array.isArray(payload?.errors) ? payload.errors.slice(0, 2) : [],
    });
    if (attempt === 0) await delay(500);
  }
  throw new Error("Cloudflare Workers AI returned no text after 2 attempts. Response metadata: " + lastEmptyShape);
}

/**
 * Study Engine AI provider router.
 * Gemini is preferred for multimodal work. Text-only tasks automatically fail over
 * to Groq, OpenRouter, Cloudflare Workers AI, then the optional OpenAI provider.
 * Providers are attempted sequentially to avoid multiplying latency, cost and rate-limit usage.
 */
export async function generateWithPracticalGemini(
  contents: any,
  generationConfig?: Record<string, unknown>,
  systemInstruction?: string,
  options: { models?: string[]; attempts?: number; skipGemini?: boolean } = {}
) {
  const geminiApiKey = process.env.GEMINI_API_KEY;
  let lastError: unknown = null;
  const providerHandoffs: string[] = [];
  const primary = practicalGeminiModelName();
  const configuredFallbacks = (process.env.GEMINI_FALLBACK_MODELS || "")
    .split(",").map(value => value.trim()).filter(Boolean);
  const candidates = [...new Set((options.models?.length
    ? options.models
    : [primary, ...configuredFallbacks, ...DEFAULT_GEMINI_FALLBACKS])
    .filter(name => !/^gemini-2\\.0-flash$/i.test(String(name).trim())))];
  const maxAttempts = Math.max(1, Math.min(2, options.attempts ?? 1));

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
          providerHandoffs.push("Gemini model " + modelName + " failed: " + errorText(error).slice(0, 700));
          if (!isProviderUnavailableError(error)) throw error;
          if (attempt + 1 < maxAttempts && isTemporaryCapacityError(error)) await delay(700 * (attempt + 1));
          else break;
        }
      }
    }
  } else if (!options.skipGemini) {
    lastError = new Error("GEMINI_API_KEY is not configured.");
  }

  if (!textOnlyPrompt(contents)) {
    throw lastError instanceof Error ? lastError : new Error("All configured multimodal AI providers are unavailable. Screen recordings require a working Gemini model.");
  }

  const providers: Array<"groq" | "openrouter" | "cloudflare" | "openai"> = [
    "groq", "openrouter", "cloudflare", "openai",
  ];
  for (const provider of providers) {
    const configured = provider === "cloudflare"
      ? Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN)
      : Boolean(process.env[provider === "openrouter" ? "OPENROUTER_API_KEY" : provider === "groq" ? "GROQ_API_KEY" : "OPENAI_API_KEY"]);
    if (!configured) continue;
    try {
      // Each backup receives the original task plus a concise handoff of what
      // earlier providers failed on, so the next AI can adapt rather than repeat blindly.
      const handoffInstruction = [
        systemInstruction || "",
        providerHandoffs.length
          ? "STUDY ENGINE AI TEAM HANDOFF: Earlier providers could not complete this task. Continue the original task independently and follow its output format. Previous attempts: " + providerHandoffs.join(" | ")
          : "",
      ].filter(Boolean).join("\n\n");
      if (provider === "cloudflare") return await generateWithCloudflare(contents, generationConfig, handoffInstruction);
      return await generateOpenAICompatible(provider, contents, generationConfig, handoffInstruction);
    } catch (error) {
      lastError = error;
      providerHandoffs.push(provider + " failed: " + errorText(error).slice(0, 700));
      console.warn("[study-engine-ai] provider failed; handing task to next AI", {
        provider,
        message: error instanceof Error ? error.message : String(error),
      });
    }
  }

  const configuredCount = providers.filter(provider => provider === "cloudflare"
    ? Boolean(process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN)
    : Boolean(process.env[provider === "openrouter" ? "OPENROUTER_API_KEY" : provider === "groq" ? "GROQ_API_KEY" : "OPENAI_API_KEY"])).length;
  if (!configuredCount && textOnlyPrompt(contents)) {
    throw new Error("Gemini is unavailable and no text fallback providers are configured. Add Groq, OpenRouter or Cloudflare Workers AI credentials in Render Environment.");
  }
  if (lastError instanceof Error) throw lastError;
  throw new Error("All configured Study Engine AI providers are temporarily unavailable. Please retry shortly.");
}


/**
 * Collaborative text assistant: every configured text-capable provider is asked
 * independently. A final synthesis is performed by the first available provider
 * after the individual reviews are collected. Failed providers never block others.
 */
export async function generateCollaborativePracticalAI(prompt: string) {
  const tasks: Array<{ provider: string; run: (input: string) => Promise<any> }> = [];
  if (process.env.GEMINI_API_KEY) tasks.push({ provider: "gemini", run: async (input: string) => {
    const client = new GoogleGenerativeAI(process.env.GEMINI_API_KEY!);
    const model = client.getGenerativeModel({ model: practicalGeminiModelName(), generationConfig: { temperature: 0.25 } });
    const result = await model.generateContent(input);
    return result.response.text();
  }});
  if (process.env.GROQ_API_KEY) tasks.push({ provider: "groq", run: async (input: string) => (await generateOpenAICompatible("groq", input, { temperature: 0.25 })).result.response.text() });
  if (process.env.OPENROUTER_API_KEY) tasks.push({ provider: "openrouter", run: async (input: string) => (await generateOpenAICompatible("openrouter", input, { temperature: 0.25 })).result.response.text() });
  if (process.env.CLOUDFLARE_ACCOUNT_ID && process.env.CLOUDFLARE_API_TOKEN) tasks.push({ provider: "cloudflare", run: async (input: string) => (await generateWithCloudflare(input, { temperature: 0.25 })).result.response.text() });
  if (process.env.OPENAI_API_KEY) tasks.push({ provider: "openai", run: async (input: string) => (await generateOpenAICompatible("openai", input, { temperature: 0.25 })).result.response.text() });
  if (!tasks.length) throw new Error("No Student Engine AI providers are configured on the server.");
  const settled = await Promise.allSettled(tasks.map(async task => ({ provider: task.provider, text: await task.run(prompt) })));
  const responses = settled.flatMap((item, index) => item.status === "fulfilled"
    ? [item.value]
    : (console.warn("[student-ai] provider unavailable", tasks[index].provider, item.reason), []));
  if (!responses.length) throw new Error("All configured AI providers are temporarily unavailable. Please try again.");
  if (responses.length === 1) return { answer: responses[0].text, providers: responses.map(item => item.provider), reviews: responses, consensus: false };
  const synthesisPrompt = "You are the Study Engine AI collaboration coordinator. Combine the independent research answers below into one accurate, clear, student-friendly answer. Resolve disagreements cautiously, do not invent facts, mention meaningful uncertainty, and cite no fake sources. Preserve the requested output format exactly; when JSON is requested, return valid JSON only with no markdown fences or extra prose.\n\nQUESTION:\n" + prompt + "\n\nINDEPENDENT AI REVIEWS:\n" + responses.map((item, i) => "REVIEW " + (i + 1) + " (" + item.provider + "):\n" + item.text.slice(0, 7000)).join("\n\n");
  const coordinator = tasks.find(task => task.provider === responses[0].provider) || tasks[0];
  let finalAnswer = "";
  try { finalAnswer = await coordinator.run(synthesisPrompt); }
  catch { finalAnswer = responses.map(item => "**" + item.provider + "**\n" + item.text).join("\n\n"); }
  return { answer: finalAnswer, providers: responses.map(item => item.provider), reviews: responses, consensus: responses.length > 1 };
}
