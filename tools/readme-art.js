// tools/readme-art.js
// Draws the animated SVGs in the README from the same hand model the app uses.
// Run with: npm run readme-art

import { writeFileSync } from "node:fs";
import { HAND_CONNECTIONS, mixPoses, placeHand, POSES } from "../hand-model.js";

const OUT = new URL("../assets/readme/", import.meta.url);
const FONT = "font-family=\"'Host Grotesk','Segoe UI',system-ui,sans-serif\"";
const n = (v) => v.toFixed(1);
const smooth = (t) => t * t * (3 - 2 * t);

/** Each pose is held, then eased into the next one. */
function timeline(names, { hold = 1.3, move = 0.4, steps = 4 }) {
  const step = hold + move;
  const total = step * names.length;
  const keys = [];
  names.forEach((name, i) => {
    const next = POSES[names[(i + 1) % names.length]];
    keys.push({ at: i * step, pose: POSES[name] });
    for (let s = 0; s <= steps; s++) {
      keys.push({ at: i * step + hold + (move * s) / steps, pose: mixPoses(POSES[name], next, smooth(s / steps)) });
    }
  });
  return { total, step, keys, times: keys.map((k) => (k.at / total).toFixed(4)).join(";") };
}

function animatedHand(line, place) {
  const frames = line.keys.map((k) => placeHand(k.pose, place));
  const animate = (attribute, values) =>
    `<animate attributeName="${attribute}" dur="${line.total}s" repeatCount="indefinite" keyTimes="${line.times}" values="${values.join(";")}"/>`;
  const bones = frames.map((p) => HAND_CONNECTIONS.map(([a, b]) => `M${n(p[a].x)} ${n(p[a].y)}L${n(p[b].x)} ${n(p[b].y)}`).join(""));
  const joints = frames[0].map((p, i) => `<circle r="${i % 4 === 0 && i ? 6 : 4.5}" cx="${n(p.x)}" cy="${n(p.y)}">${animate("cx", frames.map((f) => n(f[i].x)))}${animate("cy", frames.map((f) => n(f[i].y)))}</circle>`);
  return `<path d="${bones[0]}" fill="none" stroke="#38bdf8" stroke-width="4" stroke-linecap="round">${animate("d", bones)}</path><g fill="#fff">${joints.join("")}</g>`;
}

/** Shows an element only between two moments of a loop. */
function during(from, to, total) {
  const times = [0, from, from + 0.12, to - 0.12, to, total].map((t) => Math.min(1, Math.max(0, t / total)));
  for (let i = 1; i < times.length; i++) times[i] = Math.max(times[i], times[i - 1]);
  return `<animate attributeName="opacity" dur="${total}s" repeatCount="indefinite" keyTimes="${times.map((t) => t.toFixed(4)).join(";")}" values="0;0;1;1;0;0"/>`;
}

function banner() {
  const letters = ["V", "O", "I", "L", "A"];
  const line = timeline(letters, {});
  const caption = letters.map((letter, i) =>
    `<text x="905" y="396" text-anchor="middle" font-size="26" fill="#bae6fd" opacity="${i ? 0 : 1}">${letter}${during(i * line.step, i * line.step + line.step, line.total)}</text>`).join("");
  const spelled = letters.map((letter, i) => {
    const at = (i * line.step + 0.5) / line.total;
    return `<text x="${98 + i * 38}" y="346" text-anchor="middle" font-size="40" fill="#38bdf8">${letter}<animate attributeName="opacity" calcMode="discrete" dur="${line.total}s" repeatCount="indefinite" keyTimes="0;${at.toFixed(4)};1" values="0;1;1"/></text>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 440" role="img" aria-label="SayLess. A tracked hand spells V, O, I, L, A.">
<defs><radialGradient id="g" cx="75%" cy="110%" r="85%"><stop offset="0" stop-color="#0ea5e9"/><stop offset=".5" stop-color="#075985"/><stop offset="1" stop-color="#04121f"/></radialGradient></defs>
<rect width="1200" height="440" rx="18" fill="url(#g)"/>
<g ${FONT}><text x="76" y="196" font-size="136" font-weight="500" letter-spacing="-8" fill="#e9f6fe">SAYLESS</text>
<text x="84" y="252" font-size="29" fill="#bae6fd">Sign it. Hear it. In the sign language you choose.</text>
<path d="M84 366H300" stroke="#e9f6fe" stroke-opacity=".3"/>${spelled}${caption}</g>
<g fill="none" stroke="#e9f6fe" stroke-width="2"><path d="M745 60V36H769M1041 36H1065V60M1065 356V380H1041M769 380H745V356"/></g>
${animatedHand(line, { x: 905, y: 215, size: 145 })}
</svg>
`;
}

function pipeline() {
  const stages = [["Webcam", "your browser"], ["MediaPipe", "21 points a hand"], ["Features", "30 frame window"], ["Classifier", "KNN or LSTM"], ["Gloss", "ME STORE GO"], ["Voice", "a full sentence"]];
  const width = 170;
  const gap = 24;
  const total = 6;
  const boxes = stages.map(([title, note], i) => {
    const x = 30 + i * (width + gap);
    return `<rect x="${x}" y="50" width="${width}" height="100" rx="10" fill="#0b3a5c" stroke="#38bdf8" stroke-opacity=".35"/>
<rect x="${x}" y="50" width="${width}" height="100" rx="10" fill="#0284c7" opacity="0">${during(i * 0.9, i * 0.9 + 1.3, total)}</rect>
<text x="${x + width / 2}" y="97" text-anchor="middle" font-size="23" fill="#fff">${title}</text><text x="${x + width / 2}" y="125" text-anchor="middle" font-size="15" fill="#bae6fd">${note}</text>`;
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 200" role="img" aria-label="Webcam, MediaPipe, features, classifier, gloss, voice">
<rect width="1200" height="200" rx="18" fill="#04121f"/><path d="M30 100H1170" stroke="#38bdf8" stroke-width="3" stroke-dasharray="4 10"><animate attributeName="stroke-dashoffset" from="14" to="0" dur=".6s" repeatCount="indefinite"/></path>
<g ${FONT}>${boxes}</g>
</svg>
`;
}

writeFileSync(new URL("banner.svg", OUT), banner());
writeFileSync(new URL("pipeline.svg", OUT), pipeline());
