import assert from "node:assert/strict";
import { test } from "node:test";
import { FrameResampler, HAND_VALUES, WINDOW_FRAMES } from "../features.js";
import { handPlaces, signingSide, WORD_VALUES, wordInput } from "../word-input.js";
import { handOf } from "./helpers.js";

const face = { x: 0.6, y: 0.3, width: 0.2 };

/** 30 steps of a wave. `flip` signs it with the left hand, `both` rests the other hand in view. */
function wave({ flip = false, both = false } = {}) {
  const resampler = new FrameResampler();
  const ticks = [];
  for (let t = 0; ticks.length < WINDOW_FRAMES; t += 1000 / 30) {
    const right = handOf("OPEN PALM", { x: 0.8 + Math.sin(t / 120) * 0.1, y: 0.5, size: 0.2 });
    const mirrored = { ...right, side: "Left", points: right.points.map((p) => ({ ...p, x: face.x * 2 - p.x })) };
    const rest = handOf("FIST", { x: flip ? 0.9 : 0.3, y: 0.9, size: 0.2, side: flip ? "Right" : "Left" });
    const hands = flip ? { Left: mirrored, Right: both ? rest : null } : { Left: both ? rest : null, Right: right };
    ticks.push(...resampler.ticks({ time: t, hands, face, nonManual: null }));
  }
  const used = ticks.slice(0, WINDOW_FRAMES);
  return { frames: used.map((t) => t.vector), places: used.map(handPlaces) };
}
const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) < 1e-3);

test("the moving hand is followed, whichever side it is on", () => {
  assert.equal(signingSide(wave({ both: true }).frames), 1);
  assert.equal(signingSide(wave({ flip: true, both: true }).frames), 0);
});

test("left hand, right hand and both hands in view give the network the same input", () => {
  const input = (options) => { const w = wave(options); return wordInput(w.frames, w.places); };
  const one = input();
  assert.equal(one.length, WINDOW_FRAMES * WORD_VALUES);
  assert.ok(near(one, input({ flip: true })), "left hand");
  assert.ok(near(one, input({ both: true })), "resting hand in view");
});

test("without a face the hand is still read, and its place is marked unknown", () => {
  const { frames } = wave();
  const row = wordInput(frames, frames.map(() => null)).subarray(0, WORD_VALUES);
  assert.deepEqual([...row.subarray(HAND_VALUES * 2)], [0, 0, 0, 1, 0]);
});
