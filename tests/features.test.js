import assert from "node:assert/strict";
import { test } from "node:test";
import * as f from "../features.js";
import { handOf } from "./helpers.js";
import { HandSides, hasGraphicsCard } from "../vision.js";

const frame = (time, right, left = null) => ({ time, hands: { Left: left, Right: right }, nonManual: null });

test("normalisation ignores position and distance from the camera", () => {
  const near = f.normalizeHand(handOf("V", { x: 0.3, y: 0.4, size: 0.4 }).points);
  const far = f.normalizeHand(handOf("V", { x: 0.9, y: 0.8, size: 0.1 }).points);
  near.forEach((v, i) => assert.ok(Math.abs(v - far[i]) < 1e-5));
  let reach = 0;
  for (let i = 0; i < 21; i++) reach = Math.max(reach, Math.hypot(...near.subarray(i * 3, i * 3 + 3)));
  assert.ok(Math.abs(reach - 1) < 1e-5);
});

test("a single hand is zero-padded and keeps its slot", () => {
  const right = f.positionVector({ Left: null, Right: handOf("V") });
  assert.ok(right.subarray(0, 63).every((v) => v === 0));
  assert.ok(right.subarray(63).some((v) => v !== 0));
  const left = f.positionVector({ Left: handOf("V", { side: "Left" }), Right: null });
  assert.ok(left.subarray(63).every((v) => v === 0));
});

test("velocity records a hand that travels without changing shape", () => {
  const a = frame(0, handOf("B", { x: 0.4 }));
  const b = frame(33, handOf("B", { x: 0.45 }));
  const moved = f.frameVector(b, a);
  const still = f.frameVector(a, a);
  assert.equal(moved.length, f.FRAME_VALUES);
  assert.ok(f.motionEnergy(moved) > 0.05);
  assert.equal(f.motionEnergy(still), 0);
  assert.ok(moved[f.POSITION_VALUES + f.HAND_VALUES] > 0);
});

test("a hand entering the frame does not register as motion", () => {
  const vector = f.frameVector(frame(33, handOf("B")), frame(0, null));
  assert.equal(f.motionEnergy(vector), 0);
});

test("the resampler gives the same rate and speed at any camera FPS", () => {
  const run = (fps) => {
    const r = new f.FrameResampler();
    const ticks = [];
    for (let i = 0; i <= fps * 2; i++) {
      const t = (i * 1000) / fps;
      ticks.push(...r.push(frame(t, handOf("B", { x: 0.2 + t / 4000 }))));
    }
    return ticks;
  };
  const counts = [15, 30, 60].map((fps) => run(fps).length);
  counts.forEach((n) => assert.ok(Math.abs(n - 60) <= 2, `got ${counts}`));
  const energy = [15, 30, 60].map((fps) => f.motionEnergy(run(fps)[20]));
  energy.forEach((e) => assert.ok(Math.abs(e - energy[1]) < 1e-3, `got ${energy}`));
});

test("the resampler restarts after a long gap instead of inventing motion", () => {
  const r = new f.FrameResampler();
  r.push(frame(0, handOf("B", { x: 0.2 })));
  const out = r.push(frame(3000, handOf("B", { x: 0.8 })));
  assert.equal(out.length, 1);
  assert.equal(f.motionEnergy(out[0]), 0);
});

test("the sliding window keeps the latest 30 frames", () => {
  const w = new f.SlidingWindow();
  for (let i = 0; i < 40; i++) w.push(new Float32Array(f.FRAME_VALUES).fill(i));
  assert.ok(w.full);
  const flat = w.flatten();
  assert.equal(flat[0], 10);
  assert.equal(flat.at(-1), 39);
});

test("facial cues: raised brows ask, a head shake negates", () => {
  const face = (brow, yaw) => {
    const v = new Float32Array(f.NON_MANUAL_VALUES);
    v[8] = brow;
    v[11] = yaw;
    return v;
  };
  const run = (at) => {
    const d = new f.CueDetector();
    let cue;
    for (let t = 0; t <= 1200; t += 100) cue = d.push(at(t), t);
    return cue;
  };
  assert.equal(run(() => face(0.1, 0)), "neutral");
  assert.equal(run(() => face(0.7, 0)), "question");
  assert.equal(run((t) => face(0.1, Math.sin(t / 110) * 0.15)), "negation");
  assert.equal(run((t) => face(0.1, t / 6000)), "neutral");
});

test("a hand keeps its side when the tracker misnames a frame", () => {
  const sides = new HandSides();
  const at = (x) => Array.from({ length: 21 }, (_, i) => ({ x: x + i * 0.005, y: 0.5 - i * 0.005, z: 0 }));
  const one = (side, x) => ({ Left: null, Right: null, [side]: { side, points: at(x) } });
  const names = ["Right", "Right", "Right", "Left", "Right", "Left", "Right"];
  names.forEach((name, i) => {
    const out = sides.push(one(name, 0.5 + i * 0.02), i * 33);
    assert.ok(out.Right && !out.Left, `frame ${i}`);
    assert.equal(out.Right.side, "Right");
  });
  // A wrong first guess is put right, and a second hand gets the free side.
  sides.reset();
  let out;
  for (let i = 0; i < 12; i++) out = sides.push(one(i < 2 ? "Left" : "Right", 0.5), i * 33);
  assert.ok(out.Right && !out.Left);
  out = sides.push({ Left: { side: "Left", points: at(1.2) }, Right: { side: "Right", points: at(0.5) } }, 12 * 33);
  assert.equal(out.Right.points[0].x, 0.5);
  assert.equal(out.Left.points[0].x, 1.2);
});

test("tracking uses the graphics card only when there is a real one", () => {
  const canvas = (gl) => ({ getContext: () => gl });
  const named = (name) => canvas({ RENDERER: 1, getParameter: () => name, getExtension: () => null });
  assert.equal(hasGraphicsCard(canvas(null)), false);
  assert.equal(hasGraphicsCard(named("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")), false);
  assert.equal(hasGraphicsCard(named("ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)")), false);
  assert.equal(hasGraphicsCard(named("llvmpipe, or similar")), false);
  assert.equal(hasGraphicsCard(named("ANGLE (Intel, Intel(R) UHD Graphics 620 Direct3D11 vs_5_0 ps_5_0, D3D11)")), true);
  assert.equal(hasGraphicsCard(named("Apple GPU")), true);
});
