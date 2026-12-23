// tools/train-words.js
// Trains the words that ship with a language, and measures them on people the
// model has never seen. It uses the app's own features, network and decoder, so
// the numbers describe what the studio does with the same hands.
//
//   npm install --no-save @tensorflow/tfjs-node@4.22.0
//   node tools/train-words.js landmarks.jsonl ASL out.json [--final]
//
// landmarks.jsonl comes from tools/extract-hands.py. A label that starts with ~
// is another sign, used to teach the model what to ignore. With --final the val/
// people join the training and the test/ people are used to measure.
//
// The shipped files were made with:
//   ASL  EPOCHS=12 OTHER=6 WORD=4, --final
//   ISL  EPOCHS=8 OTHER=4 WORD=24 START_FROM=asl.json, --final. Clips carry a
//        "fold" number per signer, and FOLD=0 to 4 leaves one out to measure.
// The optional TFJS_FROM is a package.json next to an installed tfjs-node.

import { readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { DynamicDecoder, MotionGate } from "../decoder.js";
import { FRAME_VALUES, FrameResampler, hasHand, MANUAL_VALUES, motionEnergy, SlidingWindow, WINDOW_FRAMES } from "../features.js";
import { BACKGROUND, buildModel, selectFeatures } from "../lstm-model.js";
import { fromBase64, toBase64 } from "../storage.js";
import { assignHands } from "../vision.js";

const tf = createRequire(process.env.TFJS_FROM ?? import.meta.url)("@tensorflow/tfjs-node");
const [input, code, output, ...flags] = process.argv.slice(2);
const EPOCHS = Number(process.env.EPOCHS ?? 14);
const OTHER = Number(process.env.OTHER ?? 5);
const WORD = Number(process.env.WORD ?? 4);
const THRESHOLDS = [0.8, 0.9, 0.95];
// Other signs that never appear in training, to measure false alarms fairly.
const isUnseenSign = (label) => [...label].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 4 === 0;

let seed = 11;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** A clip as frame vectors at 30 per second. Mirroring turns it into a left-handed signer. */
function vectors(clip, mirror, { speed = 1, tilt = 0 } = {}) {
  const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
  const turn = (x, y, z) => ({ x: x * cos - (y * sin) / clip.aspect, y: x * clip.aspect * sin + y * cos, z });
  const resampler = new FrameResampler();
  const out = [];
  for (const [time, found] of clip.frames) {
    const result = {
      landmarks: found.map(([, , p]) => Array.from({ length: 21 }, (_, i) => turn(mirror ? 1 - p[i * 3] : p[i * 3], p[i * 3 + 1], p[i * 3 + 2]))),
      handedness: found.map(([side, score]) => [{ categoryName: mirror ? (side === "Left" ? "Right" : "Left") : side, score }])
    };
    out.push(...resampler.push({ time: time / speed + 1, hands: assignHands(result, clip.aspect), nonManual: null }));
  }
  return out;
}

const flat = (frames) => {
  const out = new Float32Array(WINDOW_FRAMES * FRAME_VALUES);
  frames.forEach((f, i) => out.set(f, i * FRAME_VALUES));
  return selectFeatures(out, MANUAL_VALUES);
};
const coverage = (frames) => frames.filter((f) => hasHand(f)).length / WINDOW_FRAMES;

/** Windows of one clip with their labels, as the studio would see them. */
function windows(clip, target, count) {
  const out = [];
  // Every four windows get their own speed and camera tilt.
  const takes = Math.ceil(count / 4);
  for (let take = 0; take < takes * 2; take++) {
    const v = vectors(clip, take % 2 === 1, take < 2 ? {} : { speed: 0.8 + random() * 0.45, tilt: (random() - 0.5) * 0.35 });
    const seen = v.map((f, i) => (hasHand(f) ? i : -1)).filter((i) => i >= 0);
    if (!seen.length || v.length < WINDOW_FRAMES) continue;
    const [first, last] = [seen[0], seen.at(-1)];
    for (let k = 0; k < count / takes; k++) {
      // Quick signs fill less than one window, so any window that sees enough of
      // the hand holds the sign. Longer clips also show the arm rising and falling.
      const middle = target === BACKGROUND
        ? Math.floor(random() * v.length)
        : Math.round(last - first < 40
          ? first + random() * (last - first)
          : first + (last - first) * (0.25 + random() * 0.5));
      const start = Math.max(0, Math.min(v.length - WINDOW_FRAMES, middle - WINDOW_FRAMES / 2));
      const frames = v.slice(start, start + WINDOW_FRAMES);
      if (coverage(frames) >= 0.5) out.push({ x: flat(frames), label: target });
    }
  }
  return out;
}

/** Plays a clip through the studio's motion gate and decoder. Returns the words it adds. */
async function play(model, labels, clip, threshold, cache) {
  const key = clip.id;
  if (!cache.has(key)) {
    const v = vectors(clip, false);
    const window = new SlidingWindow();
    const gate = new MotionGate();
    const steps = [];
    v.forEach((f, i) => {
      window.push(f);
      const moving = gate.push(motionEnergy(f), i * 33.3);
      if (moving && window.full && window.coverage >= 0.5 && i % 2 === 0) steps.push({ time: i * 33.3, x: flat(window.frames) });
    });
    if (steps.length) {
      const x = new Float32Array(steps.length * WINDOW_FRAMES * MANUAL_VALUES);
      steps.forEach((s, i) => x.set(s.x, i * WINDOW_FRAMES * MANUAL_VALUES));
      const scores = tf.tidy(() => model.predict(tf.tensor3d(x, [steps.length, WINDOW_FRAMES, MANUAL_VALUES]), { batchSize: 256 }).arraySync());
      steps.forEach((s, i) => { s.p = scores[i]; delete s.x; });
    }
    cache.set(key, steps);
  }
  const decoder = new DynamicDecoder({ ignore: BACKGROUND });
  return cache.get(key).map((s) => decoder.push(s.p, labels, threshold, s.time).commit).filter(Boolean);
}

async function evaluate(model, labels, clips, name) {
  const cache = new Map();
  const report = {};
  for (const threshold of THRESHOLDS) {
    const rows = {};
    for (const clip of clips) {
      const other = clip.label.startsWith("~");
      const key = other ? (clip.fold === undefined && isUnseenSign(clip.label) ? "other signs, never trained on" : clip.fold === undefined ? "other signs" : "look-alike signs") : clip.label;
      const row = (rows[key] ??= { clips: 0, brief: 0, right: 0, wrong: 0, missed: 0, confusions: {} });
      const words = await play(model, labels, clip, threshold, cache);
      row.clips++;
      // Fewer than five readings means the hand was in view too briefly for any word.
      if (cache.get(clip.id).length < 5) row.brief++;
      if (!words.length) row.missed++;
      else if (words.every((w) => w === clip.label)) row.right++;
      else row.wrong++;
      for (const w of words) if (w !== clip.label) row.confusions[`${clip.label}>${w}`] = (row.confusions[`${clip.label}>${w}`] ?? 0) + 1;
    }
    report[threshold] = rows;
    console.log(`\n${name}, threshold ${threshold}`);
    for (const [k, r] of Object.entries(rows)) {
      const top = Object.entries(r.confusions).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([a, n]) => `${a} ${n}`).join(", ");
      console.log(`  ${k.padEnd(30)} n=${String(r.clips).padEnd(4)} right ${Math.round(100 * r.right / r.clips)}%  wrong ${Math.round(100 * r.wrong / r.clips)}%  missed ${Math.round(100 * r.missed / r.clips)}% (hand in view too briefly ${Math.round(100 * r.brief / r.clips)}%)  ${top}`);
    }
  }
  return report;
}

async function fit(clips, labels) {
  const items = [];
  for (const clip of clips) {
    if (clip.label.startsWith("~")) {
      if (clip.fold !== undefined || !isUnseenSign(clip.label)) items.push(...windows(clip, BACKGROUND, OTHER));
    } else items.push(...windows(clip, clip.label, WORD));
  }
  for (let i = 0; i < 60; i++) items.push({ x: new Float32Array(WINDOW_FRAMES * MANUAL_VALUES), label: BACKGROUND });
  // A hand held still is not a word.
  for (const item of items.filter((_, i) => i % 12 === 0)) {
    const x = new Float32Array(item.x.length);
    const k = Math.floor(random() * WINDOW_FRAMES);
    for (let i = 0; i < WINDOW_FRAMES; i++) x.set(item.x.subarray(k * MANUAL_VALUES, k * MANUAL_VALUES + MANUAL_VALUES / 2), i * MANUAL_VALUES);
    items.push({ x, label: BACKGROUND });
  }
  const counts = labels.map((l) => items.filter((i) => i.label === l).length);
  console.log("windows", Object.fromEntries(labels.map((l, i) => [l, counts[i]])));
  const model = buildModel(tf, MANUAL_VALUES, labels.length);
  if (process.env.START_FROM) {
    // A small language starts from a larger one's sense of hand movement.
    const from = JSON.parse(readFileSync(process.env.START_FROM, "utf8")).weights;
    const own = model.getWeights();
    model.setWeights(own.map((w, i) => (w.shape.join() === from[i].shape.join() ? tf.tensor(fromBase64(from[i].data), w.shape) : w)));
  }
  const batch = 192;
  model.compile({ optimizer: tf.train.adam(0.001), loss: "categoricalCrossentropy", metrics: ["accuracy"] });
  const weight = counts.map((n) => Math.sqrt(items.length / labels.length / n));
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    model.optimizer.learningRate = 0.003 * (0.5 + 0.5 * Math.cos((Math.PI * epoch) / EPOCHS)) + 0.00005;
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    let loss = 0;
    let steps = 0;
    for (let b = 0; b + batch <= items.length; b += batch) {
      const x = new Float32Array(batch * WINDOW_FRAMES * MANUAL_VALUES);
      const y = new Float32Array(batch * labels.length);
      for (let i = 0; i < batch; i++) {
        const item = items[b + i];
        const scale = 0.9 + random() * 0.2;
        const at = i * item.x.length;
        for (let k = 0; k < item.x.length; k++) if (item.x[k]) x[at + k] = item.x[k] * scale + (random() - 0.5) * 0.04;
        y[i * labels.length + labels.indexOf(item.label)] = weight[labels.indexOf(item.label)];
      }
      const [tx, ty] = [tf.tensor3d(x, [batch, WINDOW_FRAMES, MANUAL_VALUES]), tf.tensor2d(y, [batch, labels.length])];
      const [l] = await model.trainOnBatch(tx, ty);
      loss += l;
      steps++;
      tx.dispose();
      ty.dispose();
    }
    console.log(`epoch ${epoch + 1}/${EPOCHS} loss ${(loss / steps).toFixed(3)}`);
  }
  return model;
}

const clips = readFileSync(input, "utf8").trim().split("\n").map((l) => JSON.parse(l));
const labels = [...new Set(clips.map((c) => c.label).filter((l) => !l.startsWith("~")))].sort().concat(BACKGROUND);
const final = flags.includes("--final");
// Large sets name their split in the id. Small ones carry a fold number per
// signer, and FOLD picks which signer to leave out.
const fold = process.env.FOLD;
const part = (clip) => {
  if (fold === undefined) return clip.id.split("/")[0];
  if (clip.label.startsWith("~") && clip.fold === undefined) return isUnseenSign(clip.label) ? "val" : "train";
  return clip.fold === Number(fold) ? "val" : "train";
};
const learning = clips.filter((c) => part(c) === "train" || (final && part(c) === "val"));
const model = await fit(learning, labels);
const held = clips.filter((c) => part(c) === (final ? "test" : "val"));
if (held.length) await evaluate(model, labels, held, final ? "Test people" : "Validation people");
if (output && output !== "-") {
  const weights = model.getWeights().map((w) => ({ shape: w.shape, data: toBase64(w.dataSync()) }));
  writeFileSync(output, JSON.stringify({ code, labels, weights }));
}
