// tools/letter-poses.js
// Turns filmed hands into poses for the 3D signer, one for each ASL letter.
// The hands are the public domain ones in tests/letter-samples.json.
// Run with: npm run letter-poses

import { readFileSync, writeFileSync } from "node:fs";
import { buildHand, fitBones, POSES } from "../hand-model.js";

const { held, drawn } = JSON.parse(readFileSync(new URL("../tests/letter-samples.json", import.meta.url), "utf8"));
// The part of each film where the letter is drawn, in milliseconds.
const DRAWN = { J: [530, 2140], Z: [260, 1610] };
const KEY_MS = 95;
const round = (p) => p.map((v) => Math.round(v * 1000) / 1000);
/** Image points run down and away from the camera. The figure's run up and towards the viewer. */
const flip = ([x, y, z]) => [x, -y, -z];
const pose = (points) => fitBones(points.map(flip)).map(round);

const letters = Object.fromEntries(Object.entries(held).map(([letter, points]) => [letter, { points: pose(points) }]));
// These films show the palm. Signers turn the back of the hand to the viewer and point across the body.
for (const letter of ["G", "H", "P", "Q"]) letters[letter].points = letters[letter].points.map(([x, y, z]) => [-x, y, -z]);

// Fists lose the exact place of the thumb on the figure's proportions, so they are modelled by hand.
const T = {
  curls: [[57, 81, 28], [79, 102, 40], [92, 93, 45], [93, 103, 54]],
  thumb: [[0.51, 0.56, 0.26], [0.3, 0.95, 0.34], [0.14, 1.19, 0.46]], splay: [6, -1, 0, 0], roll: 0
};
for (const [letter, shape] of [["A", POSES.A], ["S", POSES.FIST], ["T", T]]) letters[letter] = { points: buildHand(shape).map(round) };

// J and Z keep the path of the wrist, in palm lengths from where it started.
for (const [letter, { frames }] of Object.entries(drawn)) {
  const [from, to] = DRAWN[letter];
  const film = frames.filter(([time]) => time >= from && time <= to);
  const wrist = flip(film[0][1][0]);
  const size = Math.hypot(...flip(film[0][1][9]).map((v, k) => v - wrist[k]));
  const count = Math.round((to - from) / KEY_MS);
  const stroke = Array.from({ length: count + 1 }, (_, i) => {
    const [, points] = film[Math.round((i / count) * (film.length - 1))];
    const [x, y] = flip(points[0]).map((v, k) => (v - wrist[k]) / size);
    return { points: pose(points), move: round([x, y, 0]) };
  });
  letters[letter] = { points: stroke[0].points, ms: to - from, stroke };
}

writeFileSync(new URL("../assets/models/asl-poses.json", import.meta.url), `${JSON.stringify(letters)}\n`);
