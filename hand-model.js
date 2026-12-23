// hand-model.js
// A small parametric 3D hand. It powers the hero animation, the simulated
// camera (so the studio can be tried without a webcam), the README artwork and
// the unit tests. It outputs the same 21-point layout as MediaPipe.
//
// Local space: palm length (wrist to middle knuckle) is 1, x points to the
// thumb side of a right hand seen palm-first, y points up, z points at the camera.

export const HAND_CONNECTIONS = [
  [0, 1], [1, 2], [2, 3], [3, 4],
  [0, 5], [5, 6], [6, 7], [7, 8],
  [5, 9], [9, 10], [10, 11], [11, 12],
  [9, 13], [13, 14], [14, 15], [15, 16],
  [13, 17], [17, 18], [18, 19], [19, 20],
  [0, 17]
];

const FINGERS = [
  { base: [0.27, 0.95, 0], segments: [0.45, 0.28, 0.22] },
  { base: [0.02, 1.0, 0], segments: [0.5, 0.32, 0.23] },
  { base: [-0.21, 0.94, 0], segments: [0.46, 0.3, 0.22] },
  { base: [-0.42, 0.82, 0], segments: [0.35, 0.22, 0.19] }
];
const THUMB_BASE = [0.27, 0.22, 0.05];

const STRAIGHT = [4, 6, 4];
const CURLED = [82, 98, 55];
const CURVED = [34, 52, 34];
const PINCHED = [58, 58, 34];

const THUMB = {
  out: [[0.52, 0.45, 0.06], [0.8, 0.66, 0.06], [1.02, 0.85, 0.05]],
  tucked: [[0.42, 0.45, 0.14], [0.25, 0.68, 0.24], [0.0, 0.76, 0.28]],
  across: [[0.45, 0.48, 0.2], [0.3, 0.76, 0.5], [0.0, 0.84, 0.56]],
  beside: [[0.47, 0.46, 0.1], [0.5, 0.78, 0.16], [0.47, 1.05, 0.2]],
  up: [[0.55, 0.52, 0.04], [0.86, 0.7, 0.02], [1.14, 0.8, 0.0]],
  curved: [[0.46, 0.42, 0.3], [0.5, 0.62, 0.62], [0.42, 0.82, 0.9]],
  pinch: [[0.44, 0.44, 0.28], [0.42, 0.72, 0.56], [0.3, 0.96, 0.78]]
};

const pose = (index, middle, ring, pinky, thumb, splay = [0, 0, 0, 0], roll = 0) =>
  ({ curls: [index, middle, ring, pinky], thumb: THUMB[thumb], splay, roll });

const FAN = [9, 1, -8, -17];

export const POSES = {
  A: pose(CURLED, CURLED, CURLED, CURLED, "beside"),
  B: pose(STRAIGHT, STRAIGHT, STRAIGHT, STRAIGHT, "tucked", [-3, 0, 2, 5]),
  C: pose(CURVED, CURVED, CURVED, CURVED, "curved"),
  I: pose(CURLED, CURLED, CURLED, STRAIGHT, "across", [0, 0, 0, -8]),
  L: pose(STRAIGHT, CURLED, CURLED, CURLED, "out", [2, 0, 0, 0]),
  O: pose(PINCHED, PINCHED, PINCHED, PINCHED, "pinch"),
  V: pose(STRAIGHT, STRAIGHT, CURLED, CURLED, "across", [13, -9, 0, 0]),
  W: pose(STRAIGHT, STRAIGHT, STRAIGHT, CURLED, "across", [13, 0, -13, 0]),
  Y: pose(CURLED, CURLED, CURLED, STRAIGHT, "out", [0, 0, 0, -16]),
  "OPEN PALM": pose(STRAIGHT, STRAIGHT, STRAIGHT, STRAIGHT, "out", FAN),
  FIST: pose(CURLED, CURLED, CURLED, CURLED, "across"),
  "THUMBS UP": pose(CURLED, CURLED, CURLED, CURLED, "up", [0, 0, 0, 0], 65),
  "I LOVE YOU": pose(STRAIGHT, CURLED, CURLED, STRAIGHT, "out", [6, 0, 0, -14]),
  POINT: pose(STRAIGHT, CURLED, CURLED, CURLED, "across")
};

const lerp = (a, b, t) => a + (b - a) * t;
const rad = (deg) => (deg * Math.PI) / 180;

const BONES = [1, 5, 9, 13, 17].flatMap((base) => [[0, base], [base, base + 1], [base + 1, base + 2], [base + 2, base + 3]]);
let boneLengths = null;

/** Keeps the direction of every bone and gives it this hand's own length, so any tracked hand fits the figure. */
export function fitBones(points) {
  boneLengths ??= measureBones(buildHand(POSES["OPEN PALM"]));
  const out = [[0, 0, 0]];
  BONES.forEach(([a, b], i) => {
    const d = points[b].map((v, k) => v - points[a][k]);
    const scale = boneLengths[i] / (Math.hypot(...d) || 1);
    out[b] = d.map((v, k) => out[a][k] + v * scale);
  });
  return out;
}
const measureBones = (points) => BONES.map(([a, b]) => Math.hypot(...points[a].map((v, k) => v - points[b][k])));

export function mixPoses(a, b, t) {
  // Poses taken from a real hand are plain points. Halfway between two of them, bones keep their length.
  if (a.points || b.points) {
    const to = buildHand(b);
    return { points: fitBones(buildHand(a).map((p, i) => p.map((v, k) => lerp(v, to[i][k], t)))), roll: 0 };
  }
  return {
    curls: a.curls.map((c, f) => c.map((v, j) => lerp(v, b.curls[f][j], t))),
    thumb: a.thumb.map((p, i) => p.map((v, k) => lerp(v, b.thumb[i][k], t))),
    splay: a.splay.map((v, i) => lerp(v, b.splay[i], t)),
    roll: lerp(a.roll, b.roll, t)
  };
}

/** Returns 21 [x, y, z] points in local space. */
export function buildHand(p) {
  if (p.points) return p.points;
  const points = [[0, 0, 0], THUMB_BASE, ...p.thumb];
  FINGERS.forEach((finger, f) => {
    const splay = rad(p.splay[f]);
    let [x, y, z] = finger.base;
    let bend = 0;
    points.push([x, y, z]);
    finger.segments.forEach((length, j) => {
      bend += rad(p.curls[f][j]);
      const along = Math.cos(bend) * length;
      x += Math.sin(splay) * along;
      y += Math.cos(splay) * along;
      z += Math.sin(bend) * length;
      points.push([x, y, z]);
    });
  });
  return points;
}

/**
 * Places a hand in image space (y down, z negative towards the camera, in units
 * of image height), matching what features.js expects.
 */
export function placeHand(p, { x = 0.5, y = 0.7, size = 0.22, yaw = 0, pitch = 0, roll = 0, side = "Right" } = {}) {
  const r = rad(roll + p.roll);
  const [cy, sy, cp, sp, cr, sr] = [
    Math.cos(yaw), Math.sin(yaw), Math.cos(pitch), Math.sin(pitch), Math.cos(r), Math.sin(r)
  ];
  const mirror = side === "Right" ? 1 : -1;
  return buildHand(p).map(([px, py, pz]) => {
    const oy = py - 0.8;
    const x1 = px * cy + pz * sy;
    const z1 = -px * sy + pz * cy;
    const y2 = oy * cp - z1 * sp;
    const z2 = oy * sp + z1 * cp;
    const x3 = x1 * cr - y2 * sr;
    const y3 = x1 * sr + y2 * cr;
    return { x: x + mirror * x3 * size, y: y - y3 * size, z: -z2 * size };
  });
}
