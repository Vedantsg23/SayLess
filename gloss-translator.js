// gloss-translator.js

/** Pushed by the Space button. It ends a fingerspelled word. */
export const WORD_BREAK = " ";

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
    if (/^\p{L}$/u.test(token) && !/^\p{Script=Han}$/u.test(token)) {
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

/**
 * Optional quick offline fallback dictionary for common gloss phrases
 */
const OFFLINE_PHRASES = {
  "HELLO HOW YOU": "Hello, how are you?",
  "THANK YOU HELP": "Thank you for your help.",
  "ME NAME": "My name is",
  "ME WATER WANT": "I want some water.",
  "NAMASTE HOW YOU": "Namaste, how are you?",
  "ME STORE GO YESTERDAY": "I went to the store yesterday."
};

/** Readable version of the gloss when no rewriter is available. */
export function formatGloss(gloss, targetLocale = "en-US", nonManualCue = "neutral") {
  const language = targetLocale.toLowerCase().split("-")[0];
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

  // 1. Check instant offline dictionary first, unless the face changes the meaning
  const phrase = OFFLINE_PHRASES[cleanedGloss];
  if (phrase && targetLocale.startsWith("en")) {
    const agrees = nonManualCue === "neutral" || (nonManualCue === "question" && phrase.endsWith("?"));
    if (agrees) return phrase;
  }

  // 2. If no LLM endpoint is configured, return readable sentence-cased gloss
  if (!apiEndpoint) return formatGloss(cleanedGloss, targetLocale, nonManualCue);

  // 3. Call lightweight LLM endpoint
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
