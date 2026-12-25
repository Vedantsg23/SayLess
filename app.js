// app.js
// The studio: frame loop, recognition, recording, training and all controls.

import { CueDetector, distance, doubleSpeed, FrameResampler, SlidingWindow, WINDOW_FRAMES, POSITION_VALUES, FRAME_VALUES, hasHand, motionEnergy, SIDES } from "./features.js";
import { cleanLabel, createPack, HANDEDNESS, PackRegistry, STATIC_SETS } from "./language-packs.js";
import { classifyStatic, PoseKNN } from "./static-classifier.js";
import { BACKGROUND, BUILT_IN_WORDS, MIN_SAMPLES, SignModels } from "./lstm-model.js";
import { LETTER_MODELS, loadLetters } from "./letter-model.js";
import { StrokeDecoder } from "./letter-motion.js";
import { DynamicDecoder, HoldDecoder, MotionGate } from "./decoder.js";
import { glossToSentence, isSentenceBreak, SENTENCE_BREAKS, splitSentences, WORD_BREAK } from "./gloss-translator.js";
import { countHands, HandTracker } from "./vision.js";
import { drawSkeleton, drawSolidHand, fitCanvas, HandCaption, MotionTrail, SIDE_COLORS } from "./overlay.js";
import { MOVEMENTS, SimulatedSource } from "./sim-source.js";
import * as store from "./storage.js";
import { StudioLessons } from "./studio-lessons.js";
import { brightness } from "./checker.js";
import { handPlaces, signingSide } from "./word-input.js";

const $ = (id) => document.getElementById(id);
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const plural = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
const MOTION_FULL_SCALE = 0.25;
const COMMIT_FLASH_MS = 900;
const POSE_SAMPLES = 12;
// A guess below this is not worth showing above the hand.
const CAPTION_CONFIDENCE = 0.5;
const CAPTION_STALE_MS = 250;
const CAPTION_COMMIT_MS = 1300;
const CAPTION_TRAIL_MS = 1000;
const SENTENCE_PAUSE_MS = 1800;
const MIN_STROKE_CONFIDENCE = 0.9;
const STROKE_START_MS = 2500;
const STROKE_STARTS = { J: "I", Z: "D" };
const AFTER_STROKE_MS = 600;
const SLOW_CAMERA_FPS = 16;
const SLOW_CONFIDENCE = 0.9;
/** From this part of a hold on, the hand is making a letter and not a word. */
const LETTER_UNDERWAY = 0.35;

const tracker = new HandTracker();
const simulator = new SimulatedSource();
const models = new SignModels();
const resampler = new FrameResampler();
const slidingWindow = new SlidingWindow();
/** Two seconds, to read a slow sign at double speed. */
const longWindow = new SlidingWindow(WINDOW_FRAMES * 2);
const trail = new MotionTrail();
const caption = new HandCaption();
const gate = new MotionGate();
const hold = new HoldDecoder();
const dynamic = new DynamicDecoder({ ignore: BACKGROUND });
const slowDynamic = new DynamicDecoder({ ignore: BACKGROUND });
const cues = new CueDetector();
const knn = new PoseKNN();
const strokes = new StrokeDecoder();

const LIGHT_EVERY_MS = 1000;
const lessons = new StudioLessons(models, {
  watching: () => state.source !== "none",
  onmatch: (step) => {
    const meaning = step.meaning && !step.spelling && step.meaning.toLowerCase() !== step.label.toLowerCase() ? `: ${step.meaning}` : "";
    state.flashUntil = state.frame.time + COMMIT_FLASH_MS;
    showReading("commit", `${step.label}${meaning}`, "Right", 1);
  }
});

const settings = {
  pack: "ASL", mode: "auto", threshold: 80, endpoint: "", locales: {}, autoSpeak: false,
  ...readSettings()
};

function readSettings() {
  try {
    return JSON.parse(localStorage.getItem("sayless") ?? "{}");
  } catch {
    return {};
  }
}
function saveSettings() {
  try {
    localStorage.setItem("sayless", JSON.stringify(settings));
  } catch {
    // Private browsing can refuse storage. The app still works for this visit.
  }
}

const state = {
  registry: new PackRegistry(),
  pack: null,
  data: null,
  letters: null,
  lastHeld: null,
  source: "none",
  stream: null,
  frame: null,
  tokens: [],
  sentence: "",
  sentenceVersion: 0,
  rewritten: new Map(),
  caption: null,
  /** Where the hands were in the last moments, for a word that is read after they have dropped. */
  spots: [],
  side: null,
  handSeenAt: 0,
  cue: "neutral",
  label: null,
  capture: null,
  recording: false,
  tick: 0,
  staticBlockedUntil: 0,
  flashUntil: 0,
  endpointReady: false
};

let statusTimer;
function say(message, keep = false) {
  $("status").textContent = message;
  clearTimeout(statusTimer);
  if (!keep) statusTimer = setTimeout(() => { $("status").textContent = ""; }, 7000);
}

function setText(id, text) {
  const el = $(id);
  if (el.textContent !== text) el.textContent = text;
}

const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};

/* ---------- Sources ---------- */

const CAMERA_ERRORS = {
  NotAllowedError: "Webcam access was blocked. Allow it in your browser's site settings, then try again.",
  NotFoundError: "No webcam was found. Connect one, or use the simulated hand.",
  NotReadableError: "Another app is using the webcam. Close it, then try again.",
  OverconstrainedError: "This webcam does not support the requested size."
};

let starting = false;

async function startCamera() {
  if (starting || state.source === "camera") return;
  starting = true;
  stopSource();
  setStart("Starting your webcam", "Allow access if your browser asks.", true);
  let stream;
  try {
    if (!navigator.mediaDevices?.getUserMedia) {
      throw new Error("Webcams only work on https:// or localhost. Open the app from one of those.");
    }
    stream = await navigator.mediaDevices.getUserMedia({
      video: { width: { ideal: 1280 }, height: { ideal: 960 }, frameRate: { ideal: 30 }, facingMode: "user" }, audio: false
    });
    const video = $("video");
    video.srcObject = stream;
    await video.play();
    setStart("Loading hand tracking", "This downloads about 20 MB the first time.", true);
    await tracker.load();
    if ($("non-manual").checked) await tracker.setNonManual(true);
    stream.getVideoTracks()[0].addEventListener("ended", () => {
      stopSource();
      setStart("The webcam was disconnected", "Reconnect it and start again.");
    });
    state.stream = stream;
    useSource("camera");
  } catch (error) {
    stream?.getTracks().forEach((t) => t.stop());
    $("video").srcObject = null;
    console.error(error);
    setStart("The webcam could not start", CAMERA_ERRORS[error.name] ?? error.message);
  } finally {
    starting = false;
  }
}

function startSimulator() {
  if (starting) return;
  stopSource();
  simulator.setPack(state.pack);
  useSource("sim");
}

function useSource(source) {
  state.source = source;
  $("viewport").dataset.source = source;
  $("start").hidden = true;
  $("stop").hidden = false;
  $("movement-field").hidden = source !== "sim";
  $("non-manual").disabled = source === "sim";
  resetRecognition();
  loadBuiltInLetters();
  loadBuiltInWords();
  lessons.cameraChanged();
}

/** Fetches the active language's trained alphabet the first time tracking needs it. */
async function loadBuiltInLetters() {
  const { code } = state.pack;
  state.letters = null;
  if (state.source === "none" || !Object.hasOwn(LETTER_MODELS, code)) return;
  try {
    const letters = await loadLetters(code);
    if (code === state.pack.code) state.letters = letters;
  } catch (error) {
    console.error(error);
    say(`The full ${code} alphabet could not be loaded, so only a few letters are read. Check your connection and start the camera again.`);
  }
}

/** Fetches the active language's ready-made words the first time tracking needs them. */
async function loadBuiltInWords() {
  const { code } = state.pack;
  if (state.source === "none" || !Object.hasOwn(BUILT_IN_WORDS, code)) return;
  try {
    await models.loadBuiltIn(code);
  } catch (error) {
    console.error(error);
    say(`The ready-made ${code} words could not be loaded. Letters and your own signs still work.`);
  }
  if (code === state.pack.code) renderPack();
  try {
    if (state.source === "camera") await tracker.loadFaceFinder();
  } catch (error) {
    // Words still work without it, only less well.
    console.warn("Face finding is unavailable:", error);
  }
}

function stopSource() {
  if (state.recording) state.recording = false;
  state.stream?.getTracks().forEach((t) => t.stop());
  state.stream = null;
  $("video").srcObject = null;
  state.source = "none";
  state.frame = null;
  $("viewport").dataset.source = "none";
  $("start").hidden = false;
  $("stop").hidden = true;
  $("movement-field").hidden = true;
  $("non-manual").disabled = false;
  resetRecognition();
  lessons.cameraChanged();
  setStart("Point your webcam at your hands", "Tracking runs on this device. Video is never uploaded or saved.");
}

function setStart(title, text, busy = false) {
  $("start").hidden = false;
  $("start-title").textContent = title;
  $("start-text").textContent = text;
  $("start-camera").disabled = $("start-learn").disabled = $("start-sim").disabled = busy;
}

function resetRecognition() {
  resampler.reset();
  slidingWindow.clear();
  longWindow.clear();
  slowDynamic.reset();
  trail.clear();
  caption.clear();
  state.caption = null;
  state.spots = [];
  gate.reset();
  hold.reset();
  dynamic.reset();
  strokes.reset();
  cues.reset();
  state.staticBlockedUntil = 0;
}

/* ---------- Frame loop ---------- */

let lastVideoTime = -1;
let lastSimTime = 0;
let frameTimes = [];

function nextFrame(now) {
  if (state.source === "sim") {
    if (now - lastSimTime < 30) return null;
    lastSimTime = now;
    return simulator.frame(now);
  }
  const video = $("video");
  if (state.source !== "camera" || video.readyState < 2 || video.currentTime === lastVideoTime) return null;
  lastVideoTime = video.currentTime;
  return tracker.detect(video, now);
}

function loop(now) {
  requestAnimationFrame(loop);
  if (state.source === "none") return;
  try {
    const frame = nextFrame(now);
    if (frame) {
      state.frame = frame;
      frameTimes.push(now);
      trail.push(frame.hands);
      if (frame.nonManual) noteCue(cues.push(frame.nonManual, frame.time));
      for (const tick of resampler.ticks(frame)) onTick(tick.vector, frame, handPlaces(tick));
      watchForPause(frame);
      readStrokes(frame);
      if (lessons.active) checkLesson(frame, now);
    }
  } catch (error) {
    console.error(error);
    stopSource();
    setStart("Tracking stopped", error.message);
    return;
  }
  frameTimes = frameTimes.filter((t) => now - t < 1000);
  draw();
  updateGauges(now);
}

let lightAt = 0;
/** While a lesson is open, the camera only looks for the sign it asks for. */
function checkLesson(frame, now) {
  let light;
  if (state.source === "camera" && now - lightAt > LIGHT_EVERY_MS) {
    lightAt = now;
    light = brightness($("video"));
  }
  lessons.push(frame, light);
  const { goal, progress, message } = lessons.practice;
  if (goal) showReading("static", goal.label, message, progress);
}

/** Runs 30 times a second, whatever the camera delivers. */
function onTick(vector, frame, place = null) {
  state.tick++;
  slidingWindow.push(vector, place);
  longWindow.push(vector, place);
  const moving = gate.push(motionEnergy(vector), frame.time);
  if (state.capture) state.capture(vector);
  // Training can stall the frame loop, which makes a moving hand look held.
  if (state.recording || models.training || lessons.active) return;

  const trained = models.canRead(state.pack.code);
  const wantsStatic = settings.mode === "static" || (settings.mode === "auto" && !moving);
  const wantsDynamic = settings.mode === "dynamic" || (settings.mode === "auto" && moving);

  // A slow camera skips most of a movement, so it can look like a hand that is held still.
  const skips = settings.mode === "auto" && !moving && frameTimes.length < SLOW_CAMERA_FPS;

  if (wantsStatic) {
    const holding = readStatic(vector, frame);
    if (skips && trained && holding < LETTER_UNDERWAY) readDynamic(frame.time, { quiet: true });
  }
  else hold.push(null, 1, frame.time);

  if (wantsDynamic) {
    if (trained) readDynamic(frame.time);
    else showReading("dynamic", "Moving", "Train this pack to read motion signs", 0);
  }
}

/** Returns how far the current hold has come, from 0 to 1. */
function readStatic(vector, frame) {
  const reading = classifyStatic(frame.hands, vector.subarray(0, POSITION_VALUES), state.pack, knn, state.letters, frame.time);
  const blocked = frame.time < state.staticBlockedUntil;
  const { progress, commit } = hold.push(blocked ? null : reading, settings.threshold / 100, frame.time);
  if (commit) {
    commitToken(commit, "static", frame.time);
    state.lastHeld = { label: commit, time: frame.time };
  }
  if (frame.time < state.flashUntil) return progress;
  showMatches(reading ? [reading] : [], "static");
  state.side = reading?.side ?? null;
  if (reading) showReading("static", reading.label, `${Math.round(reading.confidence * 100)}% match, ${reading.confidence * 100 < settings.threshold ? "make it clearer or keep holding" : "hold to add"}`, progress);
  else if (state.letters?.awaitsStroke(frame.hands)) showReading("static", "J or Z", "Draw the letter in the air to add it", 0);
  else if (state.letters?.readHands && countHands(frame.hands) === 1) {
    // The tracker finds two hands more easily before they touch.
    showReading("static", "One hand seen", "For a two-handed letter, show both hands apart, then join them", 0);
  } else showReading("static", hasHand(vector) ? "Unknown shape" : "No hand", hasHand(vector) ? "Capture it under Train to teach it" : "Show a hand to the camera", 0);
  return progress;
}

/** J and Z are drawn in the air, so they are read from every frame, moving or not. */
function readStrokes(frame) {
  if (!state.letters || settings.mode === "dynamic" || state.recording || models.training || lessons.active) return;
  strokes.threshold = Math.max(MIN_STROKE_CONFIDENCE, settings.threshold / 100);
  const found = strokes.push(frame, state.letters);
  if (!found || frame.time < state.staticBlockedUntil) return;
  // A pause before drawing can add the first pose as a letter. It was the start of this one.
  const { lastHeld } = state;
  const start = STROKE_STARTS[found.label];
  if (lastHeld?.label === start && state.tokens.at(-1) === start && frame.time - lastHeld.time < STROKE_START_MS) state.tokens.pop();
  state.side = found.side ?? null;
  commitToken(found.label, "static", frame.time);
  // The same movement must not also be read as a word, nor its last pose as a letter.
  hold.reset();
  dynamic.pause(frame.time);
  state.staticBlockedUntil = frame.time + AFTER_STROKE_MS;
}

/** `quiet` reads along behind the letters and only speaks up when a word is certain. */
async function readDynamic(time, { quiet = false } = {}) {
  const tooFew = !models.seesEnough(state.pack.code, slidingWindow);
  if (!slidingWindow.full || tooFew) {
    if (!quiet) showReading("dynamic", tooFew ? "No hand" : "Filling window", "Keep the hand that signs in view for a second", 0);
    return;
  }
  if (state.tick % 2) return;
  const { tick } = state;
  const code = state.pack.code;
  const reading = await models.predict(code, slidingWindow);
  // The language may have changed while the prediction was running.
  if (!reading || code !== state.pack.code || state.recording || state.source === "none") return;
  const { ranked, commit } = dynamic.push(reading.probabilities, reading.labels, settings.threshold / 100, time);
  if (commit) addWord(commit, time);
  else if (tick % 4 === 0) await readSlowly(code, time);
  if (quiet || time < state.flashUntil) return;
  showMatches(ranked.slice(0, 3), "dynamic");
  const [top] = ranked;
  state.side = SIDES[signingSide(slidingWindow.frames)];
  showReading("dynamic", top.label === BACKGROUND ? "No sign" : top.label, `${Math.round(top.confidence * 100)}% confidence`, top.label === BACKGROUND ? 0 : top.confidence);
}

function addWord(label, time) {
  commitToken(label, "dynamic", time);
  strokes.reset();
  state.staticBlockedUntil = time + dynamic.cooldownMs;
  // What was seen up to here belongs to this word.
  longWindow.clear();
  slowDynamic.reset();
}

/** Looks at the last two seconds at double speed. This has to be surer, because it sees two quick signs as one. */
async function readSlowly(code, time) {
  if (longWindow.length < WINDOW_FRAMES * 1.5) return;
  const reading = await models.predict(code, doubleSpeed(longWindow));
  if (!reading || code !== state.pack.code || state.recording || state.source === "none") return;
  const { commit } = slowDynamic.push(reading.probabilities, reading.labels, Math.max(SLOW_CONFIDENCE, settings.threshold / 100), time);
  if (!commit) return;
  dynamic.follow(commit, time);
  addWord(commit, time);
}

function commitToken(label, kind, time) {
  state.tokens.push(label);
  state.flashUntil = time + COMMIT_FLASH_MS;
  showReading("commit", label, kind === "static" ? "Added letter or pose" : "Added sign", 1);
  renderSentence();
}

/** Lowering both hands for a moment ends the sentence, like a full stop. */
function watchForPause(frame) {
  if (countHands(frame.hands) || state.recording || lessons.active) {
    state.handSeenAt = frame.time;
    return;
  }
  if (!state.tokens.length || isSentenceBreak(state.tokens.at(-1)) || frame.time - state.handSeenAt < SENTENCE_PAUSE_MS) return;
  const cue = activeCue();
  state.tokens.push(SENTENCE_BREAKS[cue]);
  state.cue = "neutral";
  cues.reset();
  renderSentence();
  if (settings.autoSpeak) speakLast();
}

function noteCue(cue) {
  // A cue applies to the whole sentence, so it is kept until the sentence is cleared.
  if (cue === "neutral" || cue === state.cue) return;
  state.cue = cue;
  if ($("cue").value === "auto") {
    say(cue === "question" ? "Raised brows: reading this as a question." : "Head shake: reading this as a negative.");
    renderSentence();
  }
}

const activeCue = () => ($("cue").value === "auto" ? state.cue : $("cue").value);

/* ---------- Drawing ---------- */

function draw() {
  const { ctx, width, height } = fitCanvas($("overlay"));
  const frame = state.frame;
  if (!frame) return;
  // The video is letterboxed inside the canvas and mirrored like a mirror.
  const h = Math.min(height, width / frame.aspect);
  const w = h * frame.aspect;
  const left = (width - w) / 2;
  const top = (height - h) / 2;
  const project = (p) => ({ x: left + w - p.x * h, y: top + p.y * h, z: p.z * h });
  const scale = Math.max(0.7, h / 620);
  const drawn = ["Left", "Right"].filter((side) => frame.hands[side]);
  if (state.source === "sim") for (const side of drawn) drawSolidHand(ctx, frame.hands[side].points.map(project), { fill: "#24324f", edge: "#0b1222", light: "#475a80" });
  trail.draw(ctx, project, scale);
  for (const side of drawn) drawSkeleton(ctx, frame.hands[side].points.map(project), SIDE_COLORS[side], scale);
  drawCaption(ctx, project, { left, top, width: w, height: h });
}

/** The hand that is signing, and the other one when they work together. */
function captionHands(hands) {
  const [main, other] = state.side === "Left" ? [hands.Left, hands.Right] : [hands.Right, hands.Left];
  if (!main || !other) return [main ?? other].filter(Boolean);
  const [a, b] = [main.points, other.points];
  const together = Math.hypot(a[9].x - b[9].x, a[9].y - b[9].y) < distance(a[0], a[9]) * 4;
  return state.side === null || together ? [main, other] : [main];
}

/** Hands to write above. Once they have left the picture, that is where they last signed: the highest recent spot. */
function captionPlace() {
  const { hands, time } = state.frame;
  const seen = captionHands(hands);
  if (seen.length) {
    state.spots = state.spots.filter((spot) => time - spot.time < CAPTION_TRAIL_MS);
    state.spots.push({ time, hands: seen });
    return seen;
  }
  const height = (spot) => Math.min(...spot.hands.map((hand) => hand.points[9].y));
  return state.spots.reduce((best, spot) => (!best || height(spot) < height(best) ? spot : best), null)?.hands ?? [];
}

function drawCaption(ctx, project, box) {
  const now = state.frame.time;
  const place = captionPlace();
  if (state.caption && now > state.caption.until) state.caption = null;
  if (!state.caption) return caption.clear();
  // Keep clear of the small readouts along the top.
  const hud = document.querySelector(".hud.top");
  const top = Math.max(box.top, hud ? hud.offsetTop + hud.offsetHeight : 0) + 6;
  caption.draw(ctx, place.map((hand) => hand.points.map(project)), { ...box, top, height: box.top + box.height - top }, state.caption);
}

const cells = Array.from({ length: WINDOW_FRAMES }, () => $("window-cells").appendChild(document.createElement("i")));

function updateGauges(now) {
  setText("fps", `${frameTimes.length} FPS`);
  const count = state.frame ? countHands(state.frame.hands) : 0;
  setText("hand-count", count === 1 ? "1 Hand" : `${count} Hands`);
  const moving = gate.moving;
  setText("engine", state.recording ? "Recording" : models.training ? "Training" : lessons.active ? "Lesson" : settings.mode === "static" || (settings.mode === "auto" && !moving) ? "Static" : dynamic.cooldown(now) ? "Cooldown" : "LSTM");
  setText("window-count", `${slidingWindow.length}/${WINDOW_FRAMES} frames`);
  cells.forEach((cell, i) => cell.classList.toggle("on", i < slidingWindow.length));
  $("window-cells").classList.toggle("moving", moving);
  $("motion-bar").style.transform = `scaleX(${Math.min(1, gate.level / MOTION_FULL_SCALE)})`;
  $("motion-bar").parentElement.classList.toggle("moving", moving);
  setText("motion-state", moving ? "Moving" : "Still");
}
$("motion-mark").style.left = `${(gate.on / MOTION_FULL_SCALE) * 100}%`;

function showReading(kind, label, detail, progress) {
  if (kind !== "commit" && state.frame && state.frame.time < state.flashUntil) return;
  // Placeholders such as "No hand" come with no progress, and stay off the picture.
  if (state.frame && progress > (kind === "dynamic" ? CAPTION_CONFIDENCE : 0)) {
    state.caption = { text: label, kind, progress, until: state.frame.time + (kind === "commit" ? CAPTION_COMMIT_MS : CAPTION_STALE_MS) };
  }
  $("reading").dataset.kind = kind;
  setText("reading-label", label);
  setText("reading-detail", detail);
  $("hold-ring").style.strokeDashoffset = 100 - progress * 100;
}

function showMatches(list, kind) {
  const el = $("matches");
  el.classList.toggle("dynamic", kind === "dynamic");
  while (el.children.length > Math.max(1, list.length)) el.lastChild.remove();
  while (el.children.length < Math.max(1, list.length)) el.append(make("li", {}, make("span"), make("span")));
  if (!list.length) {
    el.firstChild.className = "empty";
    el.firstChild.style.setProperty("--v", 0);
    el.firstChild.children[0].textContent = "Nothing recognized";
    el.firstChild.children[1].textContent = "";
    return;
  }
  list.forEach((m, i) => {
    const li = el.children[i];
    li.className = "";
    li.style.setProperty("--v", m.confidence.toFixed(3));
    li.children[0].textContent = m.label;
    li.children[1].textContent = `${Math.round(m.confidence * 100)}%`;
  });
}

/* ---------- Sentence ---------- */

const sentenceOptions = (cue, apiEndpoint = "") => ({
  sourceSignLang: state.pack.code, targetLocale: $("locale").value, nonManualCue: cue, apiEndpoint
});
const sentenceKey = ({ tokens, cue }) => JSON.stringify([state.pack.code, $("locale").value, cue, tokens]);

/** Every signed sentence as text. Ones the server already reworded stay that way. */
async function sentencesAsText(list, useServer = false) {
  const texts = await Promise.all(list.map(async (part) => {
    const key = sentenceKey(part);
    if (!state.rewritten.has(key) && useServer) {
      state.rewritten.set(key, await glossToSentence(part.tokens, sentenceOptions(part.cue, settings.endpoint)));
    }
    return state.rewritten.get(key) ?? glossToSentence(part.tokens, sentenceOptions(part.cue));
  }));
  return texts.filter(Boolean).join(" ");
}

async function renderSentence() {
  const version = ++state.sentenceVersion;
  const box = $("tokens");
  while (box.children.length > state.tokens.length) box.lastChild.remove();
  state.tokens.forEach((token, i) => {
    const ends = isSentenceBreak(token);
    const gap = ends || token === WORD_BREAK;
    const text = ends ? (token === SENTENCE_BREAKS.question ? "?" : ".") : gap ? "␣" : token;
    const className = gap ? "gap" : [...token].length > 1 ? "word" : "";
    const el = box.children[i];
    if (!el) box.append(make("span", { textContent: text, className }));
    else if (el.textContent !== text) Object.assign(el, { textContent: text, className });
  });
  const sentence = await sentencesAsText(splitSentences(state.tokens, activeCue()));
  if (version !== state.sentenceVersion) return;
  state.sentence = sentence;
  $("polished-output").textContent = sentence;
  updateSentenceButtons();
}

function updateSentenceButtons() {
  const empty = !state.sentence;
  for (const id of ["speak", "copy"]) $(id).disabled = empty;
  $("clear").disabled = $("backspace").disabled = !state.tokens.length;
  $("rewrite").disabled = empty || !state.endpointReady;
}

/** Asks the sentence server for natural wording. Falls back to the current text. */
async function rewrite() {
  const parts = splitSentences(state.tokens, activeCue());
  if (!state.endpointReady || !parts.length || parts.every((part) => state.rewritten.has(sentenceKey(part)))) return;
  const version = state.sentenceVersion;
  $("rewrite").disabled = true;
  $("rewrite").textContent = "Rewriting";
  const sentence = await sentencesAsText(parts, true);
  $("rewrite").textContent = "Rewrite as a sentence";
  if (version === state.sentenceVersion) {
    state.sentence = sentence;
    $("polished-output").textContent = sentence;
  }
  updateSentenceButtons();
}

function findVoice(locale) {
  const voices = window.speechSynthesis?.getVoices() ?? [];
  const tag = (v) => v.lang.replace("_", "-").toLowerCase();
  const wanted = locale.toLowerCase();
  return voices.find((v) => tag(v) === wanted) ?? voices.find((v) => tag(v).split("-")[0] === wanted.split("-")[0]);
}

async function speak() {
  await rewrite();
  if (state.sentence) speakText(state.sentence);
}

/** Says the sentence that was just finished, so both hands stay free to sign. */
async function speakLast() {
  const last = splitSentences(state.tokens).at(-1);
  await rewrite();
  const text = await sentencesAsText([last]);
  if (text) speakText(text, false);
}

function speakText(text, interrupt = true) {
  if (!window.speechSynthesis) return say("This browser cannot speak text aloud.");
  const locale = $("locale").value;
  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = locale;
  const voice = findVoice(locale);
  if (voice) utterance.voice = voice;
  else if (speechSynthesis.getVoices().length) say(`This device has no ${locale} voice, so another voice may be used.`);
  utterance.onerror = (e) => {
    if (e.error !== "canceled" && e.error !== "interrupted") say("The sentence could not be spoken. Check that a voice is installed on this device.");
  };
  if (interrupt) speechSynthesis.cancel();
  speechSynthesis.speak(utterance);
}

/* ---------- Language packs ---------- */

const packTitle = (pack) => `${pack.flag} ${pack.code} · ${pack.name}`;
let switching = 0;

async function usePack(code) {
  if (state.recording || models.training) {
    say("Finish recording or training before switching language.");
    $("language").value = state.pack.code;
    return;
  }
  const pack = state.registry.get(code) ?? state.registry.get("ASL");
  const turn = ++switching;
  let data;
  try {
    data = await store.loadData(pack.code);
  } catch (error) {
    console.error(error);
    data = store.emptyData(pack.code);
    say("This browser is blocking storage, so recordings will not be saved.");
  }
  if (turn !== switching) return;
  state.pack = pack;
  state.data = data;
  state.label = null;
  settings.pack = pack.code;
  $("learn").href = pack.custom ? "learn.html" : `learn.html#${pack.code}`;
  saveSettings();
  knn.load(data.poses);
  simulator.setPack(pack);
  lessons.setPack(pack);
  resetRecognition();
  showMatches([], "static");
  const locale = $("locale");
  locale.replaceChildren(...pack.locales.map((l) => make("option", { value: l, textContent: l })));
  if (pack.locales.includes(settings.locales[pack.code])) locale.value = settings.locales[pack.code];
  renderAll();
  renderSentence();
  if (data.model && !models.has(pack.code)) {
    try {
      const loaded = await models.load(pack.code, data.model);
      if (!loaded) say(`The saved ${pack.code} model could not be loaded. Train it again to restore it.`);
    } catch (error) {
      say(error.message);
    }
    if (turn === switching) renderPack();
  }
  loadBuiltInLetters();
  loadBuiltInWords();
}

function renderAll() {
  renderLanguageList();
  renderPack();
  renderLabels();
  renderPackList();
}

function renderLanguageList() {
  $("language").replaceChildren(...state.registry.list().map((p) => make("option", { value: p.code, textContent: packTitle(p) })));
  $("language").value = state.pack.code;
}

function renderPack() {
  const { pack, data } = state;
  $("handedness").textContent = pack.handedness;
  const badge = $("model-status");
  const meta = models.meta(pack.code);
  const ready = BUILT_IN_WORDS[pack.code]?.length;
  if (models.training) Object.assign(badge.dataset, { state: "training" });
  else badge.dataset.state = meta || ready ? "trained" : "untrained";
  const fresh = meta && data.sequences.length !== meta.samples;
  badge.textContent = models.training ? "Training" : meta ? (fresh ? "Trained, new clips" : "Trained") : ready ? plural(ready, "ready word") : "Needs training";
}

/** Every label the pack knows: starters, user additions and imported samples. */
function allLabels() {
  const { pack, data } = state;
  return [...new Set([...pack.words, ...data.labels, ...data.sequences.map((s) => s.label), ...data.poses.map((p) => p.label)])]
    .filter((l) => l !== BACKGROUND).concat(BACKGROUND);
}

const countFor = (label) => ({
  clips: state.data.sequences.filter((s) => s.label === label).length,
  poses: state.data.poses.filter((p) => p.label === label).length
});

function renderLabels() {
  const labels = allLabels();
  if (!labels.includes(state.label)) state.label = labels[0];
  $("labels").replaceChildren(...labels.map((label) => {
    const { clips, poses } = countFor(label);
    const parts = [BUILT_IN_WORDS[state.pack.code]?.includes(label) && !clips ? "ready to use" : plural(clips, "clip")];
    if (poses) parts.push(plural(poses, "pose"));
    if (label === BACKGROUND) parts.push("optional");
    const button = make("button", { type: "button" }, label, make("small", { textContent: parts.join(", ") }));
    button.setAttribute("role", "radio");
    button.setAttribute("aria-checked", String(label === state.label));
    button.tabIndex = label === state.label ? 0 : -1;
    button.dataset.label = label;
    return button;
  }));
  const { clips, poses } = countFor(state.label);
  $("delete-samples").disabled = !(clips || poses) || state.recording;
  $("capture").disabled = state.label === BACKGROUND || state.recording;
}

function pickLabel(label, focus = false) {
  if (state.recording) return;
  state.label = label;
  renderLabels();
  if (focus) $("labels").querySelector("[aria-checked=true]").focus();
}

function renderPackList() {
  $("packs").replaceChildren(...state.registry.list().map((pack) => {
    const active = pack.code === state.pack.code;
    const row = make("li", {}, make("div", {}, packTitle(pack), make("small", { textContent: `${pack.region}, ${pack.handedness}, ${pack.locales.join(", ")}` })));
    if (active) row.append(make("span", { className: "active", textContent: "Active" }));
    else row.append(make("button", { type: "button", className: "button small", textContent: "Use", onclick: () => usePack(pack.code) }));
    if (pack.custom) row.append(make("button", { type: "button", className: "link", textContent: "Delete", onclick: () => removePack(pack) }));
    return row;
  }));
}

function confirmDelete(message) {
  const dialog = $("confirm-dialog");
  $("confirm-text").textContent = message;
  dialog.returnValue = "no";
  dialog.showModal();
  return new Promise((resolve) => {
    dialog.addEventListener("close", () => resolve(dialog.returnValue === "yes"), { once: true });
  });
}

async function removePack(pack) {
  if (state.recording || models.training) return say("Finish recording or training first.");
  if (!(await confirmDelete(`Delete ${pack.name}, its recordings and its model? This cannot be undone.`))) return;
  const data = await store.loadData(pack.code);
  await models.remove(pack.code, data.model);
  await store.deleteData(pack.code);
  await store.deletePack(pack.code);
  state.registry.remove(pack.code);
  if (state.pack.code === pack.code) await usePack("ASL");
  else renderAll();
  say(`${pack.name} was deleted.`);
}

/** Saves the active pack's data and reports a full disk instead of losing it quietly. */
async function saveCurrent() {
  try {
    await store.saveData(state.data);
  } catch (error) {
    console.error(error);
    say("Recordings could not be saved. The browser's storage may be full.");
  }
}

/* ---------- Recording ---------- */

function setRecording(on, button) {
  state.recording = on;
  for (const id of ["record", "capture", "train", "language", "reps", "import", "reset-pack"]) $(id).disabled = on && id !== button;
  const names = { record: "Record motion", capture: "Capture held pose" };
  for (const id of ["record", "capture"]) {
    $(id).textContent = on && id === button ? "Stop" : names[id];
    $(id).classList.toggle("recording", on && id === button);
  }
  if (!on) {
    $("countdown").hidden = true;
    state.capture = null;
    resetRecognition();
  }
  renderLabels();
}

async function countDown(stepMs) {
  const el = $("countdown");
  delete el.dataset.live;
  el.hidden = false;
  for (const n of [3, 2, 1]) {
    el.textContent = n;
    await wait(stepMs);
    if (!state.recording) return false;
  }
  el.dataset.live = "";
  return true;
}

/** Collects `count` ticks from the pipeline. Resolves early with null when stopped. */
function collect(count, accept = () => true) {
  return new Promise((resolve) => {
    const frames = [];
    const deadline = performance.now() + 6000;
    const watch = setInterval(() => {
      if (state.recording && performance.now() < deadline) return;
      finish(null);
    }, 100);
    const finish = (value) => {
      clearInterval(watch);
      state.capture = null;
      resolve(value);
    };
    state.capture = (vector) => {
      if (!accept(vector)) return;
      frames.push(vector);
      $("countdown").textContent = `● ${frames.length}/${count}`;
      if (frames.length === count) finish(frames);
    };
  });
}

function readyToRecord() {
  if (state.source !== "none") return true;
  say("Start your webcam first.");
  $("viewport").scrollIntoView({ block: "center" });
  return false;
}

async function recordMotion() {
  if (state.recording) return setRecording(false);
  if (!readyToRecord()) return;
  const label = state.label;
  const reps = Number($("reps").value);
  let saved = 0;
  let missed = 0;
  setRecording(true, "record");
  for (let i = 0; i < reps && state.recording; i++) {
    say(`${label}: clip ${i + 1} of ${reps}`, true);
    if (!(await countDown(i ? 450 : 800))) break;
    const frames = await collect(WINDOW_FRAMES);
    if (!frames) break;
    if (label !== BACKGROUND && frames.filter((f) => hasHand(f)).length < WINDOW_FRAMES * 0.6) {
      missed++;
      continue;
    }
    const flat = new Float32Array(WINDOW_FRAMES * FRAME_VALUES);
    frames.forEach((f, k) => flat.set(f, k * FRAME_VALUES));
    state.data.sequences.push({ id: store.newId(), label, frames: flat });
    saved++;
    await saveCurrent();
    renderLabels();
  }
  setRecording(false);
  renderPack();
  const lost = missed ? ` ${plural(missed, "clip")} had no hand in view and ${missed === 1 ? "was" : "were"} dropped.` : "";
  say(`Saved ${plural(saved, "clip")} of ${label}.${lost}`);
}

async function capturePose() {
  if (state.recording) return setRecording(false);
  if (!readyToRecord()) return;
  const label = state.label;
  setRecording(true, "capture");
  say(`Hold the pose for ${label}`, true);
  const frames = (await countDown(700)) ? await collect(POSE_SAMPLES, (v) => hasHand(v)) : null;
  if (frames) {
    for (const f of frames) state.data.poses.push({ id: store.newId(), label, vector: f.slice(0, POSITION_VALUES) });
    knn.load(state.data.poses);
    await saveCurrent();
  }
  setRecording(false);
  say(frames ? `${label} is ready. Hold the pose to use it.` : "No pose was saved. Keep your hand in view until the count finishes.");
}

async function deleteSamples() {
  const { label, data } = state;
  const { clips, poses } = countFor(label);
  if (!(await confirmDelete(`Delete ${plural(clips, "clip")} and ${plural(poses, "pose sample")} of ${label}?`))) return;
  data.sequences = data.sequences.filter((s) => s.label !== label);
  data.poses = data.poses.filter((p) => p.label !== label);
  data.labels = data.labels.filter((l) => l !== label);
  knn.load(data.poses);
  await saveCurrent();
  renderAll();
  say(`Recordings for ${label} were deleted. Train again to remove it from the model.`);
}

/* ---------- Training ---------- */

function setProgress(fraction) {
  $("train-progress").firstElementChild.style.transform = `scaleX(${fraction})`;
  $("train-progress").setAttribute("aria-valuenow", Math.round(fraction * 100));
}

async function train() {
  if (models.training) {
    models.cancelTraining();
    $("train").disabled = true;
    return;
  }
  const { pack, data } = state;
  const epochs = Math.max(5, Math.min(150, Math.round(Number($("epochs").value)) || 35));
  $("epochs").value = epochs;
  const percent = (v) => `${Math.round(v * 100)}%`;
  const describe = (m) => `accuracy ${percent(m.accuracy)}${m.validation == null ? "" : `, ${percent(m.validation)} on unseen clips`}`;
  setProgress(0);
  $("train-metrics").textContent = "Preparing recordings";
  const running = models.train(pack.code, data.sequences, {
    epochs,
    nonManual: $("non-manual").checked,
    onEpoch: (m) => {
      setProgress(m.epoch / m.epochs);
      $("train-metrics").textContent = `Epoch ${m.epoch} of ${m.epochs}, loss ${m.loss.toFixed(3)}, ${describe(m)}`;
    }
  });
  if (models.training) {
    $("train").textContent = "Cancel training";
    for (const id of ["record", "capture", "language", "import", "reset-pack"]) $(id).disabled = true;
    renderPack();
  }
  try {
    const meta = await running;
    if (meta) {
      data.model = meta;
      await saveCurrent();
      const few = meta.labels.filter((l) => l !== BACKGROUND && countFor(l).clips < 10);
      const skipped = allLabels().filter((l) => l !== BACKGROUND && countFor(l).clips > 0 && !meta.labels.includes(l));
      $("train-metrics").textContent = [
        `Trained on ${plural(meta.labels.length - 1, "sign")}, ${describe(meta)}.`,
        meta.validation == null ? "Record 6 or more clips of a sign to test it on unseen clips." : "",
        few.length ? `More clips would help ${few.join(", ")}.` : "",
        skipped.length ? `${skipped.join(", ")} needs at least ${MIN_SAMPLES} clips.` : ""
      ].filter(Boolean).join(" ");
    } else {
      setProgress(0);
      $("train-metrics").textContent = "Training was cancelled. The previous model is unchanged.";
    }
  } catch (error) {
    console.error(error);
    setProgress(0);
    $("train-metrics").textContent = error.message;
  } finally {
    $("train").textContent = "Train LSTM Model";
    for (const id of ["train", "record", "capture", "language", "import", "reset-pack"]) $(id).disabled = false;
    renderPack();
    renderLabels();
  }
}

/* ---------- Import and export ---------- */

async function exportPack() {
  const { pack, data } = state;
  const weights = data.model ? await models.exportWeights(pack.code) : null;
  const file = store.toFile(pack, data, weights);
  const url = URL.createObjectURL(new Blob([JSON.stringify(file)], { type: "application/json" }));
  make("a", { href: url, download: `sayless-${pack.code.toLowerCase()}.json` }).click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
  say(`Exported ${plural(data.sequences.length, "clip")} and ${plural(data.poses.length, "pose sample")}${weights ? " with the trained model" : ""}.`);
}

async function importPack(file) {
  try {
    let parsed;
    try {
      parsed = JSON.parse(await file.text());
    } catch {
      throw new Error("This file is not valid JSON.");
    }
    const { pack, data, weights } = store.fromFile(parsed);
    if (!state.registry.has(pack.code)) {
      await store.savePack(pack);
      state.registry.add(pack);
    }
    const current = await store.loadData(pack.code);
    const merged = store.mergeData(current, data);
    // Labels from a built-in pack's file that this app does not list are kept too.
    merged.labels = [...new Set([...merged.labels, ...pack.words])].filter((l) => !state.registry.get(pack.code).words.includes(l));
    let note = "";
    if (weights && !current.model) {
      await models.importWeights(pack.code, data.model, weights);
      merged.model = data.model;
    } else if (weights) {
      note = " Your own model was kept, so train again to include the new clips.";
    }
    await store.saveData(merged);
    await usePack(pack.code);
    const added = merged.sequences.length - current.sequences.length;
    say(`Imported ${plural(added, "new clip")} into ${pack.code}.${note}`);
  } catch (error) {
    console.error(error);
    say(`Import failed. ${error.message}`);
  }
}

async function resetPack() {
  const { pack, data } = state;
  if (!(await confirmDelete(`Delete all ${plural(data.sequences.length, "clip")}, ${plural(data.poses.length, "pose sample")} and the model in ${pack.code}? This cannot be undone.`))) return;
  await models.remove(pack.code, data.model);
  await store.deleteData(pack.code);
  await usePack(pack.code);
  say(`${pack.code} is back to how it started.`);
}

/* ---------- Sentence server ---------- */

async function checkEndpoint(address, quiet = false) {
  state.endpointReady = false;
  if (address) {
    try {
      const health = new URL("health", new URL(address, location.href));
      const res = await fetch(health, { signal: AbortSignal.timeout(3000) });
      const body = await res.json();
      state.endpointReady = body.service === "sayless-gloss-proxy" && body.ready === true;
      if (!state.endpointReady && !quiet) say("The server answered, but it has no API key set.");
    } catch {
      if (!quiet) say("That server did not answer. Check the address and that it is running.");
    }
  }
  $("endpoint-status").textContent = state.endpointReady
    ? "Connected. Speak and Rewrite will use full sentences."
    : "Not connected. Sentences use the built-in rules.";
  updateSentenceButtons();
  return state.endpointReady;
}

async function connectEndpoint() {
  if (settings.endpoint) {
    $("endpoint").value = settings.endpoint;
    return checkEndpoint(settings.endpoint, true);
  }
  // In production the server shares this address. In development it has its own port.
  const development = ["localhost", "127.0.0.1"].includes(location.hostname);
  const base = development ? `${location.protocol}//${location.hostname}:3001` : location.origin;
  const local = `${base}/api/translate-gloss`;
  if (await checkEndpoint(local, true)) {
    settings.endpoint = local;
    $("endpoint").value = local;
  }
}

/* ---------- Controls ---------- */

const tabs = [...document.querySelectorAll("[role=tab]")];
function openTab(tab, focus = false) {
  for (const t of tabs) {
    const on = t === tab;
    t.setAttribute("aria-selected", String(on));
    t.tabIndex = on ? 0 : -1;
    $(t.getAttribute("aria-controls")).hidden = !on;
  }
  const learning = tab.id === "tab-learn";
  $("viewport").classList.toggle("learning", learning);
  if (learning !== lessons.active) {
    lessons.setActive(learning);
    resetRecognition();
  }
  if (focus) tab.focus();
}

const arrowStep = (e) => ({ ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 })[e.key];

function bind() {
  const on = (id, event, handler) => $(id).addEventListener(event, handler);
  on("start-camera", "click", startCamera);
  on("start-learn", "click", () => {
    openTab($("tab-learn"));
    startCamera();
  });
  on("start-sim", "click", startSimulator);
  on("stop", "click", stopSource);
  if (document.fullscreenEnabled) {
    $("fullscreen").hidden = false;
    on("fullscreen", "click", () => (document.fullscreenElement ? document.exitFullscreen() : document.documentElement.requestFullscreen()));
    document.addEventListener("fullscreenchange", () => {
      const full = Boolean(document.fullscreenElement);
      $("fullscreen").setAttribute("aria-pressed", String(full));
      $("fullscreen").textContent = full ? "Exit full screen" : "Full screen";
    });
  }
  window.addEventListener("hashchange", followRequest);

  tabs.forEach((tab, i) => {
    tab.addEventListener("click", () => openTab(tab));
    tab.addEventListener("keydown", (e) => {
      const step = arrowStep(e);
      if (!step) return;
      e.preventDefault();
      openTab(tabs[(i + step + tabs.length) % tabs.length], true);
    });
  });

  on("language", "change", (e) => usePack(e.target.value));
  on("mode", "change", (e) => {
    settings.mode = e.target.value;
    saveSettings();
    hold.reset();
    dynamic.reset();
  });
  on("non-manual", "change", async (e) => {
    state.cue = "neutral";
    cues.reset();
    if (e.target.checked) say("Loading face and posture tracking", true);
    try {
      await tracker.setNonManual(e.target.checked);
      say(e.target.checked ? "Raised brows mark a question, a head shake marks a negative." : "");
    } catch (error) {
      console.error(error);
      e.target.checked = false;
      tracker.nonManualOn = false;
      say("Face and posture tracking could not be loaded.");
    }
  });
  $("movement").replaceChildren(...Object.entries(MOVEMENTS).map(([value, textContent]) => make("option", { value, textContent })));
  on("movement", "change", (e) => {
    simulator.setMovement(e.target.value);
    resetRecognition();
  });

  on("threshold", "input", (e) => {
    settings.threshold = Number(e.target.value);
    $("threshold-value").textContent = `${e.target.value}%`;
    saveSettings();
  });
  on("locale", "change", (e) => {
    settings.locales[state.pack.code] = e.target.value;
    saveSettings();
    renderSentence();
  });
  on("cue", "change", renderSentence);

  on("add-space", "click", () => {
    if (!state.tokens.length || state.tokens.at(-1) === WORD_BREAK || isSentenceBreak(state.tokens.at(-1))) return;
    state.tokens.push(WORD_BREAK);
    renderSentence();
  });
  on("backspace", "click", () => {
    state.tokens.pop();
    renderSentence();
  });
  on("clear", "click", () => {
    state.tokens = [];
    state.cue = "neutral";
    cues.reset();
    renderSentence();
  });
  on("copy", "click", async () => {
    try {
      await navigator.clipboard.writeText(state.sentence);
      say("Copied.");
    } catch {
      say("The browser blocked copying. Select the sentence and copy it by hand.");
    }
  });
  on("rewrite", "click", rewrite);
  on("speak", "click", speak);
  $("auto-speak").checked = settings.autoSpeak;
  on("auto-speak", "change", (e) => {
    settings.autoSpeak = e.target.checked;
    saveSettings();
  });

  on("labels", "click", (e) => {
    const button = e.target.closest("button");
    if (button) pickLabel(button.dataset.label);
  });
  on("labels", "keydown", (e) => {
    const step = arrowStep(e);
    if (!step) return;
    e.preventDefault();
    const labels = allLabels();
    pickLabel(labels[(labels.indexOf(state.label) + step + labels.length) % labels.length], true);
  });
  on("add-label", "submit", async (e) => {
    e.preventDefault();
    const label = cleanLabel($("new-label").value);
    if (!label || state.recording) return;
    $("new-label").value = "";
    if (!allLabels().includes(label)) {
      state.data.labels.push(label);
      await saveCurrent();
    }
    pickLabel(label);
  });
  on("record", "click", recordMotion);
  on("capture", "click", capturePose);
  on("delete-samples", "click", deleteSamples);
  on("train", "click", train);

  on("export", "click", exportPack);
  on("import", "click", () => $("import-file").click());
  on("import-file", "change", (e) => {
    const [file] = e.target.files;
    e.target.value = "";
    if (file) importPack(file);
  });
  on("reset-pack", "click", resetPack);
  on("endpoint-form", "submit", async (e) => {
    e.preventDefault();
    settings.endpoint = $("endpoint").value.trim();
    saveSettings();
    if (await checkEndpoint(settings.endpoint)) say("Connected to the sentence server.");
  });

  const dialog = $("language-dialog");
  const form = $("language-form");
  form.elements.handedness.replaceChildren(...HANDEDNESS.map((h) => make("option", { textContent: h })));
  form.elements.staticSet.replaceChildren(...Object.entries(STATIC_SETS).map(([value, s]) => make("option", { value, textContent: s.label })));
  form.elements.staticSet.value = "none";
  on("add-language", "click", () => {
    $("language-error").textContent = "";
    const locales = [...new Set((window.speechSynthesis?.getVoices() ?? []).map((v) => v.lang.replace("_", "-")))].sort();
    $("locale-list").replaceChildren(...locales.map((value) => make("option", { value })));
    dialog.showModal();
  });
  form.querySelector("[data-close]").addEventListener("click", () => dialog.close());
  form.addEventListener("submit", async (e) => {
    e.preventDefault();
    try {
      const pack = createPack(Object.fromEntries(new FormData(form)));
      if (state.registry.has(pack.code)) throw new Error(`${pack.code} already exists. Pick another code.`);
      await store.savePack(pack);
      state.registry.add(pack);
      dialog.close();
      form.reset();
      form.elements.staticSet.value = "none";
      await usePack(pack.code);
      say(`${pack.name} was added. Record signs under Train Language Pack.`);
    } catch (error) {
      $("language-error").textContent = error.message;
    }
  });
}

/* ---------- Start ---------- */

/** The main page asks for a language, a tab or a source in the address, such as #pack=ISL&start=camera. */
async function followRequest() {
  const request = new URLSearchParams(location.hash.slice(1));
  if (!request.size) return;
  // Cleared so that asking for the same thing again is still a change.
  history.replaceState(null, "", location.pathname + location.search);
  const tab = $(`tab-${request.get("tab")}`);
  if (tab) openTab(tab);
  const pack = request.get("pack");
  if (pack && state.registry.has(pack) && !state.recording) await usePack(pack);
  // Picking a language leaves a running camera or demo alone.
  if (state.source === "camera" || (pack && state.source !== "none")) return;
  if (request.get("start") === "camera") startCamera();
  if (request.get("start") === "sim") startSimulator();
}

async function init() {
  try {
    for (const pack of await store.loadPacks()) if (!state.registry.has(pack.code)) state.registry.add(pack);
  } catch (error) {
    console.error(error);
  }
  $("threshold").value = settings.threshold;
  $("threshold-value").textContent = `${settings.threshold}%`;
  const mode = document.querySelector(`[name=mode][value="${CSS.escape(settings.mode)}"]`);
  if (mode) mode.checked = true;
  else settings.mode = "auto";
  await usePack(settings.pack);
  // Controls go live only once a language is loaded, so nothing acts on empty state.
  bind();
  window.speechSynthesis?.getVoices();
  connectEndpoint();
  requestAnimationFrame(loop);
  followRequest();
}

init();
