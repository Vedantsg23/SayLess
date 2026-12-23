import assert from "node:assert/strict";
import { test } from "node:test";
import { DynamicDecoder, HoldDecoder, MotionGate } from "../decoder.js";

const hold = (label, confidence = 0.95) => ({ label, confidence });

test("a pose commits once after 800 ms and again only after release", () => {
  const d = new HoldDecoder();
  const commits = [];
  const feed = (from, to, reading) => {
    for (let t = from; t < to; t += 33) {
      const { commit } = d.push(reading, 0.8, t);
      if (commit) commits.push([commit, t]);
    }
  };
  feed(0, 3000, hold("L"));
  assert.equal(commits.length, 1);
  assert.ok(commits[0][1] >= 800 && commits[0][1] < 850);
  feed(3000, 3500, null);
  feed(3500, 4500, hold("L"));
  assert.equal(commits.length, 2);
});

test("a dropped frame does not restart the hold, low confidence never commits", () => {
  const d = new HoldDecoder();
  let committed = null;
  for (let t = 0; t < 900; t += 33) committed ??= d.push(t % 330 === 0 && t ? null : hold("V"), 0.8, t).commit;
  assert.equal(committed, "V");
  const weak = new HoldDecoder();
  for (let t = 0; t < 2000; t += 33) assert.equal(weak.push(hold("V", 0.6), 0.8, t).commit, null);
});

test("a word needs five agreeing predictions, and counts again only after it has ended", () => {
  const d = new DynamicDecoder({ ignore: "(NO SIGN)" });
  const labels = ["HELLO", "(NO SIGN)"];
  const commits = [];
  const feed = (from, to, row) => {
    for (let t = from; t < to; t += 66) if (d.push(row, labels, 0.8, t).commit) commits.push(t);
  };
  feed(0, 3300, [0.95, 0.05]);
  assert.deepEqual(commits, [264]);
  feed(3300, 3900, [0.05, 0.95]);
  feed(3900, 4500, [0.95, 0.05]);
  assert.equal(commits.length, 2);
});

test("a different word can follow sooner than the same word again", () => {
  const d = new DynamicDecoder({ ignore: "(NO SIGN)" });
  const labels = ["WANT", "WATER", "(NO SIGN)"];
  const commits = [];
  for (let t = 0; t < 1400; t += 66) {
    const { commit } = d.push(t < 400 ? [0.95, 0, 0.05] : [0, 0.95, 0.05], labels, 0.8, t);
    if (commit) commits.push([commit, t]);
  }
  assert.deepEqual(commits.map(([word]) => word), ["WANT", "WATER"]);
  assert.ok(commits[1][1] - commits[0][1] >= 700 && commits[1][1] - commits[0][1] < 1000);
});

test("scores from before a rest do not add the last word again", () => {
  const d = new DynamicDecoder({ ignore: "(NO SIGN)" });
  const labels = ["PLEASE", "(NO SIGN)"];
  const commits = [];
  const feed = (from, to, row) => {
    for (let t = from; t < to; t += 66) if (d.push(row, labels, 0.7, t).commit) commits.push(t);
  };
  feed(0, 900, [0.95, 0.05]);
  feed(3000, 3600, [0.1, 0.9]);
  assert.equal(commits.length, 1);
});

test("the background class is never spoken and one spike is not enough", () => {
  const d = new DynamicDecoder({ ignore: "(NO SIGN)" });
  const labels = ["HELLO", "(NO SIGN)"];
  for (let i = 0; i < 20; i++) {
    const row = i === 10 ? [0.99, 0.01] : [0.02, 0.98];
    assert.equal(d.push(row, labels, 0.8, i * 66).commit, null);
  }
});

test("the motion gate opens on movement and settles after it ends", () => {
  const g = new MotionGate();
  for (let t = 0; t < 500; t += 33) assert.equal(g.push(0.01, t), false);
  for (let t = 500; t < 1000; t += 33) g.push(0.2, t);
  assert.equal(g.moving, true);
  g.push(0, 1010);
  assert.equal(g.moving, true);
  for (let t = 1043; t < 2200; t += 33) g.push(0, t);
  assert.equal(g.moving, false);
});

test("a hold survives shaky confidence but never starts from it", () => {
  const shaky = (first) => {
    const hold = new HoldDecoder();
    const commits = [];
    for (let i = 0; i < 40; i++) {
      const { commit } = hold.push({ label: "D", confidence: i ? 0.6 : first }, 0.8, i * 33);
      if (commit) commits.push(commit);
    }
    return commits;
  };
  assert.deepEqual(shaky(0.9), ["D"]);
  assert.deepEqual(shaky(0.7), []);
});

test("a fairly clear letter of the alphabet is added after a longer hold", () => {
  const added = (confidence, source, options) => {
    const d = new HoldDecoder(options);
    for (let t = 0; t < 3000; t += 33) if (d.push({ label: "G", confidence, source }, 0.8, t).commit) return t;
    return null;
  };
  assert.ok(added(0.95, "letters") < 850);
  const slow = added(0.65, "letters");
  assert.ok(slow >= 2000 && slow < 2050);
  assert.equal(added(0.5, "letters"), null);
  assert.equal(added(0.65, "rule"), null);
  assert.equal(added(0.65, "letters", { unsure: 0 }), null);
});
