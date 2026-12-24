// language-packs.js
// Every sign language is an independent pack: its own labels, handshapes, voice
// locale, recordings and model. Built-in packs live here; packs the user adds
// have the same shape and are kept in IndexedDB.

const ONE_HANDED = {
  A: "A", B: "B", C: "C", I: "I", L: "L", O: "O", V: "V", W: "W", Y: "Y",
  "OPEN PALM": "OPEN PALM", FIST: "FIST", "THUMBS UP": "THUMBS UP"
};
const TWO_HANDED = {
  "2H:A": "A", "2H:E": "E", "2H:I": "I", "2H:O": "O", "2H:U": "U",
  C: "C", "OPEN PALM": "OPEN PALM", FIST: "FIST", "THUMBS UP": "THUMBS UP"
};
const GESTURES_ONLY = { "OPEN PALM": "OPEN PALM", FIST: "FIST", "THUMBS UP": "THUMBS UP" };

export const STATIC_SETS = {
  "one-handed": { label: "One-handed Latin letters", signs: ONE_HANDED, twoHanded: false },
  "two-handed": { label: "Two-handed vowels (BSL family)", signs: TWO_HANDED, twoHanded: true },
  none: { label: "Gestures only, I will record my own", signs: GESTURES_ONLY, twoHanded: false }
};

export const BUILT_IN_PACKS = [
  {
    code: "ASL", flag: "🇺🇸", name: "American Sign Language", region: "United States, Canada",
    handedness: "1-Hand", locales: ["en-US"],
    // Every letter is read by the trained alphabet in letter-model.js. These rules
    // add the gestures, and cover the easy letters until it has loaded.
    staticSigns: { ...ONE_HANDED, FIST: "S", "I LOVE YOU": "I LOVE YOU" }, twoHandedSigns: false,
    words: [
      "HELLO", "THANK YOU", "PLEASE", "YES", "NO", "HELP", "APPLE", "BABY", "BAD", "BATHROOM",
      "BECAUSE", "BETTER", "BOOK", "BROTHER", "BROWN", "BYE", "CAN", "CAR", "CAT", "CHILD", "CHOCOLATE",
      "COFFEE", "COLD", "COMPUTER", "CRY", "DAD", "DEAF", "DIRTY", "DOCTOR", "DRINK", "EAT", "FAST",
      "FIND", "FINISH", "FIRST", "FORGET", "FRIEND", "GIRL", "GO", "GRANDPA", "HAPPY", "HAVE", "HE/SHE",
      "HOME", "HOW", "HUNGRY", "HURRY", "HURT", "LEARN", "LIKE", "LIVE", "LOUD", "LOVE", "MAN", "MANY",
      "ME/MY", "MILK", "MOM", "MORE", "MORNING", "NAME", "NEED", "NEW", "NICE", "NIGHT", "NOT",
      "NOTHING", "NOW", "OLD", "ORANGE", "OUTSIDE", "PHONE", "PLAY", "PRETTY", "READ", "SAD", "SEE",
      "SHIRT", "SICK", "SISTER", "SIT", "SLEEP", "SMILE", "SORRY", "STOP", "STORE", "STORY", "SUN",
      "TEACHER", "THIRSTY", "TIRED", "TOMORROW", "TOOTHBRUSH", "WAIT", "WAKE", "WANT", "WASH", "WATER",
      "WE", "WHAT", "WHEN", "WHERE", "WHO", "WHY", "WORK", "YESTERDAY", "YOU", "I LOVE YOU"
    ]
  },
  {
    code: "ISL", flag: "🇮🇳", name: "Indian Sign Language", region: "India",
    handedness: "2-Hand", locales: ["en-IN", "hi-IN"],
    staticSigns: { ...TWO_HANDED, "2H:NAMASTE": "NAMASTE", "OPEN PALM": "5" }, twoHandedSigns: true,
    words: [
      "NAMASTE", "HELLO", "THANK YOU", "WATER", "HELP", "YES", "NO", "GOOD MORNING", "ALRIGHT", "BABY",
      "BAD", "BANK", "BICYCLE", "BROTHER", "BUS", "CAR", "CITY", "COLD", "DOCTOR", "DOOR", "FAMILY", "FAST",
      "FATHER", "HAPPY", "HE/SHE", "HOT", "HOUSE", "HOW ARE YOU", "HUSBAND", "ME/MY", "INDIA", "IT",
      "LIBRARY", "MAN", "MARKET", "MONTH", "MOTHER", "NEW", "OLD", "PARK", "PLANE", "RESTAURANT", "SAD", "SCHOOL",
      "SICK", "SLOW", "TEACHER", "TEMPLE", "THEY", "TIME", "TRAIN", "WEEK", "WIFE", "WINDOW", "WOMAN", "YEAR",
      "YESTERDAY", "YOU", "YOUNG"
    ]
  },
  {
    code: "BSL", flag: "🇬🇧", name: "British Sign Language", region: "United Kingdom",
    handedness: "2-Hand", locales: ["en-GB"],
    staticSigns: { ...TWO_HANDED, "THUMBS UP": "GOOD" }, twoHandedSigns: true,
    words: ["HELLO", "THANK YOU", "PLEASE", "YES", "NO", "HELP"]
  },
  {
    code: "AUSLAN", flag: "🇦🇺", name: "Australian Sign Language", region: "Australia",
    handedness: "2-Hand", locales: ["en-AU"],
    staticSigns: { ...TWO_HANDED, "THUMBS UP": "GOOD" }, twoHandedSigns: true,
    words: ["HELLO", "THANK YOU", "PLEASE", "YES", "NO", "HELP"]
  },
  {
    code: "JSL", flag: "🇯🇵", name: "Japanese Sign Language", region: "Japan",
    handedness: "1-Hand", locales: ["ja-JP"],
    // Handshapes the Japanese syllabary shares with the Latin manual alphabet.
    staticSigns: { A: "あ", I: "い", O: "お", B: "け", Y: "や", L: "れ", W: "わ", ...GESTURES_ONLY, "THUMBS UP": "た" },
    twoHandedSigns: false,
    words: ["こんにちは", "ありがとう", "はい", "いいえ", "助けて"]
  },
  {
    code: "LSF", flag: "🇫🇷", name: "French Sign Language", region: "France",
    handedness: "1-Hand", locales: ["fr-FR"],
    staticSigns: { ...ONE_HANDED }, twoHandedSigns: false,
    words: ["BONJOUR", "MERCI", "S'IL VOUS PLAÎT", "OUI", "NON", "AIDE"]
  },
  {
    code: "DGS", flag: "🇩🇪", name: "German Sign Language", region: "Germany",
    handedness: "1-Hand", locales: ["de-DE"],
    staticSigns: { ...ONE_HANDED }, twoHandedSigns: false,
    words: ["HALLO", "DANKE", "BITTE", "JA", "NEIN", "HILFE"]
  },
  {
    code: "CSL", flag: "🇨🇳", name: "Chinese Sign Language", region: "China",
    handedness: "1-Hand & 2-Hand", locales: ["zh-CN"],
    // In the Chinese manual alphabet a raised thumb is the letter A.
    staticSigns: { "THUMBS UP": "A", B: "B", C: "C", L: "L", O: "O", V: "V", W: "W", Y: "Y", "OPEN PALM": "OPEN PALM", FIST: "FIST" },
    twoHandedSigns: false,
    words: ["你好", "谢谢", "是", "不", "帮助"]
  }
];

export const HANDEDNESS = ["1-Hand", "2-Hand", "1-Hand & 2-Hand"];
const LIMITS = { code: 12, name: 60, region: 60, label: 40, words: 200 };

export function cleanLabel(value) {
  return String(value ?? "").normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").replace(/\s+/g, " ").trim()
    .toLocaleUpperCase().slice(0, LIMITS.label);
}

export function cleanCode(value) {
  return String(value ?? "").toUpperCase().replace(/[^A-Z0-9-]/g, "").slice(0, LIMITS.code);
}

export function isLocale(value) {
  try {
    return Intl.getCanonicalLocales(value).length === 1;
  } catch {
    return false;
  }
}

const cleanText = (value, max) => String(value ?? "").replace(/\s+/g, " ").trim().slice(0, max);

/** Builds a valid custom pack from form or file input, or throws a readable error. */
export function createPack({ code, name, region, handedness, locale, locales, words, staticSet, flag }) {
  const safeCode = cleanCode(code);
  if (!safeCode) throw new Error("Give the language a short code using letters or numbers, such as LIBRAS.");
  const safeName = cleanText(name, LIMITS.name);
  if (!safeName) throw new Error("Give the language a name.");
  const tags = (locales ?? [locale]).filter(isLocale).map((l) => Intl.getCanonicalLocales(l)[0]).slice(0, 4);
  if (!tags.length) throw new Error("Use a valid voice locale, such as pt-BR.");
  const setName = Object.hasOwn(STATIC_SETS, staticSet ?? "") ? staticSet : "none";
  const set = STATIC_SETS[setName];
  const list = (Array.isArray(words) ? words : String(words ?? "").split(/[,\n]/)).map(cleanLabel).filter(Boolean);
  return {
    code: safeCode,
    flag: cleanText(flag, 8) || "🌐",
    name: safeName,
    region: cleanText(region, LIMITS.region) || "Community pack",
    handedness: HANDEDNESS.includes(handedness) ? handedness : "1-Hand",
    locales: tags,
    staticSet: setName,
    staticSigns: { ...set.signs },
    twoHandedSigns: set.twoHanded,
    words: [...new Set(list)].slice(0, LIMITS.words),
    custom: true
  };
}

export class PackRegistry {
  constructor(customPacks = []) {
    this.packs = new Map(BUILT_IN_PACKS.map((p) => [p.code, p]));
    for (const pack of customPacks) this.add(pack);
  }

  add(pack) {
    if (this.packs.has(pack.code)) throw new Error(`${pack.code} already exists. Pick another code.`);
    this.packs.set(pack.code, pack);
    return pack;
  }

  remove(code) {
    if (this.packs.get(code)?.custom) this.packs.delete(code);
  }

  get(code) {
    return this.packs.get(code);
  }

  has(code) {
    return this.packs.has(code);
  }

  list() {
    return [...this.packs.values()];
  }
}
