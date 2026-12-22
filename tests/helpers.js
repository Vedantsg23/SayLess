import { mixPoses, placeHand, POSES } from "../hand-model.js";
import { FRAME_VALUES, FrameResampler, WINDOW_FRAMES } from "../features.js";

export const handOf = (shape, place = {}) => ({
  side: place.side ?? "Right", score: 1, points: placeHand(POSES[shape], place)
});

/** Records `WINDOW_FRAMES` ticks from a function of time that returns hands. */
export function record(handsAt, fps = 30) {
  const resampler = new FrameResampler();
  const ticks = [];
  for (let t = 0; ticks.length < WINDOW_FRAMES; t += 1000 / fps) {
    ticks.push(...resampler.push({ time: t, hands: handsAt(t), nonManual: null }));
  }
  const out = new Float32Array(WINDOW_FRAMES * FRAME_VALUES);
  ticks.slice(0, WINDOW_FRAMES).forEach((v, i) => out.set(v, i * FRAME_VALUES));
  return out;
}

export { mixPoses, placeHand, POSES };
