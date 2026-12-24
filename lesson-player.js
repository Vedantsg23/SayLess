// lesson-player.js
// Plays recorded signs as a drawn figure, one at a time or joined into a
// sentence. The hand and arm positions come from real signers and are made by
// tools/lesson-motion.py.

import { drawSolidHand, fitCanvas } from "./overlay.js";

const COLORS = { shirt: "#0284c7", sleeve: "#0369a1", face: "#d9f0fd", line: "#0a3352", hair: "#0a3352", hand: "#075985", edge: "#ecf8ff", light: "#38bdf8" };
/** Shoulder widths shown from top to bottom, and how far down the shoulders sit. */
const VIEW = 2.9;
const SHOULDERS = 0.56;
const PAUSE_MS = 800;
/** Signs are recorded in 1/200 of a shoulder width, 25 times a second. */
export const UNITS = 200;
export const FPS = 25;

const mix = (a, b, t) => (a && b ? a.map((v, i) => v + (b[i] - v) * t) : a || b);
const pairs = (list) => Array.from({ length: list.length / 2 }, (_, i) => ({ x: list[i * 2], y: list[i * 2 + 1] }));
const triples = (list) => Array.from({ length: list.length / 3 }, (_, i) => ({ x: list[i * 3], y: list[i * 3 + 1], z: list[i * 3 + 2] }));

/** Positions at a fractional frame number. Hands that are out of view are null. */
export function poseAt(sign, position) {
  const last = sign.body.length - 1;
  const at = Math.max(0, Math.min(last, position));
  const a = Math.floor(at);
  const b = Math.min(last, a + 1);
  const hand = (track) => {
    const points = track && mix(track[a], track[b], at - a);
    return points ? triples(points) : null;
  };
  return { body: pairs(mix(sign.body[a], sign.body[b], at - a)), main: hand(sign.main), other: hand(sign.other) };
}

/**
 * Draws one moment. `brows` runs from -1 (lowered) to 1 (raised), `turn` moves the
 * face sideways for a headshake, and `lean` brings the head forward.
 */
export function drawFigure(ctx, width, height, pose, { face, mirror = false, brows = 0, turn = 0, lean = 0 }) {
  const units = UNITS;
  const scale = Math.min(height / VIEW, width / 3) / units;
  const project = (p) => ({ x: width / 2 + p.x * scale * (mirror ? -1 : 1), y: height * SHOULDERS + p.y * scale, z: (p.z ?? 0) * scale });
  const [near, far, nearElbow, farElbow, nearWrist, farWrist, nose] = pose.body.map(project);
  const unit = scale * units;
  const line = (points, color, size) => {
    ctx.strokeStyle = color;
    ctx.lineWidth = size;
    ctx.beginPath();
    points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
    ctx.stroke();
  };
  ctx.save();
  ctx.lineCap = ctx.lineJoin = "round";

  // Body
  const centre = { x: (near.x + far.x) / 2, y: (near.y + far.y) / 2 };
  line([{ x: centre.x, y: centre.y + unit * 0.05 }, { x: nose.x, y: nose.y }], COLORS.light, unit * 0.3);
  ctx.fillStyle = COLORS.shirt;
  ctx.strokeStyle = COLORS.shirt;
  ctx.lineWidth = unit * 0.28;
  ctx.beginPath();
  ctx.moveTo(near.x, near.y + unit * 0.06);
  ctx.lineTo(far.x, far.y + unit * 0.06);
  ctx.lineTo(centre.x + (far.x - centre.x) * 0.82, height + unit);
  ctx.lineTo(centre.x + (near.x - centre.x) * 0.82, height + unit);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Head
  const rx = face * scale * 1.12 * (1 + lean * 0.05);
  const ry = rx * 1.32;
  const head = { x: nose.x + turn * rx * 0.12, y: nose.y - ry * 0.08 + lean * ry * 0.06 };
  // The features slide further than the head, which reads as a turn.
  const look = head.x + turn * rx * 0.3;
  const oval = (x, y, w, h, color, from = 0, to = Math.PI * 2) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, from, to);
    ctx.fill();
  };
  oval(head.x, head.y - ry * 0.1, rx * 1.12, ry * 1.08, COLORS.hair);
  oval(head.x, head.y + ry * 0.06, rx, ry * 0.96, COLORS.face);
  oval(head.x, head.y - ry * 0.52, rx * 0.98, ry * 0.5, COLORS.hair, Math.PI, Math.PI * 2);
  for (const side of [-1, 1]) {
    oval(look + side * rx * 0.4, head.y - ry * 0.12, rx * 0.085, rx * (0.11 + Math.max(0, brows) * 0.03), COLORS.line);
    // Raised brows arch. Lowered brows drop towards the nose.
    const y = head.y - ry * (0.29 + brows * 0.09);
    const drop = Math.max(0, -brows) * ry * 0.05;
    line([{ x: look + side * rx * 0.58, y: y - drop * 0.4 }, { x: look + side * rx * 0.4, y: y - ry * (0.02 + Math.max(0, brows) * 0.04) }, { x: look + side * rx * 0.22, y: y + drop }], COLORS.line, unit * 0.028);
  }
  line([{ x: look, y: nose.y }, { x: look, y: nose.y + ry * 0.08 }], COLORS.light, unit * 0.025);
  line([{ x: look - rx * 0.24, y: head.y + ry * 0.52 }, { x: look + rx * 0.24, y: head.y + ry * 0.52 }], COLORS.line, unit * 0.03);

  // Arms and hands. The signing hand is drawn last, on top.
  const arms = [[far, farElbow, farWrist, pose.other], [near, nearElbow, nearWrist, pose.main]];
  for (const [shoulder, elbow, poseWrist, hand] of arms) {
    const points = hand?.map(project);
    const wrist = points?.[0] ?? poseWrist;
    line([{ x: shoulder.x, y: shoulder.y + unit * 0.06 }, elbow], COLORS.edge, unit * 0.31);
    line([{ x: shoulder.x, y: shoulder.y + unit * 0.06 }, elbow, wrist], COLORS.edge, unit * 0.22);
    line([{ x: shoulder.x, y: shoulder.y + unit * 0.06 }, elbow], COLORS.sleeve, unit * 0.27);
    line([elbow, wrist], COLORS.hand, unit * 0.17);
    if (points) drawSolidHand(ctx, points, { fill: COLORS.hand, edge: COLORS.edge, light: COLORS.light });
    else oval(wrist.x, wrist.y + unit * 0.08, unit * 0.13, unit * 0.16, COLORS.hand);
  }
  ctx.restore();
}

/* ---------- Joining signs into a sentence ---------- */

const JOIN = 7;
const LETTER_FRAMES = 15;
/** Where letters are spelled: beside the signing shoulder. A palm is about a third of the shoulders. */
const SPELLING = { x: -118, y: 8, palm: 68 };
const ARM = [-100, 0, 100, 0, -138, 104, 116, 128, SPELLING.x, SPELLING.y, 112, 238, 0, -124];

/** The hand in the middle of a sign, in palm lengths from the wrist, like the letters. */
export function handshape(sign) {
  const hand = sign.main[Math.floor(sign.main.length / 2)] || sign.main.find(Boolean);
  const points = triples(hand);
  const [wrist, knuckle] = [points[0], points[9]];
  const palm = Math.hypot(knuckle.x - wrist.x, knuckle.y - wrist.y, knuckle.z - wrist.z);
  return { points: points.map((p) => [(p.x - wrist.x) / palm, (wrist.y - p.y) / palm, (wrist.z - p.z) / palm]) };
}

/** Letters of the ASL alphabet as one more recorded sign. */
export function spell(letters, alphabet) {
  const sign = { face: 42, body: [], main: [], letters: [] };
  const add = (points, move, letter) => {
    const x = SPELLING.x + move[0] * SPELLING.palm;
    const y = SPELLING.y - move[1] * SPELLING.palm;
    const body = [...ARM];
    [body[8], body[9]] = [x, y];
    sign.body.push(body);
    // The alphabet is a right hand seen palm first: its thumb side points to the viewer's right.
    sign.main.push(points.flatMap(([px, py, pz]) => [x + px * SPELLING.palm, y - py * SPELLING.palm, -pz * SPELLING.palm]));
    sign.letters.push(letter);
  };
  let before = null;
  letters.forEach((letter, k) => {
    const shape = alphabet[letter];
    if (!shape) return;
    // A double letter slides sideways, so it does not look like one long letter.
    const slide = letters[k - 1] === letter ? -0.4 : 0;
    const steps = shape.stroke ?? [{ points: shape.points, move: [0, 0, 0] }];
    const first = steps[0].points;
    for (let i = 1; before && i < 5; i++) add(before.points.map((p, j) => mix(p, first[j], i / 5)), mix(before.move, [slide, 0, 0], i / 5), letter);
    const frames = shape.stroke ? 26 : LETTER_FRAMES;
    for (let i = 0; i < frames; i++) {
      const at = (i / (frames - 1)) * (steps.length - 1);
      const a = steps[Math.floor(at)];
      const b = steps[Math.ceil(at)];
      add(a.points.map((p, j) => mix(p, b.points[j], at % 1)), mix(a.move, b.move, at % 1).map((v, j) => v + (j ? 0 : slide)), letter);
    }
    before = { points: steps.at(-1).points, move: [slide + steps.at(-1).move[0], steps.at(-1).move[1], 0] };
  });
  return sign;
}

const ease = (t) => t * t * (3 - 2 * t);
const moved = (hand, x, y) => hand.map((v, i) => v + (i % 3 === 0 ? x - hand[0] : i % 3 === 1 ? y - hand[1] : 0));

/** A moment between two signs. A hand seen in only one of them travels with its arm. */
function between(a, b, t) {
  const body = mix(a.body, b.body, t);
  const hand = (from, to, wrist) => {
    if (from && to) return mix(from, to, t);
    if (!from && !to) return 0;
    return moved(from || to, body[wrist], body[wrist + 1]);
  };
  return { body, main: hand(a.main, b.main, 8), other: hand(a.other, b.other, 10), face: a.face + (b.face - a.face) * t };
}

const frameOf = (sign, i) => ({ body: sign.body[i], main: sign.main[i], other: sign.other?.[i] ?? 0, face: sign.face });
const BROWS = { up: 1, down: -1 };

const SLACK = 18;
/**
 * The part of a recording that is the sign itself. People raise their hand from
 * their lap and drop it again, which has no place between two signs.
 */
export function signSpan(sign) {
  const heights = sign.body.map((frame) => frame[9]);
  const n = heights.length;
  const lowest = Math.max(...heights.slice(Math.floor(n * 0.25), Math.ceil(n * 0.75))) + SLACK;
  const inside = (i) => heights[i] <= lowest && sign.main[i];
  let start = 0;
  let end = n - 1;
  while (start < n * 0.25 && !inside(start)) start++;
  while (end > n * 0.75 && !inside(end)) end--;
  return [start, end];
}

/**
 * Lays signs end to end with a short movement between them.
 * `parts` holds { sign, face, gap }. Each frame knows which part it belongs to.
 */
export function joinSigns(parts) {
  const frames = [];
  let last = null;
  parts.forEach(({ sign, face, gap = 0 }, index) => {
    const [start, end] = sign.letters ? [0, sign.body.length - 1] : signSpan(sign);
    const first = frameOf(sign, start);
    if (last) {
      // A longer way takes longer, so the hands keep an even pace.
      const way = Math.hypot(first.body[8] - last.body[8], first.body[9] - last.body[9]);
      const steps = Math.round(JOIN + way / 60 + gap);
      for (let i = 1; i < steps; i++) frames.push({ ...between(last, first, ease(i / steps)), index, expression: face });
    }
    for (let i = start; i <= end; i++) frames.push({ ...frameOf(sign, i), index, expression: face, letter: sign.letters?.[i] });
    last = frameOf(sign, end);
  });
  // The face arrives and leaves gradually.
  let brows = 0;
  let shake = 0;
  let lean = 0;
  const near = (value, goal) => value + Math.max(-0.2, Math.min(0.2, goal - value));
  frames.forEach((frame, i) => {
    brows = near(brows, BROWS[frame.expression] ?? 0);
    lean = near(lean, frame.expression === "up" || frame.expression === "down" ? 1 : 0);
    shake = near(shake, frame.expression === "shake" ? 1 : 0);
    Object.assign(frame, { brows, lean, turn: shake * Math.sin(i * 0.62) });
  });
  return frames;
}

/* ---------- Players ---------- */

/** Plays frames on a canvas, over and over with a rest in between. */
class CanvasPlayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.speed = 1;
    this.mirror = false;
    this.playing = false;
    this.position = 0;
    this.request = 0;
    this.length = 0;
    this.range = null;
  }

  get ready() {
    return this.length > 0;
  }

  play() {
    if (!this.ready || this.playing) return;
    this.playing = true;
    this.lastTime = null;
    this.request = requestAnimationFrame((t) => this.step(t));
  }

  stop() {
    this.playing = false;
    cancelAnimationFrame(this.request);
  }

  clear() {
    this.stop();
    this.length = 0;
  }

  step(time) {
    if (!this.playing) return;
    const frames = Math.min(100, time - (this.lastTime ?? time)) / 1000 * FPS * this.speed;
    this.lastTime = time;
    const [start, stop] = this.range ?? [0, this.length];
    const end = stop + PAUSE_MS / 1000 * FPS * this.speed;
    const next = this.position + frames;
    if (next > end && !this.range && this.onend?.() === false) return this.stop();
    this.position = next > end ? start : next;
    this.draw();
    this.request = requestAnimationFrame((t) => this.step(t));
  }

  draw() {
    if (!this.ready) return;
    const { ctx, width, height } = fitCanvas(this.canvas);
    this.paint(ctx, width, height);
  }
}

/** Loops one sign. */
export class FigurePlayer extends CanvasPlayer {
  show(sign, { play = true } = {}) {
    this.stop();
    this.sign = sign;
    this.length = sign.body.length;
    // A still figure shows the middle of the sign, where the handshape is clearest.
    this.position = play ? 0 : this.length / 2;
    if (play) this.play();
    else this.draw();
  }

  paint(ctx, width, height) {
    drawFigure(ctx, width, height, poseAt(this.sign, this.position), { face: this.sign.face, mirror: this.mirror });
  }
}

/** Plays a whole sentence and says which sign is on screen through `onpart(index, letter)`. */
export class SentencePlayer extends CanvasPlayer {
  show(parts, { play = true, at = 0 } = {}) {
    this.stop();
    this.frames = joinSigns(parts);
    this.length = this.frames.length;
    this.range = null;
    this.position = at;
    this.shown = null;
    if (play) this.play();
    else this.draw();
  }

  /** Repeats one sign of the sentence, or plays all of it again when `index` is null. */
  focus(index) {
    if (!this.ready || (index === null && !this.range)) return;
    const from = index === null ? -1 : this.frames.findIndex((f) => f.index === index);
    const next = from < 0 ? null : [from, this.frames.findLastIndex((f) => f.index === index) + 1];
    if (next?.join() === this.range?.join()) return;
    this.range = next;
    this.position = this.playing ? next?.[0] ?? 0 : next ? (next[0] + next[1]) / 2 : 0;
    this.draw();
  }

  /** Jumps to the middle of a sign when paused, or to its start when playing. */
  jumpTo(index) {
    const own = this.frames.flatMap((f, i) => (f.index === index ? [i] : []));
    if (!own.length) return;
    this.range = null;
    this.position = this.playing ? own[0] : own[Math.floor(own.length / 2)];
    this.draw();
  }

  paint(ctx, width, height) {
    const at = Math.min((this.range?.[1] ?? this.length) - 1, this.position);
    const a = this.frames[Math.floor(at)];
    const b = this.frames[Math.ceil(at)];
    const t = at % 1;
    const now = between(a, b, t);
    const hand = (points) => (points ? triples(points) : null);
    drawFigure(ctx, width, height, { body: pairs(now.body), main: hand(now.main), other: hand(now.other) }, {
      face: now.face, mirror: this.mirror, brows: a.brows, lean: a.lean, turn: a.turn + (b.turn - a.turn) * t
    });
    const key = `${a.index} ${a.letter ?? ""}`;
    if (key !== this.shown) {
      this.shown = key;
      this.onpart?.(a.index, a.letter);
    }
  }
}
