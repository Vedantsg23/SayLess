// backend/config.js
// Turns environment variables into createApp options. Shared by the local
// server and the Vercel function.

import { GoogleGenAI } from "@google/genai";

function geminiWriter(apiKey, model) {
  const ai = new GoogleGenAI({ apiKey });
  return async ({ system, prompt }) => {
    const response = await ai.models.generateContent({
      model,
      contents: prompt,
      config: { systemInstruction: system, maxOutputTokens: 512, abortSignal: AbortSignal.timeout(7000) }
    });
    return response.text;
  };
}

export function readConfig(env) {
  const {
    GOOGLE_API_KEY,
    GEMINI_MODEL = "gemini-3.5-flash-lite",
    ALLOWED_ORIGINS = "http://localhost:3000,http://127.0.0.1:3000",
    RATE_LIMIT = "30",
    TRUST_PROXY = "0"
  } = env;
  if (!GOOGLE_API_KEY) {
    console.warn("GOOGLE_API_KEY is not set. The app will load, and sentences will use the offline rules.");
  }
  return {
    generate: GOOGLE_API_KEY ? geminiWriter(GOOGLE_API_KEY, GEMINI_MODEL) : null,
    allowedOrigins: ALLOWED_ORIGINS.split(",").map((o) => o.trim()).filter(Boolean),
    ratePerMinute: Number(RATE_LIMIT) || 30,
    trustProxy: Number(TRUST_PROXY) || 0
  };
}
