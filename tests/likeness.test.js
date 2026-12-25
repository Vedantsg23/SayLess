// Signs that are held still or made slowly.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { SignChecker } from "../checker.js";
import { doubleSpeed, FRAME_VALUES, POSITION_VALUES, SlidingWindow } from "../features.js";
import { BUILT_IN_PACKS } from "../language-packs.js";
import { handAdvice, Likeness, momentsOf } from "../likeness.js";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const sign = (id) => json(`../assets/signs/asl/${id}.json`);

/** The hand of the figure as a learner close to a laptop would copy it: tilted, higher up and further out. */
function copied(id, { tilt = 0.2, out = 0.9, up = 1 } = {}) {
  const { points: hand, face } = momentsOf(sign(id)).moments[6];
  const [wrist] = hand;
  const [c, s] = [Math.cos(tilt), Math.sin(tilt)];
  return {
    face,
    points: hand.map((p) => ({
      x: wrist.x + (p.x - wrist.x) * c - (p.y - wrist.y) * s - out * face.width,
      y: wrist.y + (p.x - wrist.x) * s + (p.y - wrist.y) * c - up * face.width,
      z: p.z
    }))
  };
}
const held = copied("i");
const { points } = held;
const ASL = BUILT_IN_PACKS.find((p) => p.code === "ASL");

function hold(watcher, ms, { from = 0, face = held.face, side = "Right" } = {}) {
  for (let time = from; time <= from + ms; time += 33) {
    const { match } = watcher.push({ time, aspect: 1.78, face, hands: { Left: null, Right: null, [side]: { side, points } } });
    if (match) return time - from;
  }
  return null;
}
const watch = (id) => Object.assign(new Likeness(), { example: momentsOf(sign(id)) });

test("a learner's pointing hand counts as I when it is held, and not as other signs", () => {
  const ms = hold(watch("i"), 2000);
  assert.ok(ms >= 550 && ms < 800, `after ${ms} ms`);
  for (const id of ["thirsty", "you", "water", "hello"]) assert.equal(hold(watch(id), 3000), null, id);
});

test("a held pose does not need the face, and a short glimpse is not enough", () => {
  assert.ok(hold(watch("i"), 2000, { face: null }) !== null);
  assert.equal(hold(watch("i"), 400), null);
});

test("the pose that just counted has to change before it counts again", () => {
  const watcher = watch("i");
  hold(watcher, 2000);
  watcher.reset(watcher.poses);
  assert.equal(hold(watcher, 2000, { from: 3000 }), null);
  for (let time = 5033; time < 5400; time += 33) watcher.push({ time, face: held.face, hands: { Left: null, Right: null } });
  assert.ok(hold(watcher, 2000, { from: 5400 }) !== null);
});

test("a moving sign counts at any speed, but not when it is held still or made backwards", () => {
  const { moments, still, oneWay } = momentsOf(sign("tomorrow"));
  assert.ok(!still && oneWay);
  const make = (list, step) => {
    const watcher = watch("tomorrow");
    return list.some((m, i) => {
      return watcher.push({ time: i * step, face: m.face, hands: { Left: null, Right: { side: "Right", points: m.points } } }).match;
    });
  };
  assert.ok(make(moments, 70), "quick");
  assert.ok(make(moments, 300), "slow");
  assert.ok(!make(Array(30).fill(moments[5]), 70), "still");
  assert.ok(!make(moments.toReversed(), 100), "backwards");
});

test("advice about the hand names the finger that is wrong", () => {
  const letters = json("./letter-samples.json").held;
  const shape = (l) => letters[l].map(([x, y, z]) => ({ x, y, z }));
  assert.match(handAdvice(shape("D"), shape("V")), /Straighten your middle finger/);
  assert.match(handAdvice(shape("V"), shape("D")), /Fold your middle finger/);
  assert.match(handAdvice(shape("S"), shape("B")), /Open your hand/);
  assert.equal(handAdvice(shape("B"), shape("B")), null);
});

test("the checker counts the held sign, also while the network is still loading", async (t) => {
  t.after(((before) => () => { globalThis.fetch = before; })(globalThis.fetch));
  globalThis.fetch = async (path) => ({ ok: true, json: async () => json(`../${path}`) });
  let accepted = null;
  const checker = new SignChecker({ builtIn: new Map() }, { onaccept: (item) => { accepted = item.label; }, onhint: () => {} });
  checker.setPack(ASL);
  checker.expect({ label: "I", kind: "motion" });
  await new Promise((resolve) => setTimeout(resolve, 20));
  for (let time = 0; time < 1500 && !accepted; time += 33) checker.push({ time, aspect: 1.78, face: held.face, hands: { Left: null, Right: { side: "Right", points } }, nonManual: null });
  assert.equal(accepted, "I");
});

test("double speed keeps every second frame and the whole distance travelled", () => {
  const long = new SlidingWindow(60);
  for (let i = 0; i < 60; i++) long.push(new Float32Array(FRAME_VALUES).fill(i / 60, 0, POSITION_VALUES).fill(0.1, POSITION_VALUES, POSITION_VALUES * 2), null);
  const quick = doubleSpeed(long);
  assert.ok(quick.full);
  assert.ok(Math.abs(quick.frames.at(-1)[0] - 59 / 60) < 1e-6);
  assert.ok(Math.abs(quick.frames[0][0] - 1 / 60) < 1e-6);
  assert.ok(Math.abs(quick.frames[10][POSITION_VALUES] - 0.2) < 1e-6);
});
