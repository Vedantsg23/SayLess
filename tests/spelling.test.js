import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { fitBones, placeHand, POSES, buildHand } from "../hand-model.js";
import { LetterReader } from "../letter-model.js";
import { StrokeDecoder } from "../letter-motion.js";
import { MAX_LETTERS, toLetters, WordSpeller } from "../spelling.js";

const load = (name) => JSON.parse(readFileSync(new URL(`../assets/models/${name}.json`, import.meta.url), "utf8"));
const alphabet = load("asl-poses");
const reader = new LetterReader(load("asl-letters"));
const handAt = ({ pose, move = [0, 0, 0] }) => ({
  side: "Right", points: placeHand({ roll: 0, ...pose }, { x: 0.5 + move[0] * 0.2, y: 0.5 - move[1] * 0.2, size: 0.2 })
});

test("typed text becomes letters the signer can spell", () => {
  assert.equal(toLetters(" José 2!"), "JOSE");
  assert.equal(toLetters("नमस्ते"), "");
  assert.equal(toLetters("a".repeat(40)).length, MAX_LETTERS);
});

test("the signer's held letters are read as themselves", () => {
  for (const letter of "ABCDEFGHIKLMNOPQRSTUVWXY") {
    const speller = new WordSpeller(alphabet, letter);
    assert.equal(reader.read(handAt(speller.at(500)))?.label, letter);
  }
});

test("the signer's J and Z are read as drawn letters", () => {
  for (const letter of "JZ") {
    const speller = new WordSpeller(alphabet, letter);
    const decoder = new StrokeDecoder();
    const found = [];
    for (let time = 0; time < alphabet[letter].ms + 600; time += 33) {
      const result = decoder.push({ time, hands: { Left: null, Right: handAt(speller.at(time)) } }, reader);
      if (result) found.push(result.label);
    }
    assert.deepEqual(found, [letter]);
  }
});

test("a word is spelled in order, and a double letter slides aside", () => {
  const speller = new WordSpeller(alphabet, "HELLO");
  const seen = [];
  for (let time = 0; time < speller.length; time += 40) {
    const { index } = speller.at(time);
    if (seen.at(-1) !== index) seen.push(index);
  }
  assert.deepEqual(seen, [0, 1, 2, 3, 4]);
  assert.equal(speller.at(speller.startOf(2)).move[0], 0);
  assert.ok(speller.at(speller.startOf(3)).move[0] < 0);
});

test("the hand never jumps between two frames", () => {
  const speller = new WordSpeller(alphabet, "JAZZY");
  let before = null;
  for (let time = 0; time < speller.length * 1.2; time += 16) {
    const { pose, move } = speller.at(time);
    const tip = buildHand(pose)[8].map((v, k) => v + move[k]);
    if (before) assert.ok(Math.hypot(...tip.map((v, k) => v - before[k])) < 0.35, `at ${time} ms`);
    before = tip;
  }
});

test("a tracked hand takes on the figure's proportions", () => {
  const open = buildHand(POSES["OPEN PALM"]);
  fitBones(open.map((p) => p.map((v) => v * 3))).forEach((p, i) => p.forEach((v, k) => assert.ok(Math.abs(v - open[i][k]) < 1e-9)));
});
