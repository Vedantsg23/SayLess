import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BUILT_IN_PACKS } from "../language-packs.js";
import { positionVector } from "../features.js";
import { LetterReader } from "../letter-model.js";
import { StrokeDecoder } from "../letter-motion.js";
import { classifyStatic, PoseKNN } from "../static-classifier.js";
import { handOf } from "./helpers.js";

const reader = new LetterReader(JSON.parse(readFileSync(new URL("../assets/models/asl-letters.json", import.meta.url), "utf8")));
const samples = JSON.parse(readFileSync(new URL("./letter-samples.json", import.meta.url), "utf8"));
const ASL = BUILT_IN_PACKS.find((p) => p.code === "ASL");
const point = ([x, y, z]) => ({ x, y, z });
const flip = (hand) => ({ side: hand.side === "Left" ? "Right" : "Left", points: hand.points.map((p) => ({ ...p, x: 1 - p.x })) });
const only = (hand) => ({ Left: null, Right: null, [hand.side]: hand });
const read = (hand) => classifyStatic(only(hand), positionVector(only(hand)), ASL, new PoseKNN(), reader);

const strokes = (sample, change = (h) => h) => {
  const decoder = new StrokeDecoder();
  return sample.frames
    .map(([time, points]) => decoder.push({ time, hands: only(change({ side: "Right", points: points.map(point) })) }, reader)?.label)
    .filter(Boolean);
};

test("the alphabet covers A to Z", () => {
  assert.deepEqual(reader.labels, [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ", ""]);
});

test("photographed hands are read as their letter, on either hand", () => {
  assert.equal(Object.keys(samples.held).length, 24);
  for (const [letter, points] of Object.entries(samples.held)) {
    const hand = { side: "Right", points: points.map(point) };
    for (const h of [hand, flip(hand)]) {
      const reading = read(h);
      assert.equal(reading?.label, letter, `${h.side} ${letter}`);
      assert.equal(reading.side, h.side);
      assert.ok(reading.confidence >= 0.8, `${letter} ${reading.confidence}`);
    }
  }
});

test("gestures are still read beside the alphabet", () => {
  for (const shape of ["OPEN PALM", "THUMBS UP", "I LOVE YOU"]) assert.equal(read(handOf(shape))?.label, shape);
  assert.equal(read(handOf("FIST")).label, "S");
});

test("J and Z are read once from filmed strokes, on either hand", () => {
  for (const letter of ["J", "Z"]) {
    assert.deepEqual(strokes(samples.drawn[letter]), [letter]);
    assert.deepEqual(strokes(samples.drawn[letter], flip), [letter]);
  }
});

test("holding the first pose of a stroke adds nothing", () => {
  for (const letter of ["J", "Z"]) {
    const [, points] = samples.drawn[letter].frames[0];
    assert.deepEqual(strokes({ frames: Array.from({ length: 90 }, (_, i) => [i * 33, points]) }), []);
  }
});

test("a damaged model file is refused", () => {
  const file = JSON.parse(readFileSync(new URL("../assets/models/asl-letters.json", import.meta.url), "utf8"));
  file.shape.layers[0].outputs++;
  assert.throws(() => new LetterReader(file), /damaged/);
});
