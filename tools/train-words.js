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
// INPUT=one-hand follows the signing hand and where it is next to the face,
// which needs the face positions extract-hands.py writes. INPUT=two-hand adds the
// other hand. DROP=WORD,WORD leaves words out, and keeps them as signs to ignore.
//
// --export writes network inputs for tools/train-motion.py, and --measure tests
// the file in MODEL instead of training one.
//
// The shipped files were made with:
//   ASL  tools/train-motion.py, whose header has the commands. WORDS were chosen
//        on the val/ people with a smaller network that had learned from train/ only.
//        ME was renamed ME/MY afterwards.
//   ISL  INPUT=two-hand NETWORK=motion OTHER=4 WORD=22 PARTS=2 EPOCHS=9 GAINS=1.2
//        THRESHOLDS=0.8 START_FROM=asl.json, --final. Clips carry a "fold" number
//        per signer, and FOLD leaves one group out to measure. ME was renamed
//        ME/MY afterwards. Mixed-up words were left out as for ASL.
// The optional TFJS_FROM is a package.json next to an installed tfjs-node.

import { createReadStream, openSync, readFileSync, writeFileSync, writeSync } from "node:fs";
import { createRequire } from "node:module";
import { createInterface } from "node:readline";
import { DynamicDecoder, MotionGate } from "../decoder.js";
import { FRAME_VALUES, FrameResampler, HAND_VALUES, hasHand, MANUAL_VALUES, motionEnergy, POSITION_VALUES, SlidingWindow, WINDOW_FRAMES } from "../features.js";
import { BACKGROUND, buildModel, buildMotionModel, foldOthers, selectFeatures, sharpen } from "../lstm-model.js";
import { fromBase64, fromHalfBase64, toBase64 } from "../storage.js";
import { assignHands, HandSides } from "../vision.js";
import { handPlaces, PLACE_VALUES, signingCoverage, signingSide, twoHandInput, WORD_COVERAGE, WORD_VALUES, wordInput } from "../word-input.js";

const tf = createRequire(process.env.TFJS_FROM ?? import.meta.url)("@tensorflow/tfjs-node");
const [input, code, output, ...flags] = process.argv.slice(2);
const EPOCHS = Number(process.env.EPOCHS ?? 14);
const OTHER = Number(process.env.OTHER ?? 5);
const WORD = Number(process.env.WORD ?? 4);
const ONE_HAND = ["one-hand", "two-hand"].includes(process.env.INPUT);
const TWO_HANDS = process.env.INPUT === "two-hand";
// "motion" uses the network of short movements, and gives every other sign its own output.
const MOTION = process.env.NETWORK === "motion";
const FILTERS = Number(process.env.FILTERS ?? 96);
// Windows that hold only the start or the end of a sign, taught as "no sign".
const PARTS = Number(process.env.PARTS ?? 0);
const UNITS = (process.env.UNITS ?? "64,32").split(",").map(Number);
// Raises scores to a power, so that a sure reading of many words can pass 80%.
const GAINS = (process.env.GAINS ?? "1").split(",").map(Number);
// A file with one label per line. Every other label becomes a sign to ignore.
const WORDS = process.env.WORDS && new Set(readFileSync(process.env.WORDS, "utf8").split("\n").filter(Boolean));
const DROP = new Set((process.env.DROP ?? "").split(",").filter(Boolean));
const seesEnough = (frames) => (ONE_HAND ? signingCoverage(frames) >= WORD_COVERAGE : frames.filter((f) => hasHand(f)).length >= WINDOW_FRAMES * 0.5);
const WIDTH = TWO_HANDS ? WORD_VALUES * 2 : ONE_HAND ? WORD_VALUES : MANUAL_VALUES;
const THRESHOLDS = (process.env.THRESHOLDS ?? "0.8,0.9,0.95").split(",").map(Number);
// Other signs that never appear in training, to measure false alarms fairly.
const isUnseenSign = (label) => [...label].reduce((h, c) => (h * 31 + c.charCodeAt(0)) >>> 0, 7) % 4 === 0;

let [gain] = GAINS;
let seed = 11;
const random = () => {
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};

/** A clip as steps at 30 per second. Mirroring turns it into a left-handed signer. */
function steps(clip, mirror, { speed = 1, tilt = 0, second = null } = {}) {
  const [cos, sin] = [Math.cos(tilt), Math.sin(tilt)];
  const turn = (x, y, z) => ({ x: x * cos - (y * sin) / clip.aspect, y: x * clip.aspect * sin + y * cos, z });
  const resampler = new FrameResampler();
  const sides = new HandSides();
  const middle = (clip.faces?.find(Boolean)?.[0] ?? 0.5) * clip.aspect;
  const out = [];
  clip.frames.forEach(([time, found], n) => {
    const result = {
      landmarks: found.map(([, , p]) => Array.from({ length: 21 }, (_, i) => turn(mirror ? 1 - p[i * 3] : p[i * 3], p[i * 3 + 1], p[i * 3 + 2]))),
      handedness: found.map(([side, score]) => [{ categoryName: mirror ? (side === "Left" ? "Right" : "Left") : side, score }])
    };
    const hands = sides.push(assignHands(result, clip.aspect), time);
    const at = clip.faces?.[n] && turn(mirror ? 1 - clip.faces[n][0] : clip.faces[n][0], clip.faces[n][1], 0);
    const face = at ? { x: at.x * clip.aspect, y: at.y, width: clip.faces[n][2] * clip.aspect } : null;
    if (second) second(hands, middle);
    for (const tick of resampler.ticks({ time: time / speed + 1, hands, face, nonManual: null })) out.push({ vector: tick.vector, place: handPlaces(tick) });
  });
  return out;
}

const encode = (list) => {
  const frames = list.map((s) => s.vector);
  if (ONE_HAND) return (TWO_HANDS ? twoHandInput : wordInput)(frames, list.map((s) => s.place));
  const out = new Float32Array(WINDOW_FRAMES * FRAME_VALUES);
  frames.forEach((f, i) => out.set(f, i * FRAME_VALUES));
  return selectFeatures(out, MANUAL_VALUES);
};

/** Windows of one clip with their labels, as the studio would see them. */
function windows(clip, target, count) {
  const out = [];
  // Every four windows get their own speed and camera tilt.
  const takes = Math.ceil(count / 4);
  // The one-hand input flips left hands itself, so mirrored copies add nothing.
  for (let take = 0; take < takes * 2; take += ONE_HAND ? 2 : 1) {
    const v = steps(clip, take % 2 === 1, take < 2 ? {} : {
      speed: 0.8 + random() * 0.45, tilt: (random() - 0.5) * 0.35, second: TWO_HANDS ? [null, null, restHand][Math.floor(random() * 3)] : MOTION ? [null, mirrorHand, restHand][Math.floor(random() * 3)] : null
    });
    const seen = v.map((f, i) => (hasHand(f.vector) ? i : -1)).filter((i) => i >= 0);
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
      if (seesEnough(frames.map((f) => f.vector))) out.push({ x: encode(frames), label: target });
    }
  }
  return out;
}

/** Plays a clip through the studio's motion gate and decoder. Returns the words it adds. */
async function play(model, labels, clip, threshold, cache) {
  const key = clip.id;
  if (!cache.has(key)) {
    // A webcam is already running before and after a sign.
    const idle = () => Array.from({ length: WINDOW_FRAMES }, () => ({ vector: new Float32Array(FRAME_VALUES), place: null }));
    const v = [...idle(), ...(clip.steps ?? steps(clip, false)), ...idle()];
    const window = new SlidingWindow();
    const gate = new MotionGate();
    const seen = [];
    v.forEach((f, i) => {
      window.push(f.vector, f.place);
      const moving = gate.push(motionEnergy(f.vector), i * 33.3);
      if (moving && window.full && seesEnough(window.frames) && i % 2 === 0) {
        seen.push({ time: i * 33.3, x: encode(window.frames.map((vector, k) => ({ vector, place: window.places[k] }))) });
      }
    });
    if (seen.length) {
      const x = new Float32Array(seen.length * WINDOW_FRAMES * WIDTH);
      seen.forEach((s, i) => x.set(s.x, i * WINDOW_FRAMES * WIDTH));
      const scores = tf.tidy(() => model.predict(tf.tensor3d(x, [seen.length, WINDOW_FRAMES, WIDTH]), { batchSize: 256 }).arraySync()).map((p) => foldOthers(p, labels.length));
      seen.forEach((s, i) => { s.p = scores[i]; delete s.x; });
    }
    cache.set(key, seen);
  }
  const decoder = new DynamicDecoder({ ignore: BACKGROUND });
  return cache.get(key).map((s) => decoder.push(sharpen(s.p, gain), labels, threshold, s.time).commit).filter(Boolean);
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
    if (process.env.BRIEF) {
      const words = Object.entries(rows).filter(([k]) => labels.includes(k)).map(([, r]) => r);
      const sum = (list, key) => list.reduce((t, r) => t + r[key], 0);
      const others = Object.entries(rows).filter(([k]) => !labels.includes(k)).map(([, r]) => r);
      console.log(`${name}, gain ${gain}, threshold ${threshold}: right ${Math.round(100 * sum(words, "right") / sum(words, "clips"))}% wrong ${Math.round(100 * sum(words, "wrong") / sum(words, "clips"))}%, other signs read as a word ${Math.round(100 * sum(others, "wrong") / Math.max(1, sum(others, "clips")))}%`);
      console.log(Object.entries(rows).map(([k, r]) => `${k} ${r.right}/${r.wrong}/${r.clips}${Object.keys(r.confusions).length ? ` (${Object.entries(r.confusions).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([a, n]) => `${a.split(">")[1]} ${n}`).join(", ")})` : ""}`).sort().join("; "));
      continue;
    }
    const words = Object.entries(rows).filter(([k]) => labels.includes(k)).map(([, r]) => r);
    const sum = (key) => words.reduce((t, r) => t + r[key], 0);
    console.log(`\n${name}, threshold ${threshold}: all words right ${Math.round(100 * sum("right") / sum("clips"))}%, wrong ${Math.round(100 * sum("wrong") / sum("clips"))}%`);
    for (const [k, r] of Object.entries(rows)) {
      const top = Object.entries(r.confusions).sort((a, b) => b[1] - a[1]).slice(0, 4).map(([a, n]) => `${a} ${n}`).join(", ");
      console.log(`  ${k.padEnd(30)} n=${String(r.clips).padEnd(4)} right ${Math.round(100 * r.right / r.clips)}%  wrong ${Math.round(100 * r.wrong / r.clips)}%  missed ${Math.round(100 * r.missed / r.clips)}% (hand in view too briefly ${Math.round(100 * r.brief / r.clips)}%)  ${top}`);
    }
  }
  return report;
}

/** A second hand doing the same as the first, or resting low, as when signing with both. */
const mirrorHand = (hands, middle) => {
  const [side, other] = hands.Right ? ["Right", "Left"] : ["Left", "Right"];
  if (!hands[side] || hands[other]) return;
  hands[other] = { ...hands[side], side: other, points: hands[side].points.map((p) => ({ x: middle * 2 - p.x, y: p.y, z: p.z })) };
};
const restHand = (hands) => {
  const [side, other] = hands.Right ? ["Right", "Left"] : ["Left", "Right"];
  if (!hands[side] || hands[other]) return;
  restHand.pose ??= hands[side].points;
  hands[other] = { side: other, score: 0.9, points: restHand.pose.map((p) => ({ x: 0.6 - p.x, y: p.y - restHand.pose[0].y + 0.95, z: p.z })) };
};

/** The same person signing several words in a row, with the pauses their clips have. */
function sentences(clips, length = 3) {
  const people = Map.groupBy(clips.filter((c) => !c.label.startsWith("~")), (c) => c.signer);
  const out = [];
  for (const own of people.values()) {
    const pool = [...own].sort((a, b) => (a.id < b.id ? -1 : 1));
    for (let i = pool.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [pool[i], pool[j]] = [pool[j], pool[i]];
    }
    for (let i = 0; i + length <= pool.length; i += length) {
      const words = pool.slice(i, i + length);
      if (new Set(words.map((w) => w.label)).size < length) continue;
      out.push({ id: `sentence/${out.length}/${words[0].signer}`, words: words.map((w) => w.label), steps: words.flatMap((w) => steps(w, false)) });
    }
  }
  return out;
}

async function evaluateSentences(model, labels, clips) {
  const list = sentences(clips);
  const cache = new Map();
  for (const threshold of THRESHOLDS) {
    let [right, extra, whole] = [0, 0, 0];
    for (const s of list) {
      const read = await play(model, labels, s, threshold, cache);
      // Longest run of the signed words found in order.
      const row = new Array(read.length + 1).fill(0);
      for (const word of s.words) {
        for (let k = read.length, best; k > 0; k--) if (read[k - 1] === word && (best = Math.max(...row.slice(0, k)) + 1) > row[k]) row[k] = best;
      }
      const found = Math.max(...row);
      right += found;
      extra += read.length - found;
      if (found === s.words.length && read.length === found) whole++;
    }
    const total = list.length * 3;
    console.log(`three words in a row, threshold ${threshold}: ${list.length} sentences, words read ${Math.round(100 * right / total)}%, wrong words added per sentence ${(extra / list.length).toFixed(2)}, all three right ${Math.round(100 * whole / list.length)}%`);
  }
}

async function evaluateBothHands(model, labels, clips) {
  const words = clips.filter((c) => !c.label.startsWith("~"));
  for (const [name, second] of [["one hand", null], ["both hands signing", mirrorHand], ["other hand resting in view", restHand]]) {
    const cache = new Map();
    let right = 0;
    for (const clip of words) {
      const read = await play(model, labels, { ...clip, steps: steps(clip, false, { second }) }, THRESHOLDS[0], cache);
      if (read.length && read.every((w) => w === clip.label)) right++;
    }
    console.log(`${name}: ${Math.round(100 * right / words.length)}% of ${words.length} clips right at ${THRESHOLDS[0]}`);
  }
}

/** Rows of a random small rotation in depth, side to side and in the picture. */
function turnedView() {
  const [a, b, c] = [0.5, 0.7, 0.4].map((range) => (random() - 0.5) * range);
  const [sa, ca, sb, cb, sc, cc] = [Math.sin(a), Math.cos(a), Math.sin(b), Math.cos(b), Math.sin(c), Math.cos(c)];
  return [
    [cb * cc, sa * sb * cc - ca * sc, ca * sb * cc + sa * sc],
    [cb * sc, sa * sb * sc + ca * cc, ca * sb * sc - sa * cc],
    [-sb, sa * cb, ca * cb]
  ];
}

/** Windows in which a sign has only begun, or is nearly over. */
function parts(clip, count) {
  if (!count) return [];
  const v = steps(clip, false, { speed: 0.8 + random() * 0.45, tilt: (random() - 0.5) * 0.35 });
  const seen = v.map((f, i) => (hasHand(f.vector) ? i : -1)).filter((i) => i >= 0);
  if (!seen.length) return [];
  const [first, last] = [seen[0], seen.at(-1)];
  const empty = () => ({ vector: new Float32Array(FRAME_VALUES), place: null });
  return Array.from({ length: count }, (_, k) => {
    const shown = Math.round((last - first) * (0.2 + random() * 0.15));
    const [from, to] = k % 2 ? [last - shown, last + 1] : [first, first + shown];
    const some = v.slice(from, to).slice(0, WINDOW_FRAMES);
    const gap = Array.from({ length: WINDOW_FRAMES - some.length }, empty);
    return k % 2 ? [...some, ...gap] : [...gap, ...some];
  }).filter((frames) => seesEnough(frames.map((f) => f.vector))).map((frames) => ({ x: encode(frames), label: BACKGROUND }));
}

/** Training windows of one clip. */
function examples(clip) {
  if (!clip.label.startsWith("~")) return [...windows(clip, clip.label, WORD), ...parts(clip, PARTS)];
  if (clip.fold === undefined && isUnseenSign(clip.label)) return [];
  return windows(clip, BACKGROUND, OTHER).map((w) => (MOTION ? { ...w, label: clip.label } : w));
}

async function fit(items, words) {
  for (let i = 0; i < 60; i++) items.push({ x: new Float32Array(WINDOW_FRAMES * WIDTH), label: BACKGROUND });
  // A hand held still is not a word.
  for (const item of items.filter((_, i) => i % 12 === 0)) {
    const x = new Float32Array(item.x.length);
    const k = Math.floor(random() * WINDOW_FRAMES);
    for (let i = 0; i < WINDOW_FRAMES; i++) {
      x.set(item.x.subarray(k * WIDTH, (k + 1) * WIDTH), i * WIDTH);
      if (!ONE_HAND) x.fill(0, i * WIDTH + POSITION_VALUES, i * WIDTH + MANUAL_VALUES);
      else for (let hand = i * WIDTH; hand < (i + 1) * WIDTH; hand += WORD_VALUES) x.fill(0, hand + HAND_VALUES, hand + HAND_VALUES * 2);
    }
    items.push({ x, label: BACKGROUND });
  }
  const others = MOTION ? [...new Set(items.map((i) => i.label).filter((l) => l.startsWith("~")))].sort() : [];
  const labels = [...words, ...others];
  const index = new Map(labels.map((l, i) => [l, i]));
  const counts = labels.map(() => 0);
  for (const item of items) counts[index.get(item.label)]++;
  if (!process.env.BRIEF) console.log("windows", Object.fromEntries(labels.map((l, i) => [l, counts[i]])));
  const model = MOTION ? buildMotionModel(tf, WIDTH, labels.length, { filters: FILTERS }) : buildModel(tf, WIDTH, labels.length, { units: UNITS });
  model.others = others.length;
  if (process.env.START_FROM) {
    // A small language starts from a larger one's sense of hand movement.
    const from = JSON.parse(readFileSync(process.env.START_FROM, "utf8")).weights;
    const own = model.getWeights();
    model.setWeights(own.map((w, i) => {
      if (w.shape.join() === from[i].shape.join()) return tf.tensor(fromBase64(from[i].data), w.shape);
      if (!TWO_HANDS || i > 0) return w;
      // What the larger language knows about its one hand goes to the signing hand.
      return tf.concat([tf.tensor(fromBase64(from[i].data), from[i].shape), w.slice([0, WORD_VALUES, 0]).mul(0.3)], 1);
    }));
  }
  const batch = 192;
  model.compile({ optimizer: tf.train.adam(0.001), loss: "categoricalCrossentropy", metrics: ["accuracy"] });
  if (!EPOCHS) return model;
  const weight = counts.map((n) => Math.sqrt(items.length / labels.length / Math.max(1, n)));
  for (let epoch = 0; epoch < EPOCHS; epoch++) {
    model.optimizer.learningRate = 0.003 * (0.5 + 0.5 * Math.cos((Math.PI * epoch) / EPOCHS)) + 0.00005;
    for (let i = items.length - 1; i > 0; i--) {
      const j = Math.floor(random() * (i + 1));
      [items[i], items[j]] = [items[j], items[i]];
    }
    let loss = 0;
    let steps = 0;
    for (let b = 0; b + batch <= items.length; b += batch) {
      const x = new Float32Array(batch * WINDOW_FRAMES * WIDTH);
      const y = new Float32Array(batch * labels.length);
      for (let i = 0; i < batch; i++) {
        const item = items[b + i];
        const scale = 0.9 + random() * 0.2;
        const at = i * item.x.length;
        // Now and then the face is not found, and it is never measured exactly.
        const faceless = ONE_HAND && random() < 0.12;
        const view = ONE_HAND && turnedView();
        const nudge = [(random() - 0.5) * 0.3, (random() - 0.5) * 0.3, 0];
        for (let k = 0; k < item.x.length; k++) {
          const column = k % (ONE_HAND ? WORD_VALUES : WIDTH);
          if (ONE_HAND && column >= HAND_VALUES * 2) {
            const flag = column >= HAND_VALUES * 2 + PLACE_VALUES;
            const known = item.x[k - column + WORD_VALUES - 1];
            if (column === WORD_VALUES - 2) x[at + k] = item.x[k];
            else x[at + k] = faceless || !known ? 0 : flag ? 1 : item.x[k] * scale + nudge[column - HAND_VALUES * 2];
          } else if (view && item.x[k - column + WORD_VALUES - 2]) {
            // The same hand from a slightly different angle.
            const axis = column % 3;
            const row = k - axis;
            x[at + k] = (view[axis][0] * item.x[row] + view[axis][1] * item.x[row + 1] + view[axis][2] * item.x[row + 2]) * scale + (random() - 0.5) * 0.04;
          } else if (!ONE_HAND && item.x[k]) x[at + k] = item.x[k] * scale + (random() - 0.5) * 0.04;
        }
        y[i * labels.length + index.get(item.label)] = weight[index.get(item.label)];
      }
      const [tx, ty] = [tf.tensor3d(x, [batch, WINDOW_FRAMES, WIDTH]), tf.tensor2d(y, [batch, labels.length])];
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

function restore(file) {
  const width = file.input === "one-hand" ? WORD_VALUES : MANUAL_VALUES;
  const own = file.network === "motion"
    ? buildMotionModel(tf, width, file.labels.length + file.others, { filters: file.filters })
    : buildModel(tf, width, file.labels.length, { units: file.units });
  own.setWeights(file.weights.map((w) => tf.tensor((file.half ? fromHalfBase64 : fromBase64)(w.data), w.shape)));
  return own;
}

const final = flags.includes("--final");
// Large sets name their split in the id. Small ones carry a fold number per
// signer, and FOLD picks which signer to leave out.
const fold = process.env.FOLD;
const part = (clip) => {
  if (fold === undefined) return clip.id.split("/")[0];
  if (clip.label.startsWith("~") && clip.fold === undefined) return isUnseenSign(clip.label) ? "val" : "train";
  return clip.fold === Number(fold) ? "val" : "train";
};
// With --export every clip becomes one long network input for tools/train-motion.py:
// OUT.f32 holds the numbers and OUT.jsonl says where each clip starts.
if (flags.includes("--export")) {
  const [numbers, list] = [openSync(`${output}.f32`, "w"), openSync(`${output}.jsonl`, "w")];
  let start = 0;
  for await (const line of createInterface({ input: createReadStream(input), crlfDelay: Infinity })) {
    const clip = JSON.parse(line);
    const all = steps(clip, false);
    const seen = all.map((s, i) => (hasHand(s.vector) ? i : -1)).filter((i) => i >= 0);
    if (seen.length < 8) continue;
    const shown = all.slice(seen[0], seen.at(-1) + 1).slice(0, 200);
    const side = signingSide(shown.map((s) => s.vector));
    const x = new Float32Array(shown.length * WIDTH);
    for (let i = 0; i < shown.length; i += WINDOW_FRAMES) {
      const some = shown.slice(i, i + WINDOW_FRAMES);
      x.set(wordInput(some.map((s) => s.vector), some.map((s) => s.place), side).subarray(0, some.length * WIDTH), i * WIDTH);
    }
    writeSync(numbers, Buffer.from(x.buffer));
    writeSync(list, `${JSON.stringify([clip.id, clip.label, clip.signer, start, shown.length])}\n`);
    start += shown.length;
  }
  process.exit();
}
// One clip at a time, because the recordings do not fit in memory together.
const words = new Set();
const items = [];
const held = [];
// --measure tests a finished file, given in MODEL, on the people kept out of its training.
const measured = flags.includes("--measure") && JSON.parse(readFileSync(process.env.MODEL, "utf8"));
for await (const line of createInterface({ input: createReadStream(input), crlfDelay: Infinity })) {
  const clip = JSON.parse(line);
  if (measured) {
    if (part(clip) !== (final ? "test" : "val")) continue;
    if (!measured.labels.includes(clip.label)) clip.label = `~${clip.label.replace(/^~/, "")}`;
  }
  if (!clip.label.startsWith("~") && (DROP.has(clip.label) || (WORDS && !WORDS.has(clip.label)))) clip.label = `~${clip.label}`;
  if (!clip.label.startsWith("~")) words.add(clip.label);
  if (part(clip) === "train" || (final && part(clip) === "val")) items.push(...examples(clip));
  if (part(clip) === (final ? "test" : "val")) held.push(clip);
}
const labels = measured ? measured.labels : [...words].sort().concat(BACKGROUND);
const model = measured ? restore(measured) : await fit(items, labels);
if (measured) GAINS.splice(0, GAINS.length, measured.gain ?? 1);
for (gain of held.length ? GAINS : []) {
  await evaluate(model, labels, held, final ? "Test people" : "Validation people");
  if (!ONE_HAND) continue;
  await evaluateSentences(model, labels, held);
  await evaluateBothHands(model, labels, held);
}
if (output && output !== "-") {
  const weights = model.getWeights().map((w) => ({ shape: w.shape, data: toBase64(w.dataSync()) }));
  writeFileSync(output, JSON.stringify({ code, labels, ...(ONE_HAND && { input: process.env.INPUT, gain: GAINS[0] }),
    ...(MOTION ? { network: "motion", filters: FILTERS, others: model.others } : { units: UNITS }), weights }));
}
