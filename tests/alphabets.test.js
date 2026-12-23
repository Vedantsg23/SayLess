import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { positionVector } from "../features.js";
import { cleanGloss } from "../gloss-translator.js";
import { BUILT_IN_PACKS } from "../language-packs.js";
import { drawsLetter, KNOWN_LETTERS, LETTER_MODELS, LetterReader } from "../letter-model.js";
import { StrokeDecoder } from "../letter-motion.js";
import { classifyStatic, PoseKNN } from "../static-classifier.js";
import { areTogether, TwoHandReader } from "../two-hand-model.js";
import { handOf } from "./helpers.js";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const samples = json("./alphabet-samples.json");
const asl = new LetterReader(json("../assets/models/asl-letters.json"));
const reader = (code) => {
  const file = json(`../${LETTER_MODELS[code]}`);
  return file.pair ? new TwoHandReader(file) : new LetterReader(file, file.strokes === "ASL" ? asl : null);
};
const readers = Object.fromEntries(Object.keys(LETTER_MODELS).map((code) => [code, reader(code)]));

const OTHER = { Left: "Right", Right: "Left" };
const none = () => ({ Left: null, Right: null });
/** Hands from a sample, or the same hands of a signer who swaps left and right. */
function handsOf(sample, mirror = false) {
  const hands = none();
  for (const [name, points] of sample) {
    let side = mirror ? OTHER[name] : name;
    if (hands[side]) side = OTHER[side];
    hands[side] = { side, points: points.map(([x, y, z]) => ({ x: mirror ? 1 - x : x, y, z })) };
  }
  return hands;
}
const read = (code, hands, time = null) =>
  classifyStatic(hands, positionVector(hands), BUILT_IN_PACKS.find((p) => p.code === code), new PoseKNN(), readers[code], time);

test("every language has an alphabet file", () => {
  assert.deepEqual(Object.keys(LETTER_MODELS).sort(), BUILT_IN_PACKS.map((p) => p.code).sort());
  for (const path of Object.values(LETTER_MODELS)) assert.ok(existsSync(new URL(`../${path}`, import.meta.url)), path);
});

test("the lists of known letters match what the files read", () => {
  for (const [code, letters] of Object.entries(KNOWN_LETTERS)) {
    const drawn = readers[code].drawn.filter((l) => !readers[code].labels.includes(l));
    assert.deepEqual([...readers[code].labels, ...drawn].filter(Boolean).sort(), [...letters].sort(), code);
    for (const l of ["J", "Z"]) assert.equal(drawsLetter(code, l), readers[code].drawn.includes(l), `${code} ${l}`);
  }
});

for (const code of ["ISL", "BSL", "DGS"]) {
  test(`photographed hands are read as their ${code} letter, also when left and right are swapped`, () => {
    for (const [letter, sample] of Object.entries(samples[code])) {
      for (const mirror of [false, true]) {
        const reading = read(code, handsOf(sample, mirror));
        assert.equal(reading?.label, letter);
        assert.ok(reading.confidence >= 0.8, `${letter} ${reading.confidence}`);
      }
    }
  });
}

test("Auslan reads the British alphabet", () => {
  assert.equal(LETTER_MODELS.AUSLAN, LETTER_MODELS.BSL);
  assert.equal(read("AUSLAN", handsOf(samples.BSL.B)).label, "B");
});

test("two hands that are apart are not read as one letter", () => {
  const hands = { Left: handOf("FIST", { side: "Left", x: 0.3 }), Right: handOf("V", { side: "Right", x: 1.1 }) };
  assert.equal(areTogether(hands), false);
  assert.equal(areTogether(handsOf(samples.ISL.A)), true);
});

test("a hand that hides behind the other does not turn the letter into a one-handed one", () => {
  const together = handsOf(samples.ISL.X);
  const left = { ...none(), Left: together.Left };
  read("ISL", together, 1000);
  assert.equal(read("ISL", left, 1100), null);
  assert.equal(read("ISL", left, 3000), null);
  // Somewhere else, or much later, the same hand is a sign of its own.
  const one = handsOf(samples.ISL.V);
  const [side] = Object.keys(one).filter((s) => one[s]);
  const moved = { ...none(), [side]: { ...one[side], points: one[side].points.map((p) => ({ ...p, x: p.x + 1 })) } };
  assert.equal(read("ISL", moved, 3000)?.label, "V");
  assert.equal(read("ISL", one, 9000)?.label, "V");
});

test("only alphabets with drawn letters wait for a stroke", () => {
  const drawn = json("./letter-samples.json").drawn.J;
  const strokes = (code) => {
    const decoder = new StrokeDecoder();
    return drawn.frames.map(([time, points]) => decoder.push({
      time, hands: { ...none(), Right: { side: "Right", points: points.map(([x, y, z]) => ({ x, y, z })) } }
    }, readers[code])?.label).filter(Boolean);
  };
  for (const code of ["ASL", "DGS", "LSF"]) {
    assert.deepEqual(readers[code].drawn, ["J", "Z"], code);
    assert.deepEqual(strokes(code), ["J"], code);
  }
  for (const code of ["ISL", "BSL", "JSL", "CSL"]) {
    assert.deepEqual(readers[code].drawn, [], code);
    assert.deepEqual(strokes(code), [], code);
  }
});

test("handshapes that languages share are read as each one's own letter", () => {
  const german = (letter) => handsOf(samples.DGS[letter]);
  const expected = { LSF: { A: "A", L: "L", W: "W" }, JSL: { A: "あ", X: "ぬ", R: "ら" }, CSL: { X: "J", R: "X", T: "R" } };
  for (const [code, letters] of Object.entries(expected)) {
    for (const [from, label] of Object.entries(letters)) assert.equal(read(code, german(from))?.label, label, `${code} ${from}`);
  }
});

test("the German SCH joins the letters around it", () => {
  assert.equal(cleanGloss(["SCH", "U", "L", "E"]), "SCHULE");
});
