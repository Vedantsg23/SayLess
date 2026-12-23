// letter-model.js
// Reads the letters of a one-handed alphabet from a single hand. The alphabets
// that need both are in two-hand-model.js. Two small dense networks do the work:
// one looks at the handshape, the other (used by letter-motion.js) at a stroke.
// Both run here in plain JavaScript, so letters work before TensorFlow.js has loaded.

import { distance, SIDES } from "./features.js";
import { fromBase64 } from "./storage.js";

/** Languages with a trained alphabet, and its file. Australia fingerspells with the British alphabet. */
export const LETTER_MODELS = {
  ASL: "assets/models/asl-letters.json",
  ISL: "assets/models/isl-letters.json",
  BSL: "assets/models/bsl-letters.json",
  AUSLAN: "assets/models/bsl-letters.json",
  DGS: "assets/models/dgs-letters.json",
  LSF: "assets/models/lsf-letters.json",
  JSL: "assets/models/jsl-letters.json",
  CSL: "assets/models/csl-letters.json"
};

const LATIN = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];
const without = (letters) => LATIN.filter((l) => !letters.includes(l));
/** What each file can read, so that a page can tell before it has downloaded one. */
export const KNOWN_LETTERS = {
  ASL: LATIN,
  ISL: [...LATIN, ..."3456789"],
  BSL: without("J"),
  AUSLAN: without("J"),
  DGS: [...LATIN, "SCH"],
  LSF: without("FGHPQTX"),
  JSL: [..."あいうえおかけさたなにぬひまむめやらるれわ"],
  CSL: without("EFPQSTUZ")
};
/** The alphabets in which J and Z are drawn. Everywhere else every letter is held. */
const DRAWS = ["ASL", "DGS", "LSF"];
export const knowsLetter = (code, label) => Boolean(KNOWN_LETTERS[code]?.includes(label));
export const drawsLetter = (code, label) => DRAWS.includes(code) && MOVING_LETTERS.includes(label);

/** Letters that are drawn in the air where an alphabet draws any. Holding their handshape is not enough. */
export const MOVING_LETTERS = ["J", "Z"];
/** What the shape network answers for a hand that is between letters. */
export const NO_LETTER = "";

/** Fully connected layers with ReLU between them and a softmax at the end. */
export class DenseNet {
  constructor({ mean, scale, layers }) {
    this.mean = fromBase64(mean);
    this.scale = fromBase64(scale);
    this.layers = layers.map(({ inputs, outputs, weights, bias }) => {
      const layer = { inputs, outputs, weights: fromBase64(weights), bias: fromBase64(bias) };
      if (layer.weights.length !== inputs * outputs || layer.bias.length !== outputs) {
        throw new Error("The letter model file is damaged.");
      }
      return layer;
    });
  }

  run(input) {
    let x = Float32Array.from(input, (v, i) => (v - this.mean[i]) / this.scale[i]);
    this.layers.forEach(({ inputs, outputs, weights, bias }, l) => {
      const y = new Float32Array(outputs);
      for (let o = 0; o < outputs; o++) {
        let sum = bias[o];
        for (let i = 0; i < inputs; i++) sum += weights[o * inputs + i] * x[i];
        y[o] = l < this.layers.length - 1 && sum < 0 ? 0 : sum;
      }
      x = y;
    });
    const top = Math.max(...x);
    const exp = x.map((v) => Math.exp(v - top));
    const total = exp.reduce((a, b) => a + b, 0);
    return exp.map((v) => v / total);
  }
}

/** Left hands are mirrored, so one network serves both. */
export const asRightHand = ({ points, side }) =>
  (side === "Left" ? points.map((p) => ({ x: -p.x, y: p.y, z: p.z })) : points);

// Distances that separate look-alike letters: where the thumb sits among the
// fingers (A, E, M, N, S, T) and how the fingers lie together (U, V, R, K).
const PAIRS = [
  ...[5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20].map((i) => [4, i]),
  [8, 12], [12, 16], [16, 20], [8, 5], [12, 9], [16, 13], [20, 17],
  [8, 0], [12, 0], [16, 0], [20, 0], [6, 10], [7, 11]
];

const FINGERS = [[0, 1, 2, 3, 4], [0, 5, 6, 7, 8], [0, 9, 10, 11, 12], [0, 13, 14, 15, 16], [0, 17, 18, 19, 20]];
const TIPS = [4, 3, 8, 7, 6, 12, 11, 10, 16, 15, 20, 19];
const NEIGHBOURS = [[5, 9], [9, 13], [13, 17]];
const KNUCKLES = [6, 7, 10, 11, 14, 15, 18];

const minus = (a, b) => [a.x - b.x, a.y - b.y, a.z - b.z];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const unit = (a) => {
  const length = Math.hypot(...a) + 1e-6;
  return a.map((v) => v / length);
};

/**
 * The same hand seen from its own palm, so that tilting it changes little: where
 * the fingertips are, how far each joint bends (X against D), whether a finger
 * crosses its neighbour (R against U) and which knuckles the thumb is under (M, N, T).
 */
function palmFeatures(p) {
  const size = distance(p[9], p[0]) + 1e-6;
  const up = unit(minus(p[9], p[0]));
  const width = minus(p[5], p[17]);
  const lean = dot(width, up);
  const across = unit(width.map((v, i) => v - lean * up[i]));
  const out = [
    up[1] * across[2] - up[2] * across[1],
    up[2] * across[0] - up[0] * across[2],
    up[0] * across[1] - up[1] * across[0]
  ];
  const seen = p.map((point) => {
    const v = minus(point, p[9]);
    return [across, up, out].map((axis) => dot(v, axis) / size);
  });

  const values = TIPS.flatMap((i) => seen[i]);
  FINGERS.forEach((chain, finger) => {
    const bones = chain.slice(1).map((joint, i) => unit(minus(p[joint], p[chain[i]])));
    for (let i = 0; i < 3; i++) values.push(dot(bones[i], bones[i + 1]));
    if (finger > 0) values.push(dot(bones[1], bones[3]));
  });
  for (const [a, b] of NEIGHBOURS) for (const k of [1, 2, 3]) values.push(seen[a + k][0] - seen[b + k][0]);
  for (const k of KNUCKLES) for (const axis of [0, 1, 2]) values.push(seen[4][axis] - seen[k][axis]);
  return values;
}

/** 173 values for a right hand: 20 points from the wrist, the distances above, then the palm's view. */
export function shapeFeatures(points) {
  const wrist = points[0];
  let reach = 0;
  for (const p of points) reach = Math.max(reach, distance(p, wrist));
  const palm = distance(points[9], wrist) + 1e-6;
  const out = [];
  for (const p of points.slice(1)) out.push((p.x - wrist.x) / (reach || 1), (p.y - wrist.y) / (reach || 1), (p.z - wrist.z) / (reach || 1));
  for (const [a, b] of PAIRS) out.push(distance(points[a], points[b]) / palm);
  return [...out, ...palmFeatures(points)];
}

export class LetterReader {
  /** Without networks for strokes of its own, an alphabet can use another's: `strokes` is that reader. */
  constructor({ labels, shape, motion }, strokes = null) {
    this.labels = labels;
    this.shape = new DenseNet(shape);
    this.motion = motion ? new DenseNet(motion) : null;
    this.strokes = strokes;
    /** The letters of this alphabet that are drawn in the air. */
    this.drawn = motion || strokes ? MOVING_LETTERS : [];
    this.seen = new WeakMap();
  }

  /** One probability per label. The answer for a hand is kept, because several readers ask. */
  probabilities(hand) {
    let result = this.seen.get(hand);
    if (!result) {
      result = this.shape.run(shapeFeatures(asRightHand(hand)));
      this.seen.set(hand, result);
    }
    return result;
  }

  /** The held letter a hand shows, or null for moving letters and shapes in between. */
  read(hand) {
    const p = this.probabilities(hand);
    const best = p.indexOf(Math.max(...p));
    const label = this.labels[best];
    if (label === NO_LETTER || this.drawn.includes(label)) return null;
    return { label, shape: label, confidence: p[best], source: "letters" };
  }

  /** True when a hand holds the shape of a letter that still has to be drawn. */
  awaitsStroke(hands) {
    return SIDES.some((side) => {
      if (!hands[side]) return false;
      const p = this.probabilities(hands[side]);
      return this.drawn.some((label) => p[this.labels.indexOf(label)] >= 0.6);
    });
  }
}

const readers = new Map();

/** Downloads a language's alphabet once. Resolves to null when it has none. */
export async function loadLetters(code) {
  if (!Object.hasOwn(LETTER_MODELS, code)) return null;
  if (!readers.has(code)) {
    const response = await fetch(LETTER_MODELS[code]);
    if (!response.ok) throw new Error(`The ${code} alphabet could not be downloaded.`);
    const file = await response.json();
    // Loaded only when needed, because that file uses the networks in this one.
    const reader = file.pair
      ? new (await import("./two-hand-model.js")).TwoHandReader(file)
      // J and Z are drawn the same way in the languages that name another alphabet here.
      : new LetterReader(file, file.strokes ? await loadLetters(file.strokes) : null);
    readers.set(code, reader);
  }
  return readers.get(code);
}
