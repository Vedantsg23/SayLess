import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BUILT_IN_PACKS } from "../language-packs.js";
import { BACKGROUND, BUILT_IN_WORDS, inputSize, mergeReadings } from "../lstm-model.js";
import { fromBase64 } from "../storage.js";

for (const [code, words] of Object.entries(BUILT_IN_WORDS)) {
  test(`${code} ready-made words match their file and the network`, () => {
    const file = JSON.parse(readFileSync(new URL(`../assets/models/${code.toLowerCase()}.json`, import.meta.url)));
    assert.deepEqual(file.labels, [...words, BACKGROUND]);
    assert.match(file.credit, /CC BY 4\.0/);
    const pack = BUILT_IN_PACKS.find((p) => p.code === code);
    for (const word of words) assert.ok(pack.words.includes(word), word);
    const n = file.labels.length;
    const [first, second] = file.units ?? [64, 32];
    assert.deepEqual(file.weights.map((w) => w.shape), [
      [inputSize({ oneHand: file.input === "one-hand" }), first * 4], [first, first * 4], [first * 4],
      [first, second * 4], [second, second * 4], [second * 4], [second, 32], [32], [32, n], [n]
    ]);
    for (const w of file.weights) fromBase64(w.data, w.shape.reduce((a, b) => a * b, 1));
  });
}

const reading = (scores) => ({ labels: Object.keys(scores), probabilities: Object.values(scores) });
const builtIn = reading({ HELLO: 0.9, YES: 0.05, [BACKGROUND]: 0.05 });

test("ready-made words are read next to a user's model that sees nothing", () => {
  assert.deepEqual(mergeReadings(reading({ COFFEE: 0.1, HELLO: 0.2, [BACKGROUND]: 0.7 }), builtIn),
    reading({ COFFEE: 0.1, HELLO: 0.9, [BACKGROUND]: 0.05, YES: 0.05 }));
});

test("a user's own sign wins over a ready-made word that looks the same", () => {
  assert.deepEqual(mergeReadings(reading({ COFFEE: 0.85, [BACKGROUND]: 0.15 }), builtIn),
    reading({ COFFEE: 0.85, [BACKGROUND]: 0.05, HELLO: 0, YES: 0 }));
});

test("either model works on its own", () => {
  assert.equal(mergeReadings(builtIn, undefined), builtIn);
  assert.equal(mergeReadings(undefined, builtIn), builtIn);
});
