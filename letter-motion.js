// letter-motion.js
// Reads letters that are drawn in the air: J is a hook with the little finger, Z
// is a zigzag with the index finger. Windows of several lengths that all end now
// are compared, so quick and slow strokes are both found.

import { distance, SIDES } from "./features.js";
import { asRightHand, MOVING_LETTERS } from "./letter-model.js";

export const STEPS = 16;
const LENGTHS_MS = [300, 450, 650, 900, 1250, 1700, 2300, 3000];
const HISTORY_MS = 3300;
const MAX_GAP_MS = 350;
const TRACED = [5, 8, 20];
// The handshape is averaged over the start, middle and end of the stroke.
const PARTS = [[0, 5], [5, 11], [11, STEPS]];

const mix = (a, b, t) => a + (b - a) * t;
const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const half = sorted.length >> 1;
  return sorted.length % 2 ? sorted[half] : (sorted[half - 1] + sorted[half]) / 2;
};

/**
 * Describes the movement between two times, or returns null when the hand was
 * lost in between. `history` holds { time, points, shape } for a right hand.
 */
export function strokeFeatures(history, from, to) {
  let first = -1;
  while (first + 1 < history.length && history[first + 1].time <= from) first++;
  if (first < 0) return null;
  let last = first;
  while (last < history.length && history[last].time < to) last++;
  if (last >= history.length) return null;
  for (let i = first + 1; i <= last; i++) if (history[i].time - history[i - 1].time > MAX_GAP_MS) return null;

  const steps = [];
  let at = first;
  for (let k = 0; k < STEPS; k++) {
    const time = from + ((to - from) * k) / (STEPS - 1);
    while (at + 2 < history.length && history[at + 1].time <= time) at++;
    const [a, b] = [history[at], history[at + 1]];
    const t = Math.max(0, Math.min(1, (time - a.time) / (b.time - a.time)));
    steps.push({
      points: a.points.map((p, i) => ({ x: mix(p.x, b.points[i].x, t), y: mix(p.y, b.points[i].y, t), z: mix(p.z, b.points[i].z, t) })),
      shape: a.shape.map((v, i) => mix(v, b.shape[i], t))
    });
  }

  const palm = median(steps.map(({ points }) => distance(points[9], points[0]))) + 1e-6;
  const origin = steps[0].points[5];
  const out = [];
  for (const { points } of steps) {
    for (const i of TRACED) out.push((points[i].x - origin.x) / palm, (points[i].y - origin.y) / palm);
    const up = distance(points[9], points[0]) + 1e-6;
    const across = distance(points[5], points[17]) + 1e-6;
    out.push(
      (points[9].x - points[0].x) / up, (points[9].y - points[0].y) / up,
      (points[5].x - points[17].x) / across, (points[5].z - points[17].z) / across
    );
  }
  for (const [start, end] of PARTS) {
    for (let i = 0; i < steps[0].shape.length; i++) {
      let sum = 0;
      for (let k = start; k < end; k++) sum += steps[k].shape[i];
      out.push(sum / (end - start));
    }
  }
  out.push(Math.log(to - from) - 6.5);
  return out;
}

export class StrokeDecoder {
  constructor({ threshold = 0.9, repeats = 2, restMs = 700 } = {}) {
    this.threshold = threshold;
    this.restMs = restMs;
    this.repeats = repeats;
    this.reset();
  }

  reset() {
    this.tracks = { Left: [], Right: [] };
    this.last = { Left: null, Right: null };
    this.restUntil = -Infinity;
  }

  /** Takes one tracked frame. Returns { label, confidence, side } when a letter was just drawn. */
  push(frame, letters) {
    const reader = letters.strokes ?? letters;
    // Alphabets such as the Indian one have no letters that are drawn.
    if (!reader.motion || frame.time < this.restUntil) return null;
    for (const side of SIDES) {
      const hand = frame.hands[side];
      if (!hand) continue;
      const track = this.tracks[side];
      track.push({ time: frame.time, points: asRightHand({ ...hand, side }), shape: reader.probabilities(hand) });
      while (frame.time - track[0].time > HISTORY_MS) track.shift();
      const found = this.read(track, frame.time, reader);
      const before = this.last[side];
      const count = found && before?.label === found.label ? before.count + 1 : 1;
      this.last[side] = found && { label: found.label, count };
      if (found && count >= this.repeats) {
        // Start afresh, or the end of a slow stroke would be read as another letter.
        this.reset();
        this.restUntil = frame.time + this.restMs;
        return { ...found, side };
      }
    }
    return null;
  }

  read(track, now, reader) {
    let best = null;
    for (const length of LENGTHS_MS) {
      const features = strokeFeatures(track, now - length, now);
      if (!features) continue;
      const p = reader.motion.run(features);
      MOVING_LETTERS.forEach((label, i) => {
        if (p[i + 1] >= this.threshold && p[i + 1] > (best?.confidence ?? 0)) best = { label, confidence: p[i + 1] };
      });
    }
    return best;
  }
}
