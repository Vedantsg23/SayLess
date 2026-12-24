// two-hand-model.js
// Reads the alphabets that are mostly made with both hands, such as the Indian
// and the British one. One small network looks at both hands together, another at
// a single hand for the letters and numbers that need only one.
// tools/train-alphabets.py trains them and must use the same measurements.

import { distance, SIDES } from "./features.js";
import { DenseNet, NO_LETTER, shapeFeatures } from "./letter-model.js";
import { chooseHand } from "./static-classifier.js";

const TOUCH = [0, 4, 5, 8, 9, 12, 16, 17, 20];
const TIPS = [4, 8, 12, 16, 20];
const FAR = 6;
/** Hands closer than this many palm lengths are making one letter together. */
const TOGETHER = 1.1;
/**
 * The tracker often loses a hand that hides behind the other. The one still in
 * view is then no letter of its own: for a moment, or longer while it stays put.
 */
const LOST_HAND_MS = 900;
const LOST_STILL_MS = 4000;
const STAYED = 0.5;

const palm = (points) => distance(points[9], points[0]);
const limit = (v) => Math.max(-FAR, Math.min(FAR, v));
const flat = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const mean = (points, axis) => points.reduce((sum, p) => sum + p[axis], 0) / points.length;

/** Both hands, the one further left in the picture first. */
const inOrder = (hands) => {
  const [a, b] = SIDES.map((side) => hands[side].points);
  return a[0].x > b[0].x ? [b, a] : [a, b];
};

/** 479 values: the shape of each hand, then how the hands lie to each other in the picture. */
export function pairFeatures(hands) {
  const [a, b] = inOrder(hands);
  const size = (palm(a) + palm(b)) / 2 + 1e-6;
  const out = [...shapeFeatures(a), ...shapeFeatures(b)];
  for (const i of TOUCH) for (const j of TOUCH) out.push(Math.min(FAR, flat(a[i], b[j]) / size));
  for (const i of TIPS) for (const j of TIPS) out.push(limit((a[i].x - b[j].x) / size), limit((a[i].y - b[j].y) / size));
  out.push(limit((mean(a, "x") - mean(b, "x")) / size), limit((mean(a, "y") - mean(b, "y")) / size));
  return out;
}

/** True when the hands touch, or nearly do. */
export function areTogether(hands) {
  if (!hands.Left || !hands.Right) return false;
  const [a, b] = inOrder(hands);
  const size = (palm(a) + palm(b)) / 2;
  return TOUCH.some((i) => TOUCH.some((j) => flat(a[i], b[j]) < size * TOGETHER));
}

export class TwoHandReader {
  constructor({ pair, single }) {
    this.pair = { labels: pair.labels, net: new DenseNet(pair) };
    this.single = { labels: single.labels, net: new DenseNet(single) };
    this.labels = [...new Set([...pair.labels, ...single.labels])];
    /** Every letter these networks know is held still. */
    this.drawn = [];
    this.together = null;
  }

  /** Forgets that the hands were together, before an unrelated letter. */
  reset() {
    this.together = null;
  }

  best({ labels, net }, features) {
    const p = net.run(features);
    const top = p.indexOf(Math.max(...p));
    if (labels[top] === NO_LETTER) return null;
    return { label: labels[top], shape: labels[top], confidence: p[top], source: "letters" };
  }

  /** The letter or number one hand shows alone. */
  read(hand) {
    return this.best(this.single, shapeFeatures(hand.points));
  }

  /**
   * What the hands show, or null. `readOne` reads a single hand, and may answer
   * with a gesture. `time` is that of the frame, when frames follow each other.
   */
  readHands(hands, readOne, time = null) {
    if (areTogether(hands)) {
      this.together = time === null ? null : { time, wrists: SIDES.map((side) => hands[side].points[0]) };
      const reading = this.best(this.pair, pairFeatures(hands));
      return reading && { ...reading, side: null };
    }
    if (time !== null && this.lostOne(hands, time)) return null;
    return chooseHand(hands, readOne(hands.Left), readOne(hands.Right));
  }

  /** True when the hands were just together and only one of them is still seen. */
  lostOne(hands, time) {
    const hand = hands.Left ?? hands.Right;
    if (!this.together || !hand || (hands.Left && hands.Right)) return false;
    const since = time - this.together.time;
    if (since < 0 || since > LOST_STILL_MS) return false;
    const stayed = this.together.wrists.some((wrist) => flat(wrist, hand.points[0]) < palm(hand.points) * STAYED);
    return stayed || since < LOST_HAND_MS;
  }

  awaitsStroke() {
    return false;
  }
}
