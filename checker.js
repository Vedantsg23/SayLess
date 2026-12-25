// checker.js
// Checks one expected sign. Reading any sign at all is hard, but a lesson knows
// which one should come, so a quick or slightly different attempt can count too.
// When an attempt does not count, this says what to change.

import { HoldDecoder } from "./decoder.js";
import { doubleSpeed, FrameResampler, FRAME_VALUES, handScale, HAND_VALUES, hasHand, POSITION_VALUES, SIDES, SlidingWindow, WINDOW_FRAMES } from "./features.js";
import { Likeness, momentsOf } from "./likeness.js";
import { drawsLetter, knowsLetter } from "./letter-model.js";
import { StrokeDecoder } from "./letter-motion.js";
import { BACKGROUND, BUILT_IN_WORDS, OTHER_OUTPUTS, otherScore } from "./lstm-model.js";
import { loadSign, signFor } from "./signs.js";
import { classifyStatic, PoseKNN } from "./static-classifier.js";
import { handPlaces, PLACE_VALUES, signingCoverage, twoHandInput, WORD_COVERAGE, WORD_VALUES, wordInput } from "./word-input.js";

/** Lesson words that the ready-made networks file under another name, or that are the same sign. */
const READ_AS = {
  MOTHER: ["MOM"], FATHER: ["DAD"], GRANDFATHER: ["GRANDPA"], GOODBYE: ["BYE"], "WAKE UP": ["WAKE"], I: ["ME/MY"], ME: ["ME/MY"], MY: ["ME/MY"],
  HE: ["HE/SHE"], SHE: ["HE/SHE"], IT: ["HE/SHE"], THEY: ["HE/SHE"], HIS: ["HE/SHE"], HER: ["HE/SHE"], YOUR: ["YOU"], HOME: ["HOUSE"], THEIR: ["THEY"], FOOD: ["EAT"], MUST: ["NEED"], SHOULD: ["NEED"]
};
/** In ASL a flat hand makes YOUR and a pointing finger YOU, so one is not the other. */
const DIFFERENT = { ASL: ["YOUR", "HIS", "HER", "HOME"] };

/**
 * How sure to be, measured on recordings of people the networks never saw. `word` is
 * the network's own score. `copy` is how alike the attempt and the example look to it,
 * and `only` is the same for signs that have no score.
 */
const LIMITS = { ASL: { word: 0.12, copy: 0.75, only: 0.7 }, ISL: { word: 0.2, copy: 0.87, only: 0.8 } };
const READINGS = 2;
const READINGS_MS = 1000;
/** The example is looked at from this many moments of the sign. */
const EXAMPLE_VIEWS = 12;
const LETTER_START = 0.8;
const TRY_AGAIN_MS = 3500;
/** Face widths between where the hand should be and where it was. */
const OFF_BY = 1.3;

const isLetter = (item) => Boolean(item.letter || item.spelling);

/** The ready-made word for a lesson word, if there is one. The letter I is not the word I. */
export function wordFor(code, item) {
  if (isLetter(item)) return undefined;
  const names = DIFFERENT[code]?.includes(item.label) ? [item.label] : [item.label, ...(READ_AS[item.label] ?? [])];
  return names.find((name) => BUILT_IN_WORDS[code]?.includes(name));
}

/**
 * How a sign is checked: "pose" for a held handshape, "stroke" for a letter drawn in
 * the air, "word" for a sign the network knows by name, "example" for one that is only
 * compared with the recording, and null when nothing can check it.
 */
export function waysToCheck(pack, item, { lettersFailed = false } = {}) {
  const { code } = pack;
  const inAlphabet = isLetter(item) && !lettersFailed && knowsLetter(code, item.label);
  if (inAlphabet && drawsLetter(code, item.label)) return "stroke";
  // The word I is not the letter I, so a single character has to be meant as a letter.
  if (inAlphabet || ((isLetter(item) || item.label.length > 1) && Object.values(pack.staticSigns).includes(item.label))) return "pose";
  if (isLetter(item) || !BUILT_IN_WORDS[code]) return null;
  if (wordFor(code, item) || Object.hasOwn(OTHER_OUTPUTS[code] ?? {}, item.label)) return "word";
  return signFor(code, item.label) ? "example" : null;
}

/** Only recordings of people signing to a camera compare well. Others are a rough guide, and so is every Indian one. */
export const isRough = (pack, item) => waysToCheck(pack, item) === "example" &&
  (pack.code === "ISL" || !["popsign", "signmatic"].includes(signFor(pack.code, item.label).by));

/* ---------- The example ---------- */

const blank = () => new Float32Array(FRAME_VALUES);
const points = (list) => Array.from({ length: 21 }, (_, i) => ({ x: list[i * 3] / 600 + 1, y: list[i * 3 + 1] / 600 + 0.5, z: list[i * 3 + 2] / 600 }));

/** What the network would have seen of a recorded sign, at several moments. */
export function exampleInputs(sign, twoHands) {
  const resampler = new FrameResampler();
  const window = emptyWindow();
  const inputs = [];
  const frames = sign.body.length;
  for (let k = -1; k < frames + 12; k++) {
    const body = sign.body[Math.max(0, Math.min(frames - 1, k))];
    const hand = (track, side) => (k >= 0 && k < frames && track?.[k] ? { side, points: points(track[k]) } : null);
    const frame = {
      time: 1000 + k * 40, hands: { Left: hand(sign.other, "Left"), Right: hand(sign.main, "Right") },
      face: { x: body[12] / 600 + 1, y: body[13] / 600 + 0.5, width: sign.face * 2.2 / 600 }, nonManual: null
    };
    for (const tick of resampler.ticks(frame)) window.push(tick.vector, handPlaces(tick));
    if (signingCoverage(window.frames) >= WORD_COVERAGE) inputs.push((twoHands ? twoHandInput : wordInput)(window.frames, window.places));
  }
  const step = Math.max(1, inputs.length / EXAMPLE_VIEWS);
  return Array.from({ length: Math.min(EXAMPLE_VIEWS, inputs.length) }, (_, i) => inputs[Math.floor(i * step)]);
}

/** Starts out full of empty frames, so a quick sign counts before a whole second has passed. */
function emptyWindow() {
  const window = new SlidingWindow();
  for (let i = 0; i < WINDOW_FRAMES; i++) window.push(blank(), null);
  return window;
}

/** Where the signing hand was, how much it moved and how often the other one was there. */
export function summarize(input) {
  const width = input.length / WINDOW_FRAMES;
  const out = { height: null, speed: 0, other: 0 };
  let seen = 0;
  let placed = 0;
  let height = 0;
  for (let row = 0; row < input.length; row += width) {
    if (width > WORD_VALUES && input[row + WORD_VALUES * 2 - 2]) out.other++;
    if (!input[row + WORD_VALUES - 2]) continue;
    seen++;
    out.speed += Math.hypot(input[row + HAND_VALUES], input[row + HAND_VALUES + 1]);
    if (!input[row + WORD_VALUES - 1]) continue;
    placed++;
    height += input[row + HAND_VALUES * 2 + PLACE_VALUES - 2];
  }
  if (placed) out.height = height / placed;
  out.speed /= seen || 1;
  out.other /= seen || 1;
  return out;
}

/** The first thing to change, comparing two summaries, or null when nothing stands out. */
export function whatToChange(mine, example) {
  if (example.other > 0.6 && mine.other < 0.3) return "This sign uses both hands. Keep both in the picture.";
  if (mine.height !== null && example.height !== null) {
    // Heights are measured downwards from the face.
    if (mine.height - example.height > OFF_BY) return "Make it higher, closer to where the figure's hand is.";
    if (example.height - mine.height > OFF_BY) return "Make it lower, where the figure's hand is.";
  }
  if (mine.speed < example.speed * 0.35) return "Make the movement bigger and clearer.";
  return null;
}

/* ---------- Checking ---------- */

/** A sign can go on for this long after it counted. */
const LEFTOVER_MS = 1000;

export class SignChecker {
  /** `onaccept(rough)` runs when the sign counts. `onhint(text)` and `onprogress(0 to 1)` tell how it is going. */
  constructor(models, { onaccept, onhint, onprogress = () => {} }) {
    Object.assign(this, { models, onaccept, onhint, onprogress });
    this.poses = new PoseKNN();
    this.hold = new HoldDecoder({ holdMs: 650, unsureMs: 1100, graceMs: 300, unsure: 0.3 });
    this.strokes = new StrokeDecoder({ threshold: 0.75 });
    this.resampler = new FrameResampler();
    this.examples = new Map();
    this.likeness = new Likeness();
    this.moments = new Map();
    this.pack = null;
    this.item = null;
    this.letters = null;
    this.lettersFailed = false;
    this.accepted = false;
    /** The sign that counted last, and when. */
    this.before = null;
    this.now = 0;
    this.clear();
  }

  setPack(pack) {
    this.pack = pack;
    this.letters = null;
    this.lettersFailed = false;
    this.expect(null);
  }

  /** The sign to look for from now on, or null to look for none. */
  expect(item) {
    this.item = item;
    this.clear();
    const way = this.way;
    this.likeness.example = null;
    if (way === "word" || way === "example") this.loadMoments(this.pack.code, item);
  }

  /** The figure to compare with. It is small and does not need the network. */
  async loadMoments(code, item) {
    const key = `${code}/${item.label}`;
    try {
      if (!this.moments.has(key)) this.moments.set(key, momentsOf(await loadSign(code, item.label)));
      if (item === this.item) this.likeness.example = this.moments.get(key);
    } catch (error) {
      console.warn(`The figure of ${item.label} could not be compared:`, error);
    }
  }

  get way() {
    return this.item && waysToCheck(this.pack, this.item, this);
  }

  clear() {
    this.window = emptyWindow();
    this.long = new SlidingWindow(WINDOW_FRAMES * 2);
    this.looks = 0;
    // The pose that just counted must not count for the next sign as well.
    this.likeness.reset(this.accepted ? this.likeness.poses : undefined);
    this.accepted = false;
    this.held = 0;
    this.hold.reset();
    this.strokes.reset();
    this.resampler.reset();
    this.letters?.reset?.();
    this.hits = [];
    this.wrong = null;
    this.attempt = null;
    this.ticks = 0;
    this.onprogress(0);
  }

  /** Takes every tracked camera frame. */
  push(frame) {
    this.now = frame.time;
    if (!this.item) return;
    const { way } = this;
    if (way === "stroke") this.checkStroke(frame);
    for (const tick of this.resampler.ticks(frame)) {
      if (way === "pose") this.checkPose(tick.vector, frame);
      this.window.push(tick.vector, handPlaces(tick));
      this.long.push(tick.vector, handPlaces(tick));
      this.ticks++;
    }
    if (way === "word" || way === "example") {
      const { match, progress } = this.likeness.push(frame);
      this.held = progress;
      if (progress) this.onprogress(progress);
      if (match) return this.accept(isRough(this.pack, this.item));
      this.checkMovement(frame.time);
    }
    else if (!way) this.noticeMovement(frame.time);
  }

  accept(rough = false) {
    const { item } = this;
    this.item = null;
    this.accepted = true;
    this.before = { word: wordFor(this.pack.code, item), time: this.now };
    this.onprogress(1);
    this.onaccept(item, rough);
  }

  checkStroke(frame) {
    if (!this.letters) return;
    const { label } = this.item;
    const found = this.strokes.push(frame, this.letters);
    if (found?.label === label) this.accept();
    else if (found) this.onhint(`That looked like ${found.label}. Draw ${label} again, a little bigger.`);
  }

  checkPose(vector, frame) {
    if (!this.item) return;
    const { label } = this.item;
    const reading = classifyStatic(frame.hands, vector.subarray(0, POSITION_VALUES), this.pack, this.poses, this.letters, frame.time);
    const right = reading?.label === label;
    const { progress, commit } = this.hold.push(right ? reading : null, LETTER_START, frame.time);
    this.onprogress(progress);
    if (commit) return this.accept();
    if (right) {
      this.wrong = null;
      this.onhint(progress ? `That looks like ${label}. Hold it.` : `Close. Make ${label} a little clearer.`);
    } else if (hasHand(vector) && reading?.confidence >= 0.6) {
      // Hands pass through other letters on their way, so a wrong one has to last.
      if (this.wrong?.label !== reading.label) this.wrong = { label: reading.label, since: frame.time };
      else if (frame.time - this.wrong.since > 900) this.onhint(`That looks like ${reading.label}. ${this.item.how ? `For ${label}: ${this.item.how}` : `Compare your fingers with the picture of ${label}.`}`);
    }
  }

  /** Loads the recording and looks at it through the network, once for each sign. */
  async example(code, label) {
    const key = `${code}/${label}`;
    const known = this.examples.get(key);
    if (known) return known;
    if (!signFor(code, label)) return null;
    this.loading ??= loadSign(code, label).then(async (sign) => {
      const inputs = exampleInputs(sign, this.models.inputFor(code, this.window).length > WINDOW_FRAMES * WORD_VALUES);
      const views = await this.models.look(code, inputs);
      if (!views) return;
      const summaries = inputs.map(summarize);
      this.examples.set(key, { vectors: views.map((v) => v.vector), summary: summaries[Math.floor(summaries.length / 2)] });
    }).catch((error) => {
      // The network's own score still counts without it.
      console.warn(`The example of ${label} could not be compared:`, error);
      this.examples.set(key, { vectors: [], summary: null });
    }).finally(() => { this.loading = null; });
    await this.loading;
    return this.examples.get(key) ?? null;
  }

  async checkMovement(time) {
    const { item, models, window, pack: { code } } = this;
    if (!models.builtIn.has(code) || this.looking) return;
    const seen = signingCoverage(window.frames) >= WORD_COVERAGE;
    if (!seen) {
      // The hand has gone down again without a match.
      if (this.attempt) this.advise();
      return;
    }
    this.looking = true;
    try {
      const example = await this.example(code, item.label);
      if (item !== this.item) return;
      // Every second look is at double speed, for signs that are made slowly.
      const input = models.inputFor(code, this.looks++ % 2 ? doubleSpeed(this.long) : window);
      const [view] = await models.look(code, [input]) ?? [];
      if (!view || item !== this.item) return;
      const { close, sure, other } = this.judge(view, example);
      this.attempt ??= { since: time, best: 0 };
      if (close >= this.attempt.best) Object.assign(this.attempt, { best: close, input, other });
      this.hits = this.hits.filter((t) => time - t < READINGS_MS);
      if (sure) this.hits.push(time);
      this.onprogress(Math.min(1, Math.max(this.held, close * 0.6, this.hits.length / READINGS)));
      if (this.hits.length >= READINGS) return this.accept(isRough(this.pack, item));
      if (time - this.attempt.since > TRY_AGAIN_MS) this.advise();
    } catch (error) {
      console.error(error);
    } finally {
      this.looking = false;
    }
  }

  /** How close one view is, from 0 to 1, whether that is enough, and the word it looked like instead. */
  judge({ scores, vector }, example) {
    const { code } = this.pack;
    const labels = this.models.builtIn.get(code).meta.labels;
    const limits = LIMITS[code];
    const word = wordFor(code, this.item);
    const index = OTHER_OUTPUTS[code]?.[this.item.label];
    const named = word !== undefined || index !== undefined;
    const score = word !== undefined ? scores[labels.indexOf(word)] : index !== undefined ? otherScore(scores, labels.length, index) : 0;
    const alike = example?.vectors.length ? Math.max(...example.vectors.map((v) => v.reduce((sum, x, i) => sum + x * vector[i], 0))) : 0;
    const needed = named ? limits.copy : limits.only;
    const top = labels.reduce((best, label, i) => (scores[i] > scores[best] ? i : best), 0);
    return {
      sure: score > limits.word || alike > needed,
      close: Math.min(1, Math.max(score / limits.word, (alike - 0.4) / (needed - 0.4), 0)),
      other: labels[top] !== word && labels[top] !== BACKGROUND && scores[top] > 0.5 ? labels[top] : null
    };
  }

  /** Whether this was only the end of the sign before, with the hand on its way down. */
  isLeftover({ since, other }) {
    const { before } = this;
    if (!before || since - before.time > LEFTOVER_MS) return false;
    return this.now - before.time < 2 * LEFTOVER_MS || (other !== null && other === before.word);
  }

  /** Says what to change after an attempt that did not count. */
  advise() {
    const { attempt, item } = this;
    this.attempt = null;
    if (!attempt?.input || this.isLeftover(attempt)) return;
    const example = this.examples.get(`${this.pack.code}/${item.label}`);
    const change = this.likeness.advise() ?? (example?.summary && whatToChange(summarize(attempt.input), example.summary));
    this.likeness.best = null;
    if (change) this.onhint(`Not quite ${item.label}. ${change}`);
    else if (attempt.other) this.onhint(`That looked more like ${attempt.other}. Watch ${item.label} again and compare.`);
    else if (isRough(this.pack, item)) this.onhint(`I am not sure about ${item.label}. Try once more. If it already matches the figure, go on yourself.`);
    else this.onhint(`Almost. Watch ${item.label} once in slow motion, then copy the whole movement.`);
  }

  /** For a sign that nothing can judge, it at least tells that the hands were seen. */
  noticeMovement(time) {
    const seen = signingCoverage(this.window.frames) >= WORD_COVERAGE;
    if (seen) this.attempt ??= { since: time };
    else if (this.attempt) {
      this.attempt = null;
      this.onhint(`I saw you sign, but I cannot judge ${this.item.label}. If it matched the example, go on.`);
    }
  }
}

/* ---------- Help with the camera ---------- */

const SLOW_FPS = 11;
const DARK = 55;
/** A slow camera still works, so this is only said now and then. */
const SLOW_AGAIN_MS = 30000;

/** Watches the picture itself and says what keeps the camera from seeing the hands. */
export class CameraCoach {
  constructor() {
    this.reset();
  }

  reset() {
    this.times = [];
    this.light = null;
    this.handAt = null;
    this.edgeSince = null;
    this.sizeSince = null;
    this.slowAt = -Infinity;
  }

  get fps() {
    const span = this.times.at(-1) - this.times[0];
    return span > 1500 ? (this.times.length - 1) / span * 1000 : null;
  }

  /** Returns the most important tip for this frame, or null. */
  push(frame) {
    const { time, hands, aspect } = frame;
    if (time - this.times.at(-1) > 1500) this.reset();
    this.handAt ??= time;
    this.times.push(time);
    while (time - this.times[0] > 4000) this.times.shift();
    const seen = SIDES.map((side) => hands[side]).filter(Boolean);
    if (this.light !== null && this.light < DARK) return "It is too dark to follow your hands. Turn on a light in front of you.";
    if (!seen.length) return time - this.handAt > 3000 ? "I cannot see your hands. Raise them to your chest, with your face and hands in the picture." : null;
    this.handAt = time;

    const cut = seen.some(({ points: p }) => p.filter(({ x, y }) => x < 0.005 || y < 0.005 || x > aspect - 0.005 || y > 0.995).length > 4);
    this.edgeSince = cut ? this.edgeSince ?? time : null;
    if (cut && time - this.edgeSince > 700) return "Your hand is leaving the picture. Move back a little.";

    const size = Math.max(...seen.map((hand) => handScale(hand.points)));
    const wrong = size > 0.62 ? "Your hand is very close. Move back until your face and chest are in the picture." : size < 0.07 ? "You are far away. Come closer to the camera." : null;
    this.sizeSince = wrong ? this.sizeSince ?? time : null;
    if (wrong && time - this.sizeSince > 1200) return wrong;

    if (this.fps === null || this.fps >= SLOW_FPS || time - this.slowAt < SLOW_AGAIN_MS) return null;
    this.slowAt = time;
    return `Your camera is sending only ${Math.round(this.fps)} pictures a second. Add light, close other programs and sign a little slower.`;
  }
}

let probe;
/** Average brightness of a video from 0 to 255, or null when it cannot be read. */
export function brightness(video) {
  probe ??= Object.assign(document.createElement("canvas"), { width: 16, height: 12 }).getContext("2d", { willReadFrequently: true });
  try {
    probe.drawImage(video, 0, 0, 16, 12);
    const { data } = probe.getImageData(0, 0, 16, 12);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) sum += data[i] * 0.3 + data[i + 1] * 0.59 + data[i + 2] * 0.11;
    return sum / (data.length / 4);
  } catch {
    return null;
  }
}
