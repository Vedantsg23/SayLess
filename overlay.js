// overlay.js
// Canvas drawing: solid hands, tracked skeletons and motion trails.

import { HAND_CONNECTIONS } from "./hand-model.js";
import { SIDES } from "./features.js";

export const SIDE_COLORS = { Left: "#38bdf8", Right: "#5eead4" };
const TRAIL_POINTS = [0, 4, 8, 12, 16, 20];
const TRAIL_FRAMES = 15;
const FINGER_CHAINS = [[1, 2, 3, 4], [5, 6, 7, 8], [9, 10, 11, 12], [13, 14, 15, 16], [17, 18, 19, 20]];

const path = (ctx, points) => {
  ctx.beginPath();
  points.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
};

/** Shaded hand built from thick strokes, ordered so nearer fingers cover the palm. */
export function drawSolidHand(ctx, points, { fill = "#0b5a8c", edge = "#04121f", light = "#38bdf8" } = {}) {
  const size = Math.hypot(points[9].x - points[0].x, points[9].y - points[0].y);
  const mean = (list) => list.reduce((s, i) => s + points[i].z, 0) / list.length;
  // Widen the heel of the hand, which the 21 points reduce to a single dot.
  const [wrist, little, index] = [points[0], points[17], points[5]];
  const heel = (k) => ({ x: wrist.x + (index.x - little.x) * k, y: wrist.y + (index.y - little.y) * k });
  const palm = [heel(-0.16), heel(0.16), ...[1, 5, 9, 13, 17].map((i) => points[i])];
  const palmDepth = mean([0, 5, 9, 13, 17]);
  ctx.save();
  ctx.lineCap = ctx.lineJoin = "round";

  const drawPalm = () => {
    for (const [color, extra] of [[edge, 0.05], [fill, 0]]) {
      path(ctx, palm);
      ctx.closePath();
      ctx.fillStyle = ctx.strokeStyle = color;
      ctx.lineWidth = size * (0.24 + extra);
      ctx.fill();
      ctx.stroke();
    }
  };
  const drawFinger = (chain) => {
    const line = chain.map((i) => points[i]);
    const width = size * (chain[0] === 1 ? 0.25 : chain[0] === 17 ? 0.19 : 0.225);
    const shade = ctx.createLinearGradient(line[0].x, line[0].y, line[3].x, line[3].y);
    shade.addColorStop(0, fill);
    shade.addColorStop(1, light);
    for (const [color, w] of [[edge, width + size * 0.05], [shade, width]]) {
      path(ctx, line);
      ctx.strokeStyle = color;
      ctx.lineWidth = w;
      ctx.stroke();
    }
  };

  const order = FINGER_CHAINS.map((chain) => ({ depth: mean(chain.slice(1)), draw: () => drawFinger(chain) }));
  order.push({ depth: palmDepth - size * 0.02, draw: drawPalm });
  order.sort((a, b) => b.depth - a.depth).forEach((part) => part.draw());
  ctx.restore();
}

export function drawSkeleton(ctx, points, color, scale = 1) {
  ctx.save();
  ctx.strokeStyle = color;
  ctx.lineWidth = 2.5 * scale;
  ctx.lineCap = "round";
  ctx.beginPath();
  for (const [a, b] of HAND_CONNECTIONS) {
    ctx.moveTo(points[a].x, points[a].y);
    ctx.lineTo(points[b].x, points[b].y);
  }
  ctx.stroke();
  points.forEach((p, i) => {
    const tip = i % 4 === 0;
    ctx.beginPath();
    ctx.arc(p.x, p.y, (tip ? 5 : 3.4) * scale, 0, Math.PI * 2);
    ctx.fillStyle = tip ? "#fff" : color;
    ctx.fill();
  });
  ctx.restore();
}

export class MotionTrail {
  constructor() {
    this.history = [];
  }

  push(hands) {
    this.history.push(hands);
    if (this.history.length > TRAIL_FRAMES) this.history.shift();
  }

  clear() {
    this.history = [];
  }

  draw(ctx, project, scale = 1) {
    ctx.save();
    ctx.lineCap = "round";
    for (const side of SIDES) {
      ctx.strokeStyle = SIDE_COLORS[side];
      for (let i = 1; i < this.history.length; i++) {
        const from = this.history[i - 1][side]?.points;
        const to = this.history[i][side]?.points;
        if (!from || !to) continue;
        const age = i / this.history.length;
        ctx.globalAlpha = age * 0.6;
        ctx.lineWidth = (1 + age * 5) * scale;
        ctx.beginPath();
        for (const p of TRAIL_POINTS) {
          const a = project(from[p]);
          const b = project(to[p]);
          ctx.moveTo(a.x, a.y);
          ctx.lineTo(b.x, b.y);
        }
        ctx.stroke();
      }
    }
    ctx.restore();
  }
}

/** Sizes a canvas to its CSS box and returns a context in CSS pixels. */
export function fitCanvas(canvas) {
  const ratio = Math.min(2, window.devicePixelRatio || 1);
  const { clientWidth: width, clientHeight: height } = canvas;
  const w = Math.round(width * ratio);
  const h = Math.round(height * ratio);
  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w;
    canvas.height = h;
  }
  const ctx = canvas.getContext("2d");
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, width, height);
  return { ctx, width, height };
}
