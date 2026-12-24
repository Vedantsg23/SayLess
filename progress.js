// progress.js
// Which lesson signs were learned, kept in this browser and shared by every page.

const STORE = "sayless-learn";

function load() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) ?? {};
    return { code: saved.code, units: saved.units && typeof saved.units === "object" ? saved.units : {}, learned: new Set(Array.isArray(saved.learned) ? saved.learned : []) };
  } catch {
    return { units: {}, learned: new Set() };
  }
}

/** The language, the open lesson of each language and the learned signs. */
export const saved = load();

export function save() {
  try {
    // Another page may be open too, so what was learned there is kept.
    localStorage.setItem(STORE, JSON.stringify({ code: saved.code, units: saved.units, learned: [...saved.learned] }));
  } catch (error) {
    console.warn("Progress could not be saved:", error);
  }
}

const keyOf = (code, unit, item) => `${code}/${unit.id}/${item.label}`;
export const isLearned = (code, unit, item) => saved.learned.has(keyOf(code, unit, item));
export const learnedIn = (code, unit) => unit.signs.filter((item) => isLearned(code, unit, item)).length;

export function setLearned(code, unit, item, on = true) {
  for (const key of load().learned) saved.learned.add(key);
  if (on) saved.learned.add(keyOf(code, unit, item));
  else saved.learned.delete(keyOf(code, unit, item));
  save();
}
