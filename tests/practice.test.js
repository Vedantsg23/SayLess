// Checking one expected sign, and going through a sentence with it.

import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { CameraCoach, SignChecker, exampleInputs, isRough, summarize, waysToCheck, whatToChange, wordFor } from "../checker.js";
import { BUILT_IN_PACKS } from "../language-packs.js";
import { LESSONS } from "../lessons.js";
import { LetterReader } from "../letter-model.js";
import { OTHER_OUTPUTS, otherScore } from "../lstm-model.js";
import { instruction, Practice, stepFor, stepsOf } from "../practice.js";
import { signFor } from "../signs.js";
import { WORD_VALUES } from "../word-input.js";

const json = (path) => JSON.parse(readFileSync(new URL(path, import.meta.url), "utf8"));
const pack = (code) => BUILT_IN_PACKS.find((p) => p.code === code);
const samples = json("./letter-samples.json");
const word = (label) => ({ label, kind: "motion" });

test("every ASL and ISL sign in the lessons can be checked in some way", () => {
  for (const code of ["ASL", "ISL"]) {
    for (const unit of LESSONS[code].units) {
      for (const item of unit.signs) {
        if (item.kind === "text") continue;
        const lines = item.kind === "talk" ? item.lines : [item];
        const steps = item.tokens || item.lines ? lines.flatMap((line) => stepsOf(code, line.tokens)) : [stepFor(item, unit.level)];
        for (const step of steps) assert.ok(waysToCheck(pack(code), step), `${code} ${unit.id} ${step.label}`);
      }
    }
  }
});

test("a sign is checked the way it is made", () => {
  assert.equal(waysToCheck(pack("ASL"), { label: "J", letter: true }), "stroke");
  assert.equal(waysToCheck(pack("ASL"), { label: "I", letter: true }), "pose");
  assert.equal(waysToCheck(pack("ASL"), word("I")), "word");
  assert.equal(waysToCheck(pack("ASL"), word("WATER")), "word");
  assert.equal(waysToCheck(pack("ASL"), word("GREEN")), "example");
  assert.equal(waysToCheck(pack("BSL"), { label: "THANK YOU", kind: "image" }), null);
  assert.equal(isRough(pack("ASL"), word("GREEN")), false);
  assert.equal(isRough(pack("ASL"), word("UNDERSTAND")), true);
});

test("lesson words find the name the network files them under", () => {
  assert.equal(wordFor("ASL", word("MOTHER")), "MOM");
  assert.equal(wordFor("ISL", word("MOTHER")), "MOTHER");
  assert.equal(wordFor("ISL", word("YOUR")), "YOU");
  assert.equal(wordFor("ASL", word("YOUR")), undefined, "YOUR is a flat hand in ASL, YOU a finger");
});

test("ignored outputs stand for lesson words that the shipped network has", () => {
  const { labels, others } = json("../assets/models/asl.json");
  for (const [label, index] of Object.entries(OTHER_OUTPUTS.ASL)) {
    assert.ok(signFor("ASL", label), label);
    assert.ok(index < others, label);
    assert.ok(!labels.includes(label), label);
  }
  assert.ok(Math.abs(otherScore([0, 0.3], 1, 0) - 1 / 1.7) < 1e-9);
  assert.equal(otherScore([0.9, 0], 1, 0), 0);
});

test("the example becomes network input that shows a moving hand near the face", () => {
  const inputs = exampleInputs(json("../assets/signs/asl/water.json"), false);
  assert.ok(inputs.length > 4 && inputs.length <= 12);
  assert.equal(inputs[0].length, 30 * WORD_VALUES);
  const { height, speed } = summarize(inputs[Math.floor(inputs.length / 2)]);
  assert.ok(height > 0 && height < 2.5, `WATER is made at the chin, not at ${height}`);
  assert.ok(speed > 0);
});

test("advice names the biggest difference", () => {
  const example = { height: 0.5, speed: 1, other: 1 };
  assert.match(whatToChange({ height: 0.5, speed: 1, other: 0 }, example), /both hands/);
  assert.match(whatToChange({ height: 3, speed: 1, other: 1 }, example), /higher/);
  assert.match(whatToChange({ height: -1.5, speed: 1, other: 1 }, example), /lower/);
  assert.match(whatToChange({ height: 0.6, speed: 0.1, other: 1 }, example), /movement bigger/);
  assert.equal(whatToChange({ height: 0.6, speed: 0.9, other: 1 }, example), null);
});

const hand = (points, side = "Right") => ({ side, score: 1, points: points.map(([x, y, z]) => ({ x, y, z })) });
const frameOf = (time, right = null) => ({ time, aspect: 4 / 3, hands: { Left: null, Right: right }, face: null });

test("the camera coach explains a missing hand, a dark room and a slow camera", () => {
  const coach = new CameraCoach();
  let tip = null;
  for (let t = 0; t <= 4000; t += 40) tip ??= coach.push(frameOf(t));
  assert.match(tip, /cannot see your hands/);
  coach.light = 20;
  assert.match(coach.push(frameOf(4040)), /too dark/);
  const slow = new CameraCoach();
  const tips = [];
  for (let t = 0; t <= 9000; t += 150) tips.push(slow.push(frameOf(t, hand(samples.held.A))));
  assert.equal(tips.filter(Boolean).length, 1, "said once, not all the time");
  assert.match(tips.find(Boolean), /7 pictures a second/);
});

test("a spelled word is practised letter by letter, and only the right letter counts", () => {
  const signed = [];
  let done = 0;
  const practice = new Practice({ builtIn: new Map() }, { onchange: () => {}, onstep: (step) => signed.push(step.label), ondone: () => done++ });
  practice.setPack(pack("ASL"));
  practice.checker.letters = new LetterReader(json("../assets/models/asl-letters.json"));
  practice.start(stepsOf("ASL", [{ gloss: "ABL", letters: ["A", "B", "L"] }]));
  let time = 0;
  const rest = (ms) => { for (const end = time + ms; time < end; time += 60) practice.push(frameOf(time)); };
  const show = (letter, ms) => { for (const end = time + ms; time < end; time += 60) practice.push(frameOf(time, letter && hand(samples.held[letter]))); };
  assert.match(instruction(pack("ASL"), practice.goal), /Hold A still/);
  rest(3300);
  assert.match(practice.message, /cannot see your hands/);
  show("B", 120);
  assert.doesNotMatch(practice.message, /cannot see/, "gone as soon as a hand is back");
  show("B", 1500);
  assert.deepEqual(signed, []);
  assert.match(practice.message, /looks like B/);
  show("A", 1200);
  assert.deepEqual(signed, ["A"]);
  show("B", 1200);
  assert.equal(practice.said, "AB");
  practice.next();
  assert.equal(done, 1, "the signer can go on without the camera");
  assert.deepEqual(signed, ["A", "B"]);
  assert.ok(practice.done);
});

test("the end of a sign that counted is not taken for a try at the next one", () => {
  const hints = [];
  const checker = new SignChecker({ builtIn: new Map() }, { onaccept: () => {}, onhint: (text) => hints.push(text) });
  checker.setPack(pack("ASL"));
  const input = new Float32Array(30 * WORD_VALUES);
  const tryIt = (since, now, other) => {
    checker.now = now;
    checker.attempt = { since, best: 0.2, input, other };
    checker.advise();
  };
  checker.expect(word("BATHROOM"));
  checker.now = 5000;
  checker.accept();
  checker.expect(word("WHERE"));
  tryIt(5400, 6300, "BATHROOM");
  tryIt(5400, 7900, "BATHROOM");
  assert.deepEqual(hints, []);
  tryIt(5400, 7900, "MILK");
  tryIt(8000, 9000, "BATHROOM");
  assert.equal(hints.length, 2);
  assert.match(hints[1], /more like BATHROOM/);
});
