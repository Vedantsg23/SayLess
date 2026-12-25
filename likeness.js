// likeness.js
// Compares a hand with the figure of a lesson, point by point. The network behind the
// ready-made words learned from people who sign quickly, so it takes a hand that is
// held still for no sign at all. A learner who copies the figure often does just
// that, or signs slowly. Neither matters here.

import { distance, handScale, SIDES } from "./features.js";
import { signSpan } from "./lesson-player.js";
import { describeHand } from "./static-classifier.js";

const POINTS = 20;
const VALUES = POINTS * 3 + 2;
/** Depth is a guess of the tracker, so it counts half. */
const DEPTH = 0.5;
const MOMENTS = 12;
const PLACE_WEIGHT = 0.3;
/** Mean distance between the points of two hands of the same size that still counts as alike. */
export const ALIKE = { held: 0.19, moved: 0.19 };
/** Face widths the hand may be off. Close to a laptop, signs are made higher and further out than on the figure. */
const SLACK = { held: 1.6, moved: 1 };
/** A sign that travels or changes less than this can be recognized from one held moment. */
const STILL = { path: 0.8, shape: 0.35 };
/** Share of the example's movement that has to be there. */
const MOVED = 0.5;
const ONE_WAY = 0.1;
const HOLD_MS = 600;
const MEMORY_MS = 5000;

/** Shape of one hand and its place next to the face, as if it were a right hand. */
export function describe(points, face, flip = 1) {
  const out = new Float32Array(VALUES);
  const size = handScale(points);
  for (let i = 0; i < POINTS; i++) {
    out[i * 3] = (flip * (points[i + 1].x - points[0].x)) / size;
    out[i * 3 + 1] = (points[i + 1].y - points[0].y) / size;
    out[i * 3 + 2] = (DEPTH * (points[i + 1].z - points[0].z)) / size;
  }
  out[VALUES - 2] = face ? (flip * ((points[0].x + points[9].x) / 2 - face.x)) / face.width : NaN;
  out[VALUES - 1] = face ? ((points[0].y + points[9].y) / 2 - face.y) / face.width : NaN;
  return out;
}

function shapeGap(a, b) {
  let sum = 0;
  for (let i = 0; i < POINTS * 3; i += 3) sum += Math.hypot(a[i] - b[i], a[i + 1] - b[i + 1], a[i + 2] - b[i + 2]);
  return sum / POINTS;
}

/** Face widths between two hands, or 0 while no face has been seen. */
const placeGap = (a, b) => Math.hypot(a[VALUES - 2] - b[VALUES - 2], a[VALUES - 1] - b[VALUES - 1]) || 0;
const gap = (a, b, slack) => shapeGap(a, b) + PLACE_WEIGHT * Math.max(0, placeGap(a, b) - slack);

const toPoints = (list) => Array.from({ length: 21 }, (_, i) => ({ x: list[i * 3] / 600, y: list[i * 3 + 1] / 600, z: list[i * 3 + 2] / 600 }));

/** A dozen moments of a recorded sign, without the way up and down. */
export function momentsOf(sign) {
  const [from, to] = signSpan(sign);
  const seen = [];
  for (let i = from; i <= to; i++) {
    if (!sign.main[i]) continue;
    const face = { x: sign.body[i][12] / 600, y: sign.body[i][13] / 600, width: (sign.face * 2.2) / 600 };
    const points = toPoints(sign.main[i]);
    seen.push({ points, face, main: describe(points, face), other: sign.other?.[i] ? describe(toPoints(sign.other[i]), face) : null });
  }
  if (!seen.length) return null;
  const moments = Array.from({ length: MOMENTS }, (_, i) => seen[Math.round((i * (seen.length - 1)) / (MOMENTS - 1))]);
  const middle = moments[MOMENTS / 2];
  const path = Math.max(...moments.flatMap((a) => moments.map((b) => placeGap(a.main, b.main))));
  const shape = Math.max(...moments.map((m) => shapeGap(m.main, middle.main)));
  const example = {
    moments, path, shape,
    twoHands: seen.filter((m) => m.other).length > seen.length / 2,
    still: path < STILL.path && shape < STILL.shape
  };
  // TOMORROW goes one way. A wave looks the same in both directions.
  example.oneWay = followed(example, moments.toReversed()) > ONE_WAY;
  return example;
}

/** Whether the hand really did what a moving sign does, instead of only passing by. */
function made(example, track) {
  if (followed(example, track) >= ALIKE.moved) return false;
  const near = track.filter((seen) => seen.near < ALIKE.held * 2);
  const travelled = (measure) => near.reduce((most, a) => Math.max(most, measure(a.main, near[0].main), measure(a.main, near.at(-1).main)), 0);
  if (example.path >= STILL.path ? travelled(placeGap) < example.path * MOVED : travelled(shapeGap) < example.shape * MOVED) return false;
  return !example.oneWay || followed(example, track) < followed({ ...example, moments: example.moments.toReversed() }, track);
}

/** How far a pair of hands is from one moment. In a sign made with both, each hand counts half. */
function gapTo(moment, hands, twoHands, slack) {
  const main = gap(moment.main, hands.main, slack);
  if (!twoHands || !moment.other) return main;
  return hands.other ? (main + gap(moment.other, hands.other, slack)) / 2 : Infinity;
}

/**
 * Follows the example through what was seen: every moment has to come up, in order, but
 * it does not matter how long each takes or what came before. Returns the mean gap.
 */
export function followed({ moments, twoHands }, seen) {
  let before = new Float64Array(seen.length + 1);
  for (const [i, moment] of moments.entries()) {
    const now = new Float64Array(seen.length + 1).fill(Infinity);
    seen.forEach((hands, k) => {
      const here = gapTo(moment, hands, twoHands, SLACK.moved) + (i ? Math.min(before[k], before[k + 1]) : 0);
      now[k + 1] = Math.min(here, now[k]);
    });
    before = now;
  }
  return before[seen.length] / moments.length;
}

const FINGERS = ["index finger", "middle finger", "ring finger", "little finger"];

/** What to change about the hand itself, or null when it looks right. */
export function handAdvice(points, example) {
  const mine = describeHand({ points }).straight;
  const wanted = describeHand({ points: example }).straight;
  // From behind, a folded finger can look like a straight short one, so its reach has to differ too.
  const reach = (hand, i) => distance(hand[8 + i * 4], hand[0]) / distance(hand[9], hand[0]);
  const off = wanted.map((w, i) => ({ finger: FINGERS[i], by: w - mine[i], reach: reach(example, i) - reach(points, i) }))
    .filter((f) => Math.abs(f.by) > 0.6 && f.reach * Math.sign(f.by) > 0.3);
  if (off.length > 2 && off.every(({ by }) => by > 0)) return "Open your hand more.";
  if (off.length > 2 && off.every(({ by }) => by < 0)) return "Close your hand more.";
  if (off.length) {
    const { finger, by } = off.sort((a, b) => Math.abs(b.by) - Math.abs(a.by))[0];
    return `${by > 0 ? "Straighten" : "Fold"} your ${finger}.`;
  }
  return null;
}

/** Watches the hands and tells when they look like the example. */
export class Likeness {
  constructor() {
    this.example = null;
    this.reset();
  }

  /** Forgets what was seen. `blocked` holds the poses that just counted. They have to change before they count again. */
  reset(blocked = [null, null]) {
    this.tracks = SIDES.map(() => []);
    this.heldSince = SIDES.map(() => null);
    this.blocked = blocked;
    this.best = null;
    this.last = null;
  }

  /** What the hands show now, for reset(). */
  get poses() {
    return this.tracks.map((track) => track.at(-1)?.main ?? null);
  }

  /** Returns { match, progress } for one camera frame. */
  push({ time, hands, face }) {
    let progress = 0;
    let match = false;
    if (this.last !== null && time - this.last > 400) this.reset(this.blocked);
    this.last = time;
    SIDES.forEach((side, s) => {
      const flip = side === "Left" ? -1 : 1;
      const partner = hands[SIDES[1 - s]];
      const track = this.tracks[s];
      while (track.length && time - track[0].time > MEMORY_MS) track.shift();
      if (!hands[side]) {
        if (!track.length || time - track.at(-1).time > 250) this.heldSince[s] = null;
        this.blocked[s] = null;
        return;
      }
      const seen = { time, points: hands[side].points, main: describe(hands[side].points, face, flip), other: partner ? describe(partner.points, face, flip) : null };
      if (this.blocked[s] && gap(this.blocked[s], seen.main, 0.4) < 0.12) return;
      this.blocked[s] = null;
      // Every second camera frame is enough to follow a movement.
      if (!track.length || time - track.at(-1).time >= 60) track.push(seen);
      if (!this.example) return;
      const { moments, twoHands, still } = this.example;
      const gaps = moments.map((moment) => gapTo(moment, seen, twoHands, SLACK.held));
      const near = Math.min(...gaps);
      seen.near = near;
      if (!this.best || near < this.best.near) this.best = { near, points: seen.points, moment: moments[gaps.indexOf(near)] };
      if (near < ALIKE.held) this.heldSince[s] ??= time;
      else if (near > ALIKE.held * 1.25) this.heldSince[s] = null;
      const held = this.heldSince[s] === null ? 0 : (time - this.heldSince[s]) / HOLD_MS;
      if (still) progress = Math.max(progress, held);
      const enough = track.length >= 8 && track.at(-1).time - track[0].time > 400;
      if ((still && held >= 1) || (!still && enough && track.at(-1) === seen && made(this.example, track))) match = true;
    });
    return { match, progress: Math.min(1, progress) };
  }

  /** What to say after an attempt that did not count, or null. */
  advise() {
    if (!this.example || !this.best) return null;
    const { near, points, moment } = this.best;
    if (near < ALIKE.held) return this.example.still ? null : "Your hand looks right. Now make the whole movement, like the figure.";
    return handAdvice(points, moment.points);
  }
}
