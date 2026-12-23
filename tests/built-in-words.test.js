import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BUILT_IN_PACKS } from "../language-packs.js";
import { BACKGROUND, BUILT_IN_WORDS, foldOthers, inputSize, mergeReadings } from "../lstm-model.js";
import { fromBase64, fromHalfBase64 } from "../storage.js";

const lstmShapes = ({ labels: { length: n }, units: [first, second] = [64, 32] }, inputs) => [
  [inputs, first * 4], [first, first * 4], [first * 4],
  [first, second * 4], [second, second * 4], [second * 4], [second, 32], [32], [32, n], [n]
];
// Each layer has its filters and the two trained values of its normalization. The running averages come last.
const motionShapes = ({ labels, others, filters: f }, inputs) => [
  ...[[1, inputs], [5, f], [7, f], [9, f]].flatMap(([size, from]) => [[size, from, f], [f], [f]]),
  [f * 2, labels.length + others], [labels.length + others],
  ...Array(8).fill([f])
];

for (const [code, words] of Object.entries(BUILT_IN_WORDS)) {
  test(`${code} ready-made words match their file and the network`, () => {
    const file = JSON.parse(readFileSync(new URL(`../assets/models/${code.toLowerCase()}.json`, import.meta.url)));
    assert.deepEqual(file.labels, [...words, BACKGROUND]);
    assert.match(file.credit, /CC BY 4\.0/);
    const pack = BUILT_IN_PACKS.find((p) => p.code === code);
    for (const word of words) assert.ok(pack.words.includes(word), word);
    const inputs = inputSize({ oneHand: file.input === "one-hand" });
    assert.deepEqual(file.weights.map((w) => w.shape), file.network === "motion" ? motionShapes(file, inputs) : lstmShapes(file, inputs));
    for (const w of file.weights) (file.half ? fromHalfBase64 : fromBase64)(w.data, w.shape.reduce((a, b) => a * b, 1));
  });
}

test("half-size numbers are read back", () => {
  // 1, -2, 0.333, 0 and the smallest number, as IEEE half floats.
  const stored = btoa(String.fromCharCode(0x00, 0x3c, 0x00, 0xc0, 0x55, 0x35, 0x00, 0x00, 0x01, 0x00));
  assert.deepEqual([...fromHalfBase64(stored, 5)].map((v) => Number(v.toFixed(9))), [1, -2, 0.333251953, 0, 0.00000006].map((v) => Number(v.toFixed(9))));
  assert.throws(() => fromHalfBase64(stored, 4));
  assert.throws(() => fromHalfBase64(btoa(String.fromCharCode(0x00, 0x7c))));
});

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

test("scores of signs to ignore count as no sign", () => {
  assert.deepEqual([...foldOthers([0.5, 0.125, 0.25, 0.125], 2)], [0.5, 0.5]);
  assert.deepEqual([...foldOthers([0.75, 0.25], 2)], [0.75, 0.25]);
});
