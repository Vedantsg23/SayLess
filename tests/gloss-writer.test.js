import assert from "node:assert/strict";
import { test } from "node:test";
import { baseForms, MAX_TEXT, writeGloss } from "../gloss-writer.js";

const FACE = { up: "^", down: "v", shake: "~" };
/** Signs in order. Spelled words are in brackets, missing ones have a question mark. */
const gloss = (text, code) => writeGloss(text, code).map((s) => s.tokens.map((t) => (t.letters ? `(${t.gloss})` : t.missing ? `${t.gloss}?` : t.gloss) + (FACE[t.face] ?? "")).join(" ")).join(" / ");

const ASL = {
  "My name is Anna.": "MY NAME (ANNA)",
  "I will help you.": "I WILL HELP YOU",
  "Tomorrow we are going to school.": "TOMORROW WE GO SCHOOL",
  "I went to the store yesterday.": "YESTERDAY I GO STORE",
  "I ate pizza.": "I EAT PIZZA FINISH",
  "Where is the bathroom?": "BATHROOMv WHEREv",
  "Why are you crying?": "YOUv CRYv WHYv",
  "Good morning! How are you?": "GOOD MORNING / HOWv YOUv",
  "Do you want coffee?": "YOU^ WANT^ COFFEE^",
  "Can you help me?": "YOU^ CAN^ HELP^ ME^",
  "Did you eat?": "YOU^ EAT^ FINISH^",
  "I don't like milk.": "I LIKE~ MILK~ NOT~",
  "He can't hear": "HE/SHE CAN~ HEAR~ NOT~",
  "I have a red car.": "I HAVE CAR RED",
  "I am sad because my dog is sick.": "I SAD BECAUSE MY DOG SICK",
  "If it rains, I will go home.": "IF^ RAIN^ I WILL GO HOME",
  "I live in New York.": "I LIVE (NEW) (YORK)",
  "How much is this?": "THISv COSTv",
  "Her sister loves her.": "HIS/HER SISTER LOVE HE/SHE"
};
const ISL = {
  "Today is hot.": "TODAY HOT",
  "She is a doctor.": "SHE DOCTOR",
  "Is he a student?": "HE^ STUDENT^",
  "Good morning, teacher.": "GOOD MORNING TEACHER",
  "I want water.": "ME WATER? WANT?"
};

for (const [code, sentences] of Object.entries({ ASL, ISL })) {
  test(`English becomes ${code} order`, () => {
    for (const [english, signs] of Object.entries(sentences)) assert.equal(gloss(english, code), signs, english);
  });
}

test("notes explain what changed", () => {
  const [{ notes, kind }] = writeGloss("Where is my book?");
  assert.equal(kind, "wh");
  assert.ok(notes.some((n) => n.includes("question word goes last")) && notes.some((n) => n.startsWith("Left out: is")));
});

test("word endings lead back to the sign", () => {
  assert.ok(baseForms("stopped").includes("stop") && baseForms("making").includes("make") && baseForms("cities").includes("city"));
  assert.ok(!baseForms("used").includes("us"));
});

test("odd input is safe", () => {
  for (const text of ["", "  ", "?!", "...", "🙂", "the a an"]) assert.deepEqual(writeGloss(text), [], text);
  assert.ok(writeGloss("word ".repeat(200)).flatMap((s) => s.tokens).length <= MAX_TEXT / 5);
  assert.equal(gloss("constructor toString __proto__", "ISL").includes("undefined"), false);
});
