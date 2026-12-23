// sim-source.js
// A simulated signer. It feeds the same pipeline as the webcam, so recognition,
// recording and training can all be tried without a camera.

import { mixPoses, placeHand, POSES } from "./hand-model.js";

const ASPECT = 4 / 3;
const HOLD_MS = 1500;
const MOVE_MS = 380;
const CYCLE_MS = 1000;
const ease = (t) => t * t * (3 - 2 * t);
const TAU = Math.PI * 2;

export const MOVEMENTS = {
  letters: "Hold handshapes",
  wave: "Wave side to side",
  circle: "Circle at the chest",
  forward: "Flat hand moves out",
  mixed: "Alternate the three movements",
  still: "Rest, no sign"
};
const MIXED = ["wave", "forward", "circle"];
const VOWELS = { "2H:A": 4, "2H:E": 8, "2H:I": 12, "2H:O": 16, "2H:U": 20 };

/** The path a movement takes, for a phase from 0 to 1. */
function movement(name, phase, v) {
  const s = Math.sin(phase * TAU);
  switch (name) {
    case "wave":
      return [POSES["OPEN PALM"], { x: 0.48 + s * 0.11 * v.reach, y: 0.46, roll: -s * 16, size: 0.2 * v.size }];
    case "circle":
      return [POSES.FIST, { x: 0.56 + Math.cos(phase * TAU) * 0.09 * v.reach, y: 0.62 + s * 0.09 * v.reach, size: 0.18 * v.size }];
    case "forward": {
      const out = (1 - Math.cos(phase * TAU)) / 2;
      return [POSES.B, { x: 0.62 - out * 0.03, y: 0.4 + out * 0.2 * v.reach, size: (0.17 + out * 0.06) * v.size, pitch: -out * 0.7 }];
    }
    default:
      return [POSES["OPEN PALM"], { x: 0.5, y: 0.62, size: 0.19 * v.size, pitch: 0.2 }];
  }
}

const hand = (side, points) => ({ side, score: 1, points });

export class SimulatedSource {
  constructor(random = Math.random) {
    this.random = random;
    this.movement = "letters";
    this.shapes = ["A"];
    this.startedAt = null;
    this.cycle = -1;
    this.variation = this.vary();
  }

  vary() {
    const around = (amount) => 1 + (this.random() - 0.5) * 2 * amount;
    return { reach: around(0.22), size: around(0.12), yaw: (this.random() - 0.5) * 0.3, dx: (this.random() - 0.5) * 0.08, dy: (this.random() - 0.5) * 0.06 };
  }

  setMovement(name) {
    this.movement = name;
    this.startedAt = null;
    this.cycle = -1;
  }

  /** Cycles through shapes the active pack can read. */
  setPack(pack) {
    const known = Object.keys(pack.staticSigns).filter((s) => POSES[s] || VOWELS[s]);
    const paired = known.filter((s) => VOWELS[s]);
    this.shapes = paired.length ? [...paired, "OPEN PALM"] : known;
    this.startedAt = null;
  }

  frame(time) {
    this.startedAt ??= time;
    const elapsed = time - this.startedAt;
    const hands = this.movement === "letters" ? this.letters(elapsed) : this.moving(elapsed);
    return { time, aspect: ASPECT, hands, nonManual: null };
  }

  moving(elapsed) {
    const cycle = Math.floor(elapsed / CYCLE_MS);
    if (cycle !== this.cycle) {
      this.cycle = cycle;
      this.variation = { ...this.vary(), yaw: this.variation.yaw, dx: this.variation.dx, dy: this.variation.dy, size: this.variation.size };
    }
    // Four seconds of one movement, then the next.
    const name = this.movement === "mixed" ? MIXED[Math.floor(elapsed / 4000) % MIXED.length] : this.movement;
    const v = this.variation;
    const [pose, place] = movement(name, (elapsed % CYCLE_MS) / CYCLE_MS, v);
    const points = placeHand(pose, { ...place, x: (place.x + v.dx) * ASPECT, y: place.y + v.dy, yaw: v.yaw, side: "Right" });
    return { Left: null, Right: hand("Right", points) };
  }

  letters(elapsed) {
    const step = HOLD_MS + MOVE_MS;
    const index = Math.floor(elapsed / step);
    const now = this.shapes[index % this.shapes.length];
    const next = this.shapes[(index + 1) % this.shapes.length];
    const t = ease(Math.max(0, (elapsed % step) - HOLD_MS) / MOVE_MS);
    const sway = Math.sin(elapsed / 900) * 0.004;
    if (VOWELS[now] || VOWELS[next]) return this.vowel(now, next, t, sway);
    const points = placeHand(mixPoses(POSES[now], POSES[next], t), {
      x: (0.5 + sway) * ASPECT, y: 0.52, size: 0.27, yaw: Math.sin(elapsed / 1300) * 0.12, side: "Right"
    });
    return { Left: null, Right: hand("Right", points) };
  }

  /** British-family vowels: the right index finger touches a left fingertip. */
  vowel(now, next, t, sway) {
    const open = placeHand(POSES["OPEN PALM"], { x: (0.62 + sway) * ASPECT, y: 0.55, size: 0.24, side: "Left" });
    const pointer = placeHand(POSES.POINT, { x: 0, y: 0, size: 0.22, roll: -48, side: "Right" });
    const away = { x: open[8].x - 0.42, y: open[8].y + 0.2 };
    const goal = (shape) => (VOWELS[shape] ? open[VOWELS[shape]] : away);
    const from = goal(now);
    const to = goal(next);
    // Lift away between letters instead of dragging across the other fingertips.
    const lift = Math.sin(t * Math.PI) * 0.12;
    const dx = from.x + (to.x - from.x) * t - lift - pointer[8].x;
    const dy = from.y + (to.y - from.y) * t - lift * 0.5 - pointer[8].y;
    const moved = pointer.map((p) => ({ x: p.x + dx, y: p.y + dy, z: p.z }));
    return { Left: hand("Left", open), Right: hand("Right", moved) };
  }
}
