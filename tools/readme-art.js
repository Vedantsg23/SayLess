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
  const stages = [["Webcam", "your browser"], ["MediaPipe", "21 points a hand"], ["Features", "30 frame window"], ["Classifier", "rules, KNN, LSTM"], ["Gloss", "ME STORE GO"], ["Voice", "a full sentence"]];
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

/** A still hand as one path, small enough to repeat many times. */
function handPath(points) {
  return HAND_CONNECTIONS.map(([a, b]) => `M${n(points[a].x)} ${n(points[a].y)}L${n(points[b].x)} ${n(points[b].y)}`).join("");
}

function handshapes() {
  const names = ["A", "B", "C", "I", "L", "O", "V", "W", "Y", "FIST", "THUMBS UP", "I LOVE YOU"];
  const beat = 0.7;
  const total = names.length * beat;
  const cells = names.map((name, i) => {
    const x = 30 + (i % 6) * 192;
    const y = 30 + Math.floor(i / 6) * 232;
    const closed = placeHand(POSES.FIST, { x: x + 90, y: y + 92, size: 62 });
    const open = placeHand(POSES[name], { x: x + 90, y: y + 92, size: 62 });
    const middle = placeHand(mixPoses(POSES.FIST, POSES[name], 0.5), { x: x + 90, y: y + 92, size: 62 });
    // Every hand opens from a fist when the highlight reaches it.
    const at = (i * beat) / total;
    const times = [0, Math.max(0, at - 0.025), at, at + 0.012, at + 0.028, 1].map((t) => Math.min(1, t).toFixed(4)).join(";");
    const shape = [open, open, closed, middle, open, open].map(handPath);
    const joints = open.map((p) => `<circle cx="${n(p.x)}" cy="${n(p.y)}" r="2.6"/>`).join("");
    return `<rect x="${x}" y="${y}" width="180" height="218" rx="12" fill="#0b3a5c" fill-opacity=".55" stroke="#38bdf8" stroke-opacity=".25"/>
<rect x="${x}" y="${y}" width="180" height="218" rx="12" fill="#0284c7" opacity="0">${during(i * beat, (i + 1) * beat + 0.2, total)}</rect>
<path d="${handPath(open)}" fill="none" stroke="#7dd3fc" stroke-width="3" stroke-linecap="round"><animate attributeName="d" dur="${total}s" repeatCount="indefinite" keyTimes="${times}" values="${shape.join(";")}"/></path>
<g fill="#fff">${joints}<animate attributeName="opacity" dur="${total}s" repeatCount="indefinite" keyTimes="${times}" values="1;1;0;0;1;1"/></g>
<text x="${x + 90}" y="${y + 200}" text-anchor="middle" font-size="${name.length > 5 ? 19 : 25}" fill="#fff">${name}</text>`;
  }).join("\n");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 510" role="img" aria-label="Handshapes read without training: ${names.join(", ")}">
<rect width="1200" height="510" rx="18" fill="#04121f"/><g ${FONT}>${cells}</g>
</svg>
`;
}

function motion() {
  const total = 6;
  const loop = `dur="${total}s" repeatCount="indefinite"`;
  const fill = 3;
  const hand = (roll, x) => placeHand(POSES["OPEN PALM"], { x, y: 200, size: 100, roll });
  const steps = Array.from({ length: 25 }, (_, i) => Math.sin((i / 24) * Math.PI * 6));
  const poses = steps.map((s) => hand(-s * 15, 235 + s * 55));
  const times = steps.map((_, i) => (i / 24).toFixed(4)).join(";");
  const wave = (delay, opacity, width) => `<path d="${handPath(poses[0])}" fill="none" stroke="#38bdf8" stroke-width="${width}" stroke-linecap="round" opacity="${opacity}"><animate attributeName="d" ${loop} begin="${delay}s" keyTimes="${times}" values="${poses.map(handPath).join(";")}"/></path>`;
  const cells = Array.from({ length: 30 }, (_, i) => {
    const at = ((i * fill) / 30 / total + 0.001).toFixed(4);
    return `<rect x="${500 + i * 22}" y="92" width="17" height="30" rx="2" fill="#38bdf8"><animate attributeName="opacity" calcMode="discrete" ${loop} keyTimes="0;${at}" values=".18;1"/></rect>`;
  }).join("");
  const bars = [["HELLO", 0.94], ["THANK YOU", 0.04], ["PLEASE", 0.02]].map(([label, value], i) => {
    const y = 196 + i * 48;
    return `<text x="500" y="${y}" font-size="20" fill="${i ? "#7fb2cf" : "#fff"}">${label}</text><rect x="640" y="${y - 14}" width="515" height="16" rx="3" fill="#0b3a5c"/>
<rect x="640" y="${y - 14}" height="16" rx="3" width="${n(515 * value)}" fill="${i ? "#38bdf8" : "#a78bfa"}"><animate attributeName="width" ${loop} keyTimes="0;.45;.58;1" values="6;6;${n(515 * value)};${n(515 * value)}"/></rect>`;
  }).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 400" role="img" aria-label="A waving hand fills a 30 frame window, HELLO scores highest, and the word is spoken.">
<rect width="1200" height="400" rx="18" fill="#04121f"/><path d="M50 72V50H72M398 50H420V72M420 330V352H398M72 352H50V330" fill="none" stroke="#e9f6fe" stroke-opacity=".6" stroke-width="2"/>
${wave(0.24, 0.12, 3)}${wave(0.12, 0.28, 3)}${wave(0, 1, 4)}
<g ${FONT}><text x="500" y="72" font-size="19" fill="#bae6fd">The last 30 frames</text>${cells}${bars}
<g opacity="0"><rect x="500" y="318" width="655" height="46" rx="8" fill="#0284c7"/><text x="520" y="349" font-size="24" fill="#fff">HELLO</text><text x="1135" y="348" text-anchor="end" font-size="19" fill="#e0f2fe">spoken aloud</text>${during(3.7, 5.9, total)}</g></g>
</svg>
`;
}

function training() {
  const total = 8;
  const loop = `dur="${total}s" repeatCount="indefinite"`;
  const panel = (x, title, note) => `<rect x="${x}" y="30" width="364" height="300" rx="12" fill="#0b3a5c" fill-opacity=".55" stroke="#38bdf8" stroke-opacity=".25"/><text x="${x + 24}" y="276" font-size="25" fill="#fff">${title}</text><text x="${x + 24}" y="305" font-size="17" fill="#bae6fd">${note}</text>`;
  const clips = Array.from({ length: 12 }, (_, i) => {
    const x = 62 + (i % 6) * 52;
    const y = 78 + Math.floor(i / 6) * 74;
    return `<g><rect x="${x}" y="${y}" width="42" height="60" rx="5" fill="#38bdf8" fill-opacity=".25" stroke="#7dd3fc"/><path d="${handPath(placeHand(POSES["OPEN PALM"], { x: x + 21, y: y + 31, size: 15, roll: (i % 5) * 9 - 18 }))}" fill="none" stroke="#fff" stroke-width="1.4"/><animate attributeName="opacity" calcMode="discrete" ${loop} keyTimes="0;${(0.01 + i * 0.022).toFixed(3)}" values=".12;1"/></g>`;
  }).join("");
  const curve = Array.from({ length: 41 }, (_, i) => `${i ? "L" : "M"}${n(446 + i * 7.7)} ${n(212 - 140 * (1 - Math.exp(-i / 9)) + Math.sin(i * 1.9) * 5 * Math.exp(-i / 14))}`).join("");
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1200 360" role="img" aria-label="Record clips, train in the browser, share one file.">
<rect width="1200" height="360" rx="18" fill="#04121f"/><g ${FONT}>${panel(30, "Record", "10 to 15 one second clips")}${panel(418, "Train", "In the browser, on your device")}${panel(806, "Share", "One JSON file, model included")}</g>
${clips}
<path d="M442 66V218H760" fill="none" stroke="#7fb2cf" stroke-opacity=".6"/><path d="${curve}" pathLength="1" fill="none" stroke="#a78bfa" stroke-width="4" stroke-linecap="round" stroke-dasharray="1"><animate attributeName="stroke-dashoffset" ${loop} keyTimes="0;.32;.62;1" values="1;1;0;0"/></path>
<g fill="none" stroke="#38bdf8" stroke-width="3"><rect x="836" y="92" width="96" height="104" rx="8"/><rect x="1044" y="92" width="96" height="104" rx="8"/></g><path d="M944 144H1032" stroke="#38bdf8" stroke-width="3" stroke-dasharray="4 9"><animate attributeName="stroke-dashoffset" from="13" to="0" dur=".5s" repeatCount="indefinite"/></path>
<g ${FONT}><g><rect x="852" y="118" width="64" height="52" rx="6" fill="#0284c7"/><text x="884" y="151" text-anchor="middle" font-size="19" fill="#fff">JSON</text><animateTransform attributeName="transform" type="translate" ${loop} keyTimes="0;.66;.84;1" values="0 0;0 0;208 0;208 0" calcMode="spline" keySplines="0 0 1 1;.6 0 .2 1;0 0 1 1"/></g></g>
</svg>
`;
}

for (const [name, draw] of Object.entries({ banner, pipeline, handshapes, motion, training })) {
  writeFileSync(new URL(`${name}.svg`, OUT), draw());
}
