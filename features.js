// features.js
// Turns tracked landmarks into the fixed-length vectors used by both classifiers.
//
// Frame vector layout (266 values):
//   [0, 63)     left hand, 21 x (x, y, z), wrist-relative and scale-normalised
//   [63, 126)   right hand, same layout
//   [126, 252)  velocity of the same 42 points, in hand-sizes per frame
//   [252, 266)  optional non-manual markers (upper body and face)

export const SIDES = ["Left", "Right"];
export const HAND_VALUES = 63;
export const POSITION_VALUES = HAND_VALUES * 2;
export const MANUAL_VALUES = POSITION_VALUES * 2;
export const NON_MANUAL_VALUES = 14;
export const FRAME_VALUES = MANUAL_VALUES + NON_MANUAL_VALUES;
export const WINDOW_FRAMES = 30;
export const TICK_MS = 1000 / 30;

const MAX_VELOCITY = 3;
const FINGERTIPS = [0, 4, 8, 12, 16, 20];

export const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/** Largest distance from the wrist to any landmark. */
export function handScale(points) {
  let max = 0;
  for (let i = 1; i < 21; i++) max = Math.max(max, distance(points[i], points[0]));
  return max || 1;
}

/** 63 values: wrist at the origin, furthest landmark at distance 1. */
export function normalizeHand(points, out = new Float32Array(HAND_VALUES), offset = 0) {
  const wrist = points[0];
  const scale = handScale(points);
  for (let i = 0; i < 21; i++) {
    out[offset + i * 3] = (points[i].x - wrist.x) / scale;
    out[offset + i * 3 + 1] = (points[i].y - wrist.y) / scale;
    out[offset + i * 3 + 2] = (points[i].z - wrist.z) / scale;
  }
  return out;
}

/** Static feature vector: both hands, zero-padded, always left then right. */
export function positionVector(hands) {
  const out = new Float32Array(POSITION_VALUES);
  SIDES.forEach((side, s) => {
    if (hands[side]) normalizeHand(hands[side].points, out, s * HAND_VALUES);
  });
  return out;
}

/**
 * Full frame vector. Velocity is measured on the tracked points before the
 * wrist is subtracted. Measuring it afterwards would erase the path the whole
 * hand travels, which is what separates many signs.
 */
export function frameVector(frame, previous = null) {
  const out = new Float32Array(FRAME_VALUES);
  out.set(positionVector(frame.hands));
  SIDES.forEach((side, s) => {
    const now = frame.hands[side]?.points;
    const before = previous?.hands[side]?.points;
    if (!now || !before) return;
    const scale = handScale(now);
    const base = POSITION_VALUES + s * HAND_VALUES;
    for (let i = 0; i < 21; i++) {
      ["x", "y", "z"].forEach((axis, k) => {
        const v = (now[i][axis] - before[i][axis]) / scale;
        out[base + i * 3 + k] = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, v));
      });
    }
  });
  if (frame.nonManual) out.set(frame.nonManual, MANUAL_VALUES);
  return out;
}

/** Mean in-plane speed of the wrist and fingertips, in hand-sizes per frame. Reads the faster hand, or one side. */
export function motionEnergy(vector, side = null) {
  let best = 0;
  for (const s of side === null ? [0, 1] : [side]) {
    const base = POSITION_VALUES + s * HAND_VALUES;
    let sum = 0;
    for (const i of FINGERTIPS) sum += Math.hypot(vector[base + i * 3], vector[base + i * 3 + 1]);
    best = Math.max(best, sum / FINGERTIPS.length);
  }
  return best;
}

/** True when at least one hand, or the hand on one side, is present in a frame vector. */
export function hasHand(vector, offset = 0, side = null) {
  const from = side === null ? 0 : side * HAND_VALUES;
  const to = side === null ? POSITION_VALUES : from + HAND_VALUES;
  for (let i = from; i < to; i++) if (vector[offset + i] !== 0) return true;
  return false;
}

const lerp = (a, b, t) => a + (b - a) * t;

function mixFrames(a, b, t) {
  const hands = {};
  for (const side of SIDES) {
    const from = a.hands[side];
    const to = b.hands[side];
    if (from && to) {
      hands[side] = {
        ...to,
        points: to.points.map((p, i) => ({
          x: lerp(from.points[i].x, p.x, t),
          y: lerp(from.points[i].y, p.y, t),
          z: lerp(from.points[i].z, p.z, t)
        }))
      };
    } else {
      hands[side] = (t < 0.5 ? from : to) ?? null;
    }
  }
  const nonManual = a.nonManual && b.nonManual
    ? b.nonManual.map((v, i) => lerp(a.nonManual[i], v, t))
    : b.nonManual;
  return { hands, nonManual, face: b.face ?? null };
}

/**
 * Converts tracking results that arrive at any rate into a steady 30 per second.
 * Without this, a 15 FPS laptop would fill the 30-frame window in two seconds
 * and see every sign at half speed.
 */
export class FrameResampler {
  constructor(maxGapMs = 400) {
    this.maxGapMs = maxGapMs;
    this.reset();
  }

  reset() {
    this.last = null;
    this.lastTick = null;
    this.nextTime = 0;
  }

  /** Returns zero or more frame vectors. */
  push(frame) {
    return this.ticks(frame).map((t) => t.vector);
  }

  /** Same, with the hands and face behind each vector. */
  ticks(frame) {
    const out = [];
    if (!this.last || frame.time - this.last.time > this.maxGapMs || frame.time <= this.last.time) {
      this.nextTime = frame.time + TICK_MS;
      this.lastTick = frame;
      this.last = frame;
      out.push({ vector: frameVector(frame), hands: frame.hands, face: frame.face ?? null });
      return out;
    }
    const span = frame.time - this.last.time;
    while (this.nextTime <= frame.time) {
      const tick = mixFrames(this.last, frame, (this.nextTime - this.last.time) / span);
      out.push({ vector: frameVector(tick, this.lastTick), hands: tick.hands, face: tick.face });
      this.lastTick = tick;
      this.nextTime += TICK_MS;
    }
    this.last = frame;
    return out;
  }
}

/** Rolling queue of the last 30 frame vectors. */
export class SlidingWindow {
  constructor(size = WINDOW_FRAMES) {
    this.size = size;
    this.clear();
  }

  /** `place` is where the hands were next to the face, or null. */
  push(vector, place = null) {
    this.frames.push(vector);
    this.places.push(place);
    if (this.frames.length > this.size) {
      this.frames.shift();
      this.places.shift();
    }
  }

  clear() {
    this.frames = [];
    this.places = [];
  }

  get length() {
    return this.frames.length;
  }

  get full() {
    return this.frames.length === this.size;
  }

  /** Share of frames in which a hand was visible. */
  get coverage() {
    return this.frames.length ? this.frames.filter((f) => hasHand(f)).length / this.frames.length : 0;
  }

  flatten() {
    const out = new Float32Array(this.frames.length * FRAME_VALUES);
    this.frames.forEach((f, i) => out.set(f, i * FRAME_VALUES));
    return out;
  }
}

/**
 * The same window at double speed: every second frame of twice as many. A sign that
 * was made slowly then looks like one at the pace the networks learned.
 */
export function doubleSpeed(long) {
  const window = new SlidingWindow();
  const { frames, places } = long;
  for (let i = frames.length - 1 - (WINDOW_FRAMES - 1) * 2; i < frames.length; i += 2) {
    if (i < 0) {
      window.push(new Float32Array(FRAME_VALUES));
      continue;
    }
    const frame = Float32Array.from(frames[i]);
    if (i) for (let k = POSITION_VALUES; k < MANUAL_VALUES; k++) frame[k] = Math.max(-MAX_VELOCITY, Math.min(MAX_VELOCITY, frame[k] + frames[i - 1][k]));
    window.push(frame, places[i]);
  }
  return window;
}

/* ---------- Non-manual markers ---------- */

const blend = (shapes, name) => shapes.find((s) => s.categoryName === name)?.score ?? 0;

/**
 * 14 values: elbows and wrists relative to the shoulder centre in shoulder
 * widths (8), then brow raise, brow furrow, mouth open, head yaw, tilt, pitch (6).
 * `pose` holds 33 points and `face` holds 478, both in image-height units.
 */
export function nonManualVector({ pose, face, blendshapes }) {
  const out = new Float32Array(NON_MANUAL_VALUES);
  if (pose) {
    const left = pose[11];
    const right = pose[12];
    const width = Math.hypot(left.x - right.x, left.y - right.y) || 1;
    const cx = (left.x + right.x) / 2;
    const cy = (left.y + right.y) / 2;
    [13, 14, 15, 16].forEach((index, i) => {
      out[i * 2] = Math.max(-3, Math.min(3, (pose[index].x - cx) / width));
      out[i * 2 + 1] = Math.max(-3, Math.min(3, (pose[index].y - cy) / width));
    });
  }
  if (blendshapes) {
    out[8] = (blend(blendshapes, "browInnerUp") + blend(blendshapes, "browOuterUpLeft") + blend(blendshapes, "browOuterUpRight")) / 3;
    out[9] = (blend(blendshapes, "browDownLeft") + blend(blendshapes, "browDownRight")) / 2;
    out[10] = blend(blendshapes, "jawOpen");
  }
  if (face) {
    const [nose, a, b, top, chin] = [face[1], face[234], face[454], face[10], face[152]];
    const width = Math.hypot(a.x - b.x, a.y - b.y) || 1;
    const height = Math.hypot(top.x - chin.x, top.y - chin.y) || 1;
    out[11] = (nose.x - (a.x + b.x) / 2) / width;
    out[12] = Math.atan2(b.y - a.y, b.x - a.x);
    out[13] = (nose.y - (top.y + chin.y) / 2) / height;
  }
  return out;
}

/**
 * Watches the last second of facial markers. Raised brows read as a question,
 * a side-to-side head shake reads as negation.
 */
export class CueDetector {
  constructor() {
    this.samples = [];
  }

  reset() {
    this.samples = [];
  }

  push(nonManual, time) {
    this.samples.push({ time, brow: nonManual[8], yaw: nonManual[11] });
    this.samples = this.samples.filter((s) => time - s.time <= 1200);
    if (this.samples.length < 5) return "neutral";

    let turns = 0;
    let direction = 0;
    let anchor = this.samples[0].yaw;
    for (const { yaw } of this.samples) {
      const moved = yaw - anchor;
      if (Math.abs(moved) > 0.07) {
        const next = Math.sign(moved);
        if (direction && next !== direction) turns++;
        direction = next;
        anchor = yaw;
      } else if (direction && Math.sign(moved) === direction) {
        anchor = yaw;
      }
    }
    if (turns >= 2) return "negation";

    const recent = this.samples.filter((s) => time - s.time <= 500);
    const brow = recent.reduce((sum, s) => sum + s.brow, 0) / recent.length;
    return brow > 0.45 ? "question" : "neutral";
  }
}
