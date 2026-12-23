import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { BUILT_IN_PACKS } from "../language-packs.js";
import { poseAt } from "../lesson-player.js";
import { LESSONS, LICENSES, mediaUrl, sourcePage } from "../lessons.js";
import { BUILT_IN_WORDS } from "../lstm-model.js";

const signsOf = (code) => LESSONS[code].units.flatMap((unit) => unit.signs);
const motionFile = (code) => JSON.parse(readFileSync(new URL(`../assets/lessons/${code.toLowerCase()}.json`, import.meta.url)));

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
          assert.ok(sign.how && lesson.textSource, name);
        } else if (sign.kind === "motion") {
          assert.ok(LICENSES[lesson.motion.license], name);
        } else {
          assert.ok(["image", "video", "clip"].includes(sign.kind) && sign.by && LICENSES[sign.license], name);
          assert.ok(URL.canParse(mediaUrl(sign)) && URL.canParse(sourcePage(sign)), name);
        }
      }
    }
  }
});

for (const code of ["ASL", "ISL"]) {
  test(`${code} moving signs match their file`, () => {
    const file = motionFile(code);
    assert.match(file.credit, /CC BY 4\.0/);
    const wanted = signsOf(code).filter((s) => s.kind === "motion").map((s) => s.motion);
    assert.deepEqual([...wanted].sort(), Object.keys(file.signs).sort());
    for (const id of wanted) {
      const { body, main, other, face } = file.signs[id];
      assert.ok(body.length >= 6 && main.length === body.length && face > 0, id);
      assert.ok(main.filter(Boolean).length > body.length * 0.8, `${id} loses the signing hand`);
      assert.ok(body.every((f) => f.length === 14) && [...main, ...(other ?? [])].every((f) => !f || f.length === 63), id);
    }
  });
}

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
