import assert from "node:assert/strict";
import { test } from "node:test";
import { BUILT_IN_PACKS } from "../language-packs.js";
import { positionVector } from "../features.js";
import { classifyRules, classifyStatic, PoseKNN } from "../static-classifier.js";
import { SimulatedSource } from "../sim-source.js";
import { handOf, POSES } from "./helpers.js";

const pack = (code) => BUILT_IN_PACKS.find((p) => p.code === code);
const only = (hand) => ({ Left: null, Right: null, [hand.side]: hand });

test("every built-in shape is read on either hand, turned or tilted", () => {
  for (const shape of Object.keys(POSES).filter((s) => s !== "POINT")) {
    for (const side of ["Left", "Right"]) {
      for (const place of [{}, { yaw: 0.35 }, { yaw: -0.35 }, { pitch: 0.3 }, { size: 0.08 }, { roll: 12 }]) {
        const result = classifyRules(only(handOf(shape, { ...place, side })), pack("ASL"));
        assert.equal(result?.label, shape === "FIST" ? "S" : shape, `${side} ${shape} ${JSON.stringify(place)}`);
        assert.ok(result.confidence >= 0.8, `${shape} ${result.confidence}`);
      }
    }
  }
});

test("a shape no language uses is rejected", () => {
  assert.equal(classifyRules(only(handOf("POINT")), pack("ASL")), null);
  assert.equal(classifyRules({ Left: null, Right: null }, pack("ASL")), null);
});

test("packs map the same shape to their own token", () => {
  assert.equal(classifyRules(only(handOf("A")), pack("JSL")).label, "あ");
  assert.equal(classifyRules(only(handOf("THUMBS UP")), pack("CSL")).label, "A");
  assert.equal(classifyRules(only(handOf("THUMBS UP")), pack("BSL")).label, "GOOD");
  assert.equal(classifyRules(only(handOf("L")), pack("BSL")), null);
});

test("two-handed vowels are read for BSL, Auslan and ISL", () => {
  for (const code of ["BSL", "AUSLAN", "ISL"]) {
    const source = new SimulatedSource(() => 0.5);
    source.setPack(pack(code));
    source.frame(0);
    ["A", "E", "I", "O", "U"].forEach((letter, i) => {
      const { hands } = source.frame(i * 1880 + 700);
      assert.equal(classifyRules(hands, pack(code))?.label, letter, `${code} ${letter}`);
    });
  }
});

test("namaste needs both palms together", () => {
  const near = { Left: handOf("B", { side: "Left", x: 0.53 }), Right: handOf("B", { x: 0.47 }) };
  const apart = { Left: handOf("B", { side: "Left", x: 0.9 }), Right: handOf("B", { x: 0.2 }) };
  assert.equal(classifyRules(near, pack("ISL"))?.label, "NAMASTE");
  assert.notEqual(classifyRules(apart, pack("ISL"))?.label, "NAMASTE");
});

test("KNN learns a new pose, tolerates variation and rejects others", () => {
  const vectorOf = (shape, place) => positionVector(only(handOf(shape, place)));
  const knn = new PoseKNN();
  knn.load([-0.1, -0.05, 0, 0.05, 0.1].map((yaw) => ({ label: "ONE", vector: vectorOf("POINT", { yaw }) })));
  const hands = only(handOf("POINT", { yaw: 0.07, size: 0.3 }));
  const result = classifyStatic(hands, positionVector(hands), pack("ASL"), knn);
  assert.equal(result.label, "ONE");
  assert.ok(result.confidence > 0.8);
  assert.equal(knn.classify(vectorOf("OPEN PALM")), null);
  assert.equal(knn.classify(positionVector(only(handOf("POINT", { side: "Left" })))), null);
});

test("with both hands up, either hand can sign a letter", () => {
  const both = (left, right) => ({ Left: handOf(left, { x: 0.4, y: 0.5, side: "Left" }), Right: handOf(right, { x: 0.9, y: 0.5, side: "Right" }) });
  const same = classifyRules(both("L", "L"), pack("ASL"));
  assert.equal(same.label, "L");
  assert.equal(same.side, null);
  assert.equal(classifyRules(both("POINT", "Y"), pack("ASL")).side, "Right");
  assert.equal(classifyRules(both("Y", "POINT"), pack("ASL")).side, "Left");
  assert.equal(classifyRules(both("L", "Y"), pack("ASL")), null, "two clear but different letters are not guessed");
  const raised = { ...both("L", "Y"), Right: handOf("Y", { x: 0.9, y: 0.1, side: "Right" }) };
  assert.equal(classifyRules(raised, pack("ASL")).label, "Y");
});
