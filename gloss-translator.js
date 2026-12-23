// gloss-translator.js

import { buildSentence } from "./sentence-rules.js";

/** Pushed by the Space button. It ends a fingerspelled word. */
export const WORD_BREAK = " ";

/** Pushed when the hands are lowered. It ends a sentence and keeps its facial cue. */
export const SENTENCE_BREAKS = { neutral: "¶.", question: "¶?", negation: "¶-" };
const CUE_OF = Object.fromEntries(Object.entries(SENTENCE_BREAKS).map(([cue, token]) => [token, cue]));
export const isSentenceBreak = (token) => Object.hasOwn(CUE_OF, token);

/** Splits signed tokens into sentences. The last one may still be going on. */
export function splitSentences(tokens, cue = "neutral") {
  const out = [];
  let current = [];
  for (const token of tokens) {
    if (isSentenceBreak(token)) {
      if (current.length) out.push({ tokens: current, cue: CUE_OF[token], done: true });
      current = [];
    } else current.push(token);
  }
  if (current.length) out.push({ tokens: current, cue, done: false });
  return out;
}

/**
 * Tier 1: Cleans raw recognition output before translation.
 * - Merges consecutive single-letter tokens (e.g. "C A T" -> "CAT")
 * - Removes accidental back-to-back duplicate words
 */
export function cleanGloss(tokens) {
  if (!tokens || tokens.length === 0) return "";

  const cleaned = [];
  let letterBuffer = "";

  const flushLetters = () => {
    if (letterBuffer.length > 0) {
      cleaned.push(letterBuffer);
      letterBuffer = "";
    }
  };

  for (const raw of tokens) {
    const token = raw.trim().toUpperCase();
    if (!token) {
      flushLetters();
      continue;
    }

    // Single letter or kana -> buffer to form a fingerspelled word. Chinese
    // characters are whole words, so they are left alone.
    if ((token === "SCH" || /^\p{L}$/u.test(token)) && !/^\p{Script=Han}$/u.test(token)) {
      letterBuffer += token;
      continue;
    }

    flushLetters();

    // Skip immediate duplicate word
    if (cleaned[cleaned.length - 1] !== token) {
      cleaned.push(token);
    }
  }
  flushLetters();

  return cleaned.join(" ");
}

/** Readable version of the gloss when no rewriter is available. */
export function formatGloss(gloss, targetLocale = "en-US", nonManualCue = "neutral") {
  const language = targetLocale.toLowerCase().split("-")[0];
  if (language === "en") return buildSentence(gloss, nonManualCue);
  const question = nonManualCue === "question";
  if (language === "ja" || language === "zh") return gloss.replace(/ /g, "") + (question ? "？" : "。");
  const lower = gloss.toLocaleLowerCase(targetLocale);
  const sentence = lower.charAt(0).toLocaleUpperCase(targetLocale) + lower.slice(1);
  if (question) return `${sentence}?`;
  return language === "hi" && /\p{Script=Devanagari}/u.test(sentence) ? `${sentence}।` : `${sentence}.`;
}

/**
 * Tier 2: Converts raw sign language gloss into a natural sentence
 * using a lightweight LLM API (falls back gracefully to cleaned gloss).
 *
 * The prompt lives on the server. If the browser sent it, anyone who found the
 * endpoint could use it as a free general-purpose chatbot.
 *
 * @param {string[]} tokens - Array of detected signs (e.g., ["ME", "STORE", "GO", "YESTERDAY"])
 * @param {object} options
 * @param {string} options.sourceSignLang - e.g. "ASL", "ISL", "BSL", "LSF"
 * @param {string} options.targetLocale - e.g. "en-US", "hi-IN", "fr-FR", "ja-JP"
 * @param {string} options.apiEndpoint - Your proxy endpoint, or empty to stay offline
 * @param {string} [options.nonManualCue] - Optional facial cue: "question", "negation", or "neutral"
 */
export async function glossToSentence(
  tokens,
  { sourceSignLang = "ASL", targetLocale = "en-US", apiEndpoint = "", nonManualCue = "neutral" } = {}
) {
  const cleanedGloss = cleanGloss(tokens);
  if (!cleanedGloss) return "";

  // 1. With no LLM endpoint, English uses the built-in grammar and other languages get readable gloss
  if (!apiEndpoint) return formatGloss(cleanedGloss, targetLocale, nonManualCue);

  // 2. Call lightweight LLM endpoint
  try {
    const res = await fetch(apiEndpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ gloss: cleanedGloss, cue: nonManualCue, sourceSignLang, targetLocale }),
      signal: AbortSignal.timeout(8000)
    });

    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    return (data.sentence || formatGloss(cleanedGloss, targetLocale, nonManualCue)).trim();
  } catch (err) {
    console.warn("Gloss translation failed, using offline fallback:", err);
    return formatGloss(cleanedGloss, targetLocale, nonManualCue);
  }
}
