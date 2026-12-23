// word-input.js
// What the ready-made networks see: the signing hand, and where it is next to the
// face. The Indian one also sees the other hand.
//
// The ASL recordings show one hand, because the signers held a phone in the other.
// Following the hand that moves most lets a signer use the left hand, the right
// hand or both. A left hand is flipped, so the network only learns one side.

import { HAND_VALUES, handScale, hasHand, motionEnergy, POSITION_VALUES, SIDES, WINDOW_FRAMES } from "./features.js";

export const PLACE_VALUES = 3;
/** Hand shape, hand speed, place next to the face, and whether each was seen. */
export const WORD_VALUES = HAND_VALUES * 2 + PLACE_VALUES + 2;

/** Quick signs show the hand for less than half a second, a third of the window. */
export const WORD_COVERAGE = 0.3;

const VELOCITY_GAIN = 10;
const FAR = 4;
const clamp = (v) => Math.max(-FAR, Math.min(FAR, v));

/**
 * Where each hand is, measured in face widths from the middle of the face, and
 * how big it looks. Shape alone cannot tell MOM (at the chin) from DAD (at the
 * forehead). Returns null until a face has been seen.
 */
export function handPlaces({ hands, face }) {
  if (!face) return null;
  const out = new Float32Array(PLACE_VALUES * 2);
  SIDES.forEach((side, s) => {
    const points = hands[side]?.points;
    if (!points) return;
    out[s * PLACE_VALUES] = clamp((points[0].x - face.x) / face.width);
    out[s * PLACE_VALUES + 1] = clamp((points[0].y - face.y) / face.width);
    out[s * PLACE_VALUES + 2] = clamp(handScale(points) / face.width);
  });
  return out;
}

/** 0 for the left hand, 1 for the right: the hand that did most of the signing. */
export function signingSide(frames) {
  const score = [0, 0];
  for (const frame of frames) {
    for (const s of [0, 1]) {
      if (hasHand(frame, 0, s)) score[s] += 0.002 + motionEnergy(frame, s);
    }
  }
  return score[0] > score[1] ? 0 : 1;
}

/** Share of frames in which the signing hand was seen. A resting hand does not count. */
export function signingCoverage(frames) {
  const side = signingSide(frames);
  return frames.filter((frame) => hasHand(frame, 0, side)).length / WINDOW_FRAMES;
}

/** Network input for 30 frame vectors. `places` holds handPlaces() for each. */
export function wordInput(frames, places, side = signingSide(frames)) {
  const out = new Float32Array(WINDOW_FRAMES * WORD_VALUES);
  describe(out, frames, places, side, side === 0 ? -1 : 1, WORD_VALUES, 0);
  return out;
}

/**
 * The same for languages in which many words need both hands: the signing hand
 * first, then the other one, flipped the same way.
 */
export function twoHandInput(frames, places, side = signingSide(frames)) {
  const out = new Float32Array(WINDOW_FRAMES * WORD_VALUES * 2);
  const flip = side === 0 ? -1 : 1;
  describe(out, frames, places, side, flip, WORD_VALUES * 2, 0);
  describe(out, frames, places, 1 - side, flip, WORD_VALUES * 2, WORD_VALUES);
  return out;
}

/** Writes what one hand does into rows of `width` values, from column `start`. */
function describe(out, frames, places, side, flip, width, start) {
  frames.forEach((frame, i) => {
    if (!hasHand(frame, 0, side)) return;
    const row = i * width + start;
    const shape = side * HAND_VALUES;
    const speed = POSITION_VALUES + shape;
    for (let k = 0; k < HAND_VALUES; k++) {
      const sign = k % 3 === 0 ? flip : 1;
      out[row + k] = frame[shape + k] * sign;
      out[row + HAND_VALUES + k] = frame[speed + k] * sign * VELOCITY_GAIN;
    }
    out[row + WORD_VALUES - 2] = 1;
    const place = places[i];
    if (!place) return;
    const at = row + HAND_VALUES * 2;
    out[at] = place[side * PLACE_VALUES] * flip;
    out[at + 1] = place[side * PLACE_VALUES + 1];
    out[at + 2] = place[side * PLACE_VALUES + 2];
    out[row + WORD_VALUES - 1] = 1;
  });
}
