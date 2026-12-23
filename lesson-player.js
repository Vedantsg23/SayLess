// lesson-player.js
// Plays a recorded sign as a drawn figure. The hand and arm positions come from
// real signers and are made by tools/lesson-motion.py.

import { drawSolidHand, fitCanvas } from "./overlay.js";

const COLORS = { shirt: "#0284c7", sleeve: "#0369a1", face: "#d9f0fd", line: "#0a3352", hair: "#0a3352", hand: "#075985", edge: "#ecf8ff", light: "#38bdf8" };
/** Shoulder widths shown from top to bottom, and how far down the shoulders sit. */
const VIEW = 2.9;
const SHOULDERS = 0.56;
const PAUSE_MS = 800;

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

export function drawFigure(ctx, width, height, pose, { face, units, mirror = false }) {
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
  const rx = face * scale * 1.12;
  const ry = rx * 1.32;
  const head = { x: nose.x, y: nose.y - ry * 0.08 };
  const oval = (x, y, w, h, color, from = 0, to = Math.PI * 2) => {
    ctx.fillStyle = color;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, from, to);
    ctx.fill();
  };
  oval(head.x, head.y - ry * 0.1, rx * 1.12, ry * 1.08, COLORS.hair);
  oval(head.x, head.y + ry * 0.06, rx, ry * 0.96, COLORS.face);
  oval(head.x, head.y - ry * 0.52, rx * 0.98, ry * 0.5, COLORS.hair, Math.PI, Math.PI * 2);
  for (const side of [-1, 1]) oval(head.x + side * rx * 0.4, head.y - ry * 0.12, rx * 0.085, rx * 0.11, COLORS.line);
  line([nose, { x: nose.x, y: nose.y + ry * 0.08 }], COLORS.light, unit * 0.025);
  line([{ x: head.x - rx * 0.24, y: head.y + ry * 0.52 }, { x: head.x + rx * 0.24, y: head.y + ry * 0.52 }], COLORS.line, unit * 0.03);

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

/** Loops one sign on a canvas, with a short rest between repeats. */
export class FigurePlayer {
  constructor(canvas) {
    this.canvas = canvas;
    this.sign = null;
    this.speed = 1;
    this.mirror = false;
    this.playing = false;
    this.position = 0;
    this.request = 0;
  }

  show(file, id, { play = true } = {}) {
    this.stop();
    this.file = file;
    this.sign = file.signs[id];
    // A still figure shows the middle of the sign, where the handshape is clearest.
    this.position = play ? 0 : this.sign.body.length / 2;
    if (play) this.play();
    else this.draw();
  }

  play() {
    if (!this.sign || this.playing) return;
    this.playing = true;
    this.lastTime = null;
    this.request = requestAnimationFrame((t) => this.step(t));
  }

  stop() {
    this.playing = false;
    cancelAnimationFrame(this.request);
  }

  step(time) {
    if (!this.playing) return;
    const frames = Math.min(100, time - (this.lastTime ?? time)) / 1000 * this.file.fps * this.speed;
    this.lastTime = time;
    const end = this.sign.body.length + PAUSE_MS / 1000 * this.file.fps * this.speed;
    this.position = this.position + frames > end ? 0 : this.position + frames;
    this.draw();
    this.request = requestAnimationFrame((t) => this.step(t));
  }

  draw() {
    if (!this.sign) return;
    const { ctx, width, height } = fitCanvas(this.canvas);
    drawFigure(ctx, width, height, poseAt(this.sign, this.position), { face: this.sign.face, units: this.file.units, mirror: this.mirror });
  }
}
