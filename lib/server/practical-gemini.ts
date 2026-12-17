const RETIRED_MODELS = new Set(["gemini-2.5-flash", "gemini-2.5-pro"]);

export function practicalGeminiModelName() {
  const configured = (process.env.GEMINI_MODEL || "").trim();
  if (!configured || RETIRED_MODELS.has(configured.toLowerCase())) return "gemini-4-hydrogen";
  return configured;
}
