// static-classifier.js
// Held handshapes. A geometric rule set works with no training, and a k-nearest
// neighbour classifier adds any pose the user records.

import { distance, POSITION_VALUES, HAND_VALUES } from "./features.js";

const sub = (a, b) => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
const dot = (a, b) => a.x * b.x + a.y * b.y + a.z * b.z;
const scaleBy = (a, k) => ({ x: a.x * k, y: a.y * k, z: a.z * k });
const unit = (a) => scaleBy(a, 1 / (Math.hypot(a.x, a.y, a.z) || 1));
const rise = (lo, hi, v) => Math.max(0, Math.min(1, (v - lo) / (hi - lo)));
const fall = (lo, hi, v) => 1 - rise(lo, hi, v);
const angle = (a, b) => (Math.acos(Math.max(-1, Math.min(1, dot(unit(a), unit(b))))) * 180) / Math.PI;

const FINGER_BASES = [5, 9, 13, 17];

/**
 * Measurements that do not depend on where the hand is or which hand it is.
 * Image landmarks are used rather than MediaPipe's metric "world" landmarks,
 * which flatten the thumb and index finger when the back of the hand is shown.
 */
export function describeHand(hand) {
  const p = hand.points;
  const size = distance(p[0], p[9]) || 1;
  const up = unit(sub(p[9], p[0]));
  const across = sub(p[5], p[17]);
  const lateral = unit(sub(across, scaleBy(up, dot(across, up))));

  // 1 when a finger is straight, about 0.4 when it is folded into the palm.
  const reach = FINGER_BASES.map((b) => {
    const length = distance(p[b], p[b + 1]) + distance(p[b + 1], p[b + 2]) + distance(p[b + 2], p[b + 3]);
    return distance(p[b], p[b + 3]) / (length || 1);
  });

  const thumb = sub(p[4], p[5]);
  return {
    straight: reach.map((r) => rise(0.8, 0.93, r)),
    folded: reach.map((r) => fall(0.62, 0.8, r)),
    curved: reach.map((r) => Math.min(rise(0.5, 0.66, r), fall(0.88, 0.96, r))),
    spread: angle(sub(p[8], p[5]), sub(p[12], p[9])),
    thumbOut: dot(thumb, lateral) / size,
    thumbAlong: dot(thumb, up) / size,
    pinch: distance(p[4], p[8]) / size,
    pinchMiddle: distance(p[4], p[12]) / size,
    thumbRise: (p[2].y - p[4].y) / size
  };
}

const all = (...values) => Math.min(...values);

/** Fuzzy membership score from 0 to 1 for every one-handed shape. */
export function scoreShapes(hand) {
  const d = describeHand(hand);
  const [index, middle, ring, pinky] = d.straight;
  const [indexF, middleF, ringF, pinkyF] = d.folded;
  const fist = all(indexF, middleF, ringF, pinkyF);
  const flat = all(index, middle, ring, pinky);
  const thumbWide = rise(0.3, 0.5, d.thumbOut);
  const thumbIn = fall(0.2, 0.38, d.thumbOut);

  return {
    A: all(fist, rise(-0.04, 0.08, d.thumbOut), fall(0.42, 0.58, d.thumbOut), rise(-0.12, 0.05, d.thumbAlong)),
    B: all(flat, fall(0.12, 0.3, d.thumbOut)),
    C: all(...d.curved, rise(0.3, 0.45, d.pinch), fall(1.15, 1.4, d.pinch)),
    I: all(pinky, indexF, middleF, ringF, thumbIn),
    L: all(index, middleF, ringF, pinkyF, thumbWide),
    O: all(...d.curved, fall(0.24, 0.38, d.pinch), fall(0.4, 0.6, d.pinchMiddle)),
    V: all(index, middle, ringF, pinkyF, rise(4, 9, d.spread), thumbIn),
    W: all(index, middle, ring, pinkyF, thumbIn),
    Y: all(pinky, indexF, middleF, ringF, thumbWide),
    "OPEN PALM": all(flat, thumbWide),
    FIST: all(fist, fall(-0.06, 0.06, d.thumbOut)),
    "THUMBS UP": all(fist, rise(0.4, 0.56, d.thumbOut), rise(0.25, 0.5, d.thumbRise)),
    "I LOVE YOU": all(index, pinky, middleF, ringF, thumbWide)
  };
}

const VOWEL_TARGETS = [["A", 4], ["E", 8], ["I", 12], ["O", 16], ["U", 20]];

/** Two-handed shapes shared by the British-derived manual alphabets. */
export function scoreTwoHanded(hands) {
  const left = hands.Left;
  const right = hands.Right;
  if (!left || !right) return {};
  const scores = {};
  const palm = (h) => distance(h.points[0], h.points[9]) || 1;

  // Vowels: one index finger touches a fingertip of the other, open, hand.
  for (const [pointer, target] of [[left, right], [right, left]]) {
    const p = describeHand(pointer);
    const t = describeHand(target);
    const pointing = all(p.straight[0], p.folded[1], p.folded[2], p.folded[3]);
    const open = all(...t.straight);
    if (!pointing || !open) continue;
    const gaps = VOWEL_TARGETS.map(([letter, tip]) => {
      const a = pointer.points[8];
      const b = target.points[tip];
      return { letter, gap: Math.hypot(a.x - b.x, a.y - b.y) / palm(target) };
    }).sort((a, b) => a.gap - b.gap);
    const clear = rise(0.02, 0.12, gaps[1].gap - gaps[0].gap);
    const value = all(pointing, open, fall(0.25, 0.45, gaps[0].gap), clear);
    scores[gaps[0].letter] = Math.max(scores[gaps[0].letter] ?? 0, value);
  }

  // Namaste: both palms flat, together and upright.
  const l = describeHand(left);
  const r = describeHand(right);
  const size = (palm(left) + palm(right)) / 2;
  const gap = (i) => Math.hypot(left.points[i].x - right.points[i].x, left.points[i].y - right.points[i].y) / size;
  const upright = (h) => rise(0.5, 0.8, (h.points[0].y - h.points[12].y) / distance(h.points[0], h.points[12]));
  scores.NAMASTE = all(...l.straight, ...r.straight, fall(0.5, 0.9, gap(12)), fall(0.6, 1.0, gap(0)), upright(left), upright(right));
  return scores;
}

/**
 * Best rule-based reading for a language pack, or null.
 * `pack.staticSigns` maps a detected shape to the token that language uses.
 */
export function classifyRules(hands, pack) {
  let best = null;
  const consider = (shape, score) => {
    const label = pack.staticSigns[shape];
    if (label && score > 0.35 && (!best || score > best.confidence)) {
      best = { label, shape, confidence: score, source: "rule" };
    }
  };

  if (pack.twoHandedSigns && hands.Left && hands.Right) {
    for (const [shape, score] of Object.entries(scoreTwoHanded(hands))) consider(`2H:${shape}`, score);
    if (best) return best;
  }
  const read = (side) => {
    best = null;
    if (hands[side]) for (const [shape, score] of Object.entries(scoreShapes(hands[side]))) consider(shape, score);
    return best && { ...best, side };
  };
  return chooseHand(hands, read("Left"), read("Right"));
}

/**
 * Picks between what each hand shows. A hand that is clearly raised is the one
 * signing. Side by side, the clearer shape wins, and two different shapes that
 * are equally clear are not guessed at.
 */
export function chooseHand(hands, left, right) {
  if (!hands.Left || !hands.Right) return left ?? right;
  const [a, b] = [hands.Left.points, hands.Right.points];
  const size = distance(a[0], a[9]) || 1;
  const lower = a[9].y - b[9].y;
  if (Math.abs(lower) >= size * 1.2) return lower > 0 ? right : left;
  if (!left || !right) return left ?? right;
  if (left.label === right.label) return { ...(left.confidence > right.confidence ? left : right), side: null };
  if (Math.abs(left.confidence - right.confidence) < 0.25) return null;
  return left.confidence > right.confidence ? left : right;
}

/* ---------- Custom poses ---------- */

/** RMS distance between two position vectors over the hands that are present. */
export function poseDistance(a, b) {
  let sum = 0;
  let count = 0;
  for (let s = 0; s < 2; s++) {
    let inA = false;
    let inB = false;
    let part = 0;
    for (let i = s * HAND_VALUES; i < (s + 1) * HAND_VALUES; i++) {
      if (a[i]) inA = true;
      if (b[i]) inB = true;
      part += (a[i] - b[i]) ** 2;
    }
    if (inA !== inB) return Infinity;
    if (inA) {
      sum += part;
      count += 21;
    }
  }
  return count ? Math.sqrt(sum / count) : Infinity;
}

export class PoseKNN {
  constructor({ k = 5, maxDistance = 0.22 } = {}) {
    this.k = k;
    this.maxDistance = maxDistance;
    this.samples = [];
  }

  load(samples) {
    this.samples = samples.filter((s) => s.vector.length === POSITION_VALUES);
  }

  /** Distance-weighted vote. Poses unlike anything recorded return null. */
  classify(vector) {
    if (!this.samples.length) return null;
    const near = this.samples
      .map((s) => ({ label: s.label, d: poseDistance(vector, s.vector) }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.k)
      .filter((n) => n.d <= this.maxDistance);
    if (!near.length) return null;

    const votes = new Map();
    let total = 0;
    for (const n of near) {
      const weight = 1 / (n.d + 0.02);
      votes.set(n.label, (votes.get(n.label) ?? 0) + weight);
      total += weight;
    }
    const [label, weight] = [...votes].sort((a, b) => b[1] - a[1])[0];
    const closeness = fall(this.maxDistance * 0.45, this.maxDistance * 1.6, near[0].d);
    return { label, confidence: (weight / total) * closeness, source: "knn" };
  }
}

/** Shapes that are not letters, so the rules keep reading them beside a trained alphabet. */
const GESTURES = ["OPEN PALM", "THUMBS UP", "I LOVE YOU"];

/** What a trained alphabet sees in one hand, unless it clearly makes a gesture instead. */
function readLetter(hand, pack, letters) {
  if (!hand) return null;
  const letter = letters.read(hand);
  const scores = scoreShapes(hand);
  const gesture = GESTURES.filter((g) => pack.staticSigns[g]).sort((a, b) => scores[b] - scores[a])[0];
  if (gesture && scores[gesture] >= 0.8 && scores[gesture] > (letter?.confidence ?? 0)) {
    return { label: pack.staticSigns[gesture], shape: gesture, confidence: scores[gesture], source: "rule", side: hand.side };
  }
  return letter && { ...letter, side: hand.side };
}

/**
 * A trained two-handed alphabet. Namaste is not a letter, so the rules read it.
 * They also know the vowels that are made by touching a fingertip, which many
 * signers use in India too, and help where the networks are unsure of those.
 */
function readTwoHandedAlphabet(hands, pack, letters, one, time) {
  const rule = hands.Left && hands.Right ? classifyRules(hands, pack) : null;
  const clear = rule?.shape.startsWith("2H:") && rule.confidence >= 0.6 ? { ...rule, side: null } : null;
  if (clear?.shape === "2H:NAMASTE") return clear;
  const letter = letters.readHands(hands, one, time);
  return clear && clear.confidence > (letter?.confidence ?? 0) ? clear : letter;
}

function readAlphabet(hands, pack, letters, time) {
  const one = (hand) => readLetter(hand, pack, letters);
  return letters.readHands
    ? readTwoHandedAlphabet(hands, pack, letters, one, time)
    : chooseHand(hands, one(hands.Left), one(hands.Right));
}

/**
 * Recorded poses win when they are a good match. Otherwise the trained alphabet
 * decides, or the rules for languages without one. `time` is the time of the
 * frame, which helps two-handed alphabets when one hand hides the other.
 */
export function classifyStatic(hands, vector, pack, knn, letters = null, time = null) {
  const learned = knn.classify(vector);
  if (learned && learned.confidence >= 0.6) return learned;
  return (letters ? readAlphabet(hands, pack, letters, time) : classifyRules(hands, pack)) ?? learned;
}
