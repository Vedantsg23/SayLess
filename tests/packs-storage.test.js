import assert from "node:assert/strict";
import { test } from "node:test";
import { FRAME_VALUES, POSITION_VALUES, WINDOW_FRAMES } from "../features.js";
import { BUILT_IN_PACKS, createPack, PackRegistry } from "../language-packs.js";
import { fromFile, mergeData, toFile } from "../storage.js";

const form = { code: "libras!", name: "Brazilian Sign Language", locale: "pt-br", words: "olá, obrigado, OLÁ", handedness: "1-Hand", staticSet: "one-handed" };

test("the eight built-in packs are complete", () => {
  assert.deepEqual(BUILT_IN_PACKS.map((p) => p.code), ["ASL", "ISL", "BSL", "AUSLAN", "JSL", "LSF", "DGS", "CSL"]);
  for (const p of BUILT_IN_PACKS) {
    assert.ok(p.words.length && p.locales.length && Object.keys(p.staticSigns).length, p.code);
  }
});

test("a custom pack is cleaned and cannot replace a built-in one", () => {
  const pack = createPack(form);
  assert.equal(pack.code, "LIBRAS");
  assert.deepEqual(pack.locales, ["pt-BR"]);
  assert.deepEqual(pack.words, ["OLÁ", "OBRIGADO"]);
  assert.equal(pack.staticSigns.A, "A");
  assert.throws(() => createPack({ ...form, locale: "not a locale" }), /voice locale/);
  assert.throws(() => createPack({ ...form, code: "!!" }), /code/);
  assert.throws(() => new PackRegistry([createPack({ ...form, code: "ASL" })]), /already exists/);
});

const sample = (id, label = "OLÁ") => ({ id, label, frames: Float32Array.from({ length: WINDOW_FRAMES * FRAME_VALUES }, (_, i) => Math.sin(i)) });

test("export and import return the same data", () => {
  const pack = createPack(form);
  const data = {
    code: pack.code, labels: ["CAFÉ"], sequences: [sample("a")],
    poses: [{ id: "p", label: "UM", vector: new Float32Array(POSITION_VALUES).fill(0.25) }],
    model: { labels: ["OLÁ", "(NO SIGN)"], nonManual: false, trainedAt: 5, samples: 1, accuracy: 0.9, validation: null }
  };
  const weights = [{ shape: [2, 2], values: Float32Array.from([1, 2, 3, 4]) }];
  const back = fromFile(JSON.parse(JSON.stringify(toFile(pack, data, weights))));
  assert.deepEqual(back.data, data);
  assert.deepEqual(back.weights, weights);
  assert.deepEqual(back.pack, pack);
});

test("bad files are refused", () => {
  const good = JSON.parse(JSON.stringify(toFile(createPack(form), { labels: [], sequences: [sample("a")], poses: [], model: null }, null)));
  assert.throws(() => fromFile({}), /not a SayLess/);
  assert.throws(() => fromFile({ ...good, version: 9 }), /version 9/);
  assert.throws(() => fromFile({ ...good, shape: { frames: 60 } }), /feature layout/);
  assert.throws(() => fromFile({ ...good, sequences: [{ id: "x", label: "A", data: "AAAA" }] }), /length/);
});

test("importing twice does not duplicate clips", () => {
  const one = { code: "X", labels: ["A"], sequences: [sample("a")], poses: [], model: null };
  const two = { ...one, labels: ["B"], sequences: [sample("a"), sample("b")] };
  const merged = mergeData(one, two);
  assert.deepEqual(merged.sequences.map((s) => s.id), ["a", "b"]);
  assert.deepEqual(merged.labels, ["A", "B"]);
});
