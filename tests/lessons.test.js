import assert from "node:assert/strict";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { test } from "node:test";
import { BUILT_IN_PACKS } from "../language-packs.js";
import { handshape, joinSigns, poseAt, signSpan, spell } from "../lesson-player.js";
import { LESSONS, LEVELS, LICENSES, mediaUrl, sourcePage } from "../lessons.js";
import { BUILT_IN_WORDS } from "../lstm-model.js";
import { creditsFor, meaningOf, signFor, SIGNED, SIGNS, SOURCES } from "../signs.js";

const signsOf = (code) => LESSONS[code].units.flatMap((unit) => unit.signs);
const folder = (code) => new URL(`../assets/signs/${code.toLowerCase()}/`, import.meta.url);
const motion = (code, id) => JSON.parse(readFileSync(new URL(`${id}.json`, folder(code))));
const tokensOf = (item) => (item.kind === "talk" ? item.lines : [item]).flatMap((line) => line.tokens);

test("every built-in language has a lesson", () => {
  assert.deepEqual(Object.keys(LESSONS).sort(), BUILT_IN_PACKS.map((p) => p.code).sort());
  for (const code of Object.keys(LESSONS)) assert.ok(signsOf(code).length >= 20, code);
});

test("every sign has something to show and a credit", () => {
  for (const [code, lesson] of Object.entries(LESSONS)) {
    for (const unit of lesson.units) {
      assert.equal(new Set(unit.signs.map((s) => s.label)).size, unit.signs.length, `${code} ${unit.id} repeats a label`);
      for (const sign of unit.signs) {
        const name = `${code} ${unit.id} ${sign.label}`;
        if (sign.kind === "text") {
          assert.ok(sign.how && (unit.source ?? lesson.textSource), name);
        } else if (sign.kind === "motion") {
          assert.ok(signFor(code, sign.motion), name);
        } else if (sign.kind === "sentence" || sign.kind === "talk") {
          for (const token of tokensOf(sign)) {
            assert.ok(token.letters || signFor(code, token.gloss), `${name}: no sign for ${token.gloss}`);
            assert.ok(["up", "down", "shake", undefined].includes(token.face) && meaningOf(code, token), name);
          }
          assert.ok(lesson.textSource, name);
        } else {
          assert.ok(["image", "video", "clip"].includes(sign.kind) && sign.by && LICENSES[sign.license], name);
          assert.ok((sign.src ? existsSync(new URL(`../${sign.src}`, import.meta.url)) : URL.canParse(mediaUrl(sign))) && URL.canParse(sourcePage(sign)), name);
        }
      }
    }
  }
});

test("every language runs from its alphabet to its sentences without going back a level", () => {
  for (const [code, { units }] of Object.entries(LESSONS)) {
    const levels = units.map((unit) => unit.level);
    assert.deepEqual(levels, [...levels].sort(), code);
    assert.ok(levels.every((level) => LEVELS.some((l) => l.id === level)) && levels[0] === 1 && levels.includes(4), code);
    assert.equal(new Set(units.map((unit) => unit.id)).size, units.length, code);
  }
  assert.deepEqual([...new Set(LESSONS.ASL.units.map((unit) => unit.level))], [1, 2, 3, 4, 5]);
});

for (const code of SIGNED) {
  test(`${code} recorded signs match their files`, () => {
    const signs = Object.values(SIGNS[code]);
    const ids = new Set(signs.map((s) => s.id));
    assert.deepEqual(readdirSync(folder(code)).sort(), [...ids].map((id) => `${id}.json`).sort());
    for (const { by } of signs) assert.ok(SOURCES[by].by && (by === "drawn" || LICENSES[SOURCES[by].license]), by);
    for (const id of ids) {
      const { body, main, other, face } = motion(code, id);
      assert.ok(body.length >= 6 && main.length === body.length && face > 0, id);
      assert.ok(main.filter(Boolean).length > body.length * 0.75, `${id} loses the signing hand`);
      assert.ok(body.every((f) => f.length === 14) && [...main, ...(other ?? [])].every((f) => !f || f.length === 63), id);
      const [start, end] = signSpan({ body, main });
      assert.ok(end - start >= 4 && main[start] && main[end], `${id} has no clear middle`);
    }
  });
}

test("a sentence is one unbroken movement, and every frame knows its sign and face", () => {
  const parts = [{ sign: motion("ASL", "you") }, { sign: motion("ASL", "want"), face: "up" }, { sign: motion("ASL", "coffee"), face: "up" }];
  const frames = joinSigns(parts);
  assert.deepEqual([...new Set(frames.map((f) => f.index))], [0, 1, 2]);
  assert.equal(frames[0].brows, 0);
  assert.equal(frames.at(-1).brows, 1);
  for (let i = 1; i < frames.length; i++) {
    const step = Math.hypot(frames[i].body[8] - frames[i - 1].body[8], frames[i].body[9] - frames[i - 1].body[9]);
    assert.ok(step < 75, `the hand jumps ${Math.round(step)} at frame ${i}`);
  }
});

test("a spelled word shows its letters in order, digits included", () => {
  const alphabet = JSON.parse(readFileSync(new URL("../assets/models/asl-poses.json", import.meta.url)));
  const sign = spell([..."JAZZ6"], { ...alphabet, 6: handshape(motion("ASL", "6")) });
  assert.equal(sign.letters.filter((l, i) => l !== sign.letters[i - 1]).join(""), "JAZ6");
  assert.ok(sign.main.every((hand) => hand.length === 63 && hand.every(Number.isFinite)));
  assert.equal(sign.main.length, sign.body.length);
});

test("credits name each source once", () => {
  const names = creditsFor("ASL", [{ gloss: "YOU" }, { gloss: "MY" }, { gloss: "ANNA", letters: ["A"] }, { gloss: "X", missing: true }]);
  assert.deepEqual(names, [SOURCES.signmatic, SOURCES.letters]);
});

test("the ASL lesson holds the whole alphabet", () => {
  assert.equal(LESSONS.ASL.units[0].signs.map((s) => s.label).join(""), "ABCDEFGHIJKLMNOPQRSTUVWXYZ");
});

test("ready-made words that are taught can be practised with the camera", () => {
  const taught = signsOf("ASL").map((s) => s.label);
  assert.ok(BUILT_IN_WORDS.ASL.some((word) => taught.includes(word)));
});

test("poses between two frames are blended, and a hidden hand stays hidden", () => {
  const sign = { body: [Array(14).fill(0), Array(14).fill(10)], main: [Array(63).fill(0), Array(63).fill(4)], other: [0, 0] };
  const pose = poseAt(sign, 0.5);
  assert.deepEqual(pose.body[0], { x: 5, y: 5 });
  assert.deepEqual(pose.main[20], { x: 2, y: 2, z: 2 });
  assert.equal(pose.other, null);
  assert.deepEqual(poseAt(sign, 99).body[6], { x: 10, y: 10 });
});
