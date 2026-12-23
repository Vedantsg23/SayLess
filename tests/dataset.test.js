import assert from "node:assert/strict";
import { test } from "node:test";
import { FRAME_VALUES, MANUAL_VALUES, WINDOW_FRAMES } from "../features.js";
import { BACKGROUND, meanEnergy, prepareDataset, selectFeatures, shiftSequence } from "../lstm-model.js";
import { handOf, record } from "./helpers.js";

const wave = () => record((t) => ({ Left: null, Right: handOf("OPEN PALM", { x: 0.5 + Math.sin(t / 150) * 0.12 }) }));
const held = () => record(() => ({ Left: null, Right: handOf("I LOVE YOU") }));
const many = (label, make, n) => Array.from({ length: n }, () => ({ label, frames: make() }));

test("signs with too few clips are left out and background is added", () => {
  const { labels, train } = prepareDataset([...many("HELLO", wave, 4), ...many("YES", wave, 2)]);
  assert.deepEqual(labels, ["HELLO", BACKGROUND]);
  assert.ok(train.some((s) => s.label === BACKGROUND));
  assert.ok(train.every((s) => s.frames.length === WINDOW_FRAMES * FRAME_VALUES));
});

test("validation clips are never augmented into training", () => {
  const clips = many("HELLO", wave, 10);
  const { train, validation } = prepareDataset(clips);
  assert.equal(validation.length, 2);
  for (const v of validation) assert.ok(!train.some((t) => t.frames === v.frames));
});

test("a sign that is held still is not taught as background", () => {
  const { train } = prepareDataset(many("I LOVE YOU", held, 6));
  const background = train.filter((s) => s.label === BACKGROUND);
  assert.ok(background.every((s) => s.frames.every((v) => v === 0)));
});

test("shifting a clip holds the edge frame without motion", () => {
  const clip = wave();
  const shifted = shiftSequence(clip, 10);
  assert.deepEqual(shifted.subarray(0, 126), clip.subarray(0, 126));
  assert.ok(shifted.subarray(126, 252).every((v) => v === 0));
  assert.deepEqual(shifted.subarray(20 * FRAME_VALUES, 21 * FRAME_VALUES), clip.subarray(10 * FRAME_VALUES, 11 * FRAME_VALUES));
  assert.ok(meanEnergy(shifted) < meanEnergy(clip));
});

test("model inputs scale velocity and leave positions and the clip alone", () => {
  const clip = new Float32Array(WINDOW_FRAMES * FRAME_VALUES).fill(0.05);
  const input = selectFeatures(clip, MANUAL_VALUES);
  assert.equal(input.length, WINDOW_FRAMES * MANUAL_VALUES);
  assert.equal(input[125], clip[0]);
  assert.ok(Math.abs(input[126] - 0.5) < 1e-6);
  assert.equal(clip[126], clip[0]);
});
