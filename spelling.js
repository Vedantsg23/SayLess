// spelling.js
// Plays a word letter by letter with the ASL alphabet, for the 3D signer on the
// main page. The handshapes come from films of real hands (tools/letter-poses.js).

import { mixPoses } from "./hand-model.js";

export const MAX_LETTERS = 12;
const HOLD_MS = 950;
const MOVE_MS = 380;
const REST_MS = 900;
const SLIDE = [-0.45, 0, 0];
const STILL = [0, 0, 0];
const ease = (t) => t * t * (3 - 2 * t);
const mix = (a, b, t) => a.map((v, i) => v + (b[i] - v) * t);

/** Keeps the letters A to Z of whatever was typed. É counts as E. */
export const toLetters = (text) => text.normalize("NFD").toUpperCase().replace(/[^A-Z]/g, "").slice(0, MAX_LETTERS);

let loading = null;
/** Downloads the handshapes once. A failed download can be tried again. */
export function loadAlphabet() {
  loading ??= fetch("assets/models/asl-poses.json").then((r) => {
    if (!r.ok) throw new Error("The alphabet could not be downloaded.");
    return r.json();
  }).catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}

export class WordSpeller {
  constructor(alphabet, word) {
    this.steps = [...word].map((letter, i) => ({
      letter, shape: alphabet[letter],
      // A double letter slides sideways, so it does not look like one long letter.
      from: word[i - 1] === letter ? SLIDE : STILL
    }));
    let time = 0;
    for (const step of this.steps) {
      step.start = time;
      time += (step.shape.ms ?? 0) + HOLD_MS + MOVE_MS;
    }
    this.length = time + REST_MS;
  }

  /** When a letter starts, to jump to it. */
  startOf(index) {
    return this.steps[index].start;
  }

  /** The hand at a time: its pose, how far it has moved in palm lengths, and the letter it shows. */
  at(time) {
    const clock = time % this.length;
    const index = this.steps.findLastIndex((step) => step.start <= clock);
    const step = this.steps[index];
    const next = this.steps[(index + 1) % this.steps.length];
    const last = index === this.steps.length - 1;
    const spent = clock - step.start;
    const drawing = step.shape.ms ?? 0;
    const held = drawing + HOLD_MS + (last ? REST_MS : 0);
    const { pose, move } = this.drawn(step, drawing ? Math.min(1, spent / drawing) : 1);
    if (spent <= held) return { index, letter: step.letter, pose, move };
    const t = ease(Math.min(1, (spent - held) / MOVE_MS));
    return { index, letter: step.letter, pose: mixPoses(pose, next.shape, t), move: mix(move, next.from, t) };
  }

  drawn({ shape, from }, progress) {
    if (!shape.stroke) return { pose: shape, move: from };
    const at = progress * (shape.stroke.length - 1);
    const i = Math.min(shape.stroke.length - 2, Math.floor(at));
    const [a, b] = [shape.stroke[i], shape.stroke[i + 1]];
    return { pose: mixPoses(a, b, at - i), move: mix(a.move, b.move, at - i).map((v, k) => v + from[k]) };
  }
}
