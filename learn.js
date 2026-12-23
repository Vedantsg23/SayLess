// learn.js
// The Learn page: watch a sign, copy it in front of the webcam, then take a quiz.

import { DynamicDecoder, HoldDecoder, MotionGate } from "./decoder.js";
import { FrameResampler, motionEnergy, POSITION_VALUES, SlidingWindow } from "./features.js";
import { BUILT_IN_PACKS } from "./language-packs.js";
import { FigurePlayer } from "./lesson-player.js";
import { LETTER_MODELS, loadLetters, MOVING_LETTERS } from "./letter-model.js";
import { StrokeDecoder } from "./letter-motion.js";
import { LESSONS, LICENSES, mediaUrl, sourcePage } from "./lessons.js";
import { BACKGROUND, BUILT_IN_WORDS, SignModels } from "./lstm-model.js";
import { drawSkeleton, fitCanvas, SIDE_COLORS } from "./overlay.js";
import { classifyStatic, PoseKNN } from "./static-classifier.js";
import { HandTracker } from "./vision.js";
import { handPlaces } from "./word-input.js";
import "./studio-window.js";

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const setText = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
const stillness = matchMedia("(prefers-reduced-motion: reduce)");

const THRESHOLD = 0.8;
const QUIZ_LENGTH = 8;
const STORE = "sayless-learn";

/* ---------- State and progress ---------- */

const packs = BUILT_IN_PACKS.filter((pack) => LESSONS[pack.code]);
const state = { pack: null, unit: null, index: 0, quiz: null, camera: false, frame: null, matched: false, letters: null, lettersFailed: false };
const sign = () => state.unit.signs[state.index];
const lesson = () => LESSONS[state.pack.code];

function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) ?? {};
    return { code: saved.code, learned: new Set(Array.isArray(saved.learned) ? saved.learned : []) };
  } catch {
    return { learned: new Set() };
  }
}
const saved = loadSaved();
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ code: saved.code, learned: [...saved.learned] }));
  } catch (error) {
    console.warn("Progress could not be saved:", error);
  }
}
const keyOf = (item, unit = state.unit) => `${state.pack.code}/${unit.id}/${item.label}`;

/* ---------- Choosing ---------- */

const languageButtons = packs.map((pack) => {
  const button = make("button", { type: "button", onclick: () => { location.hash = pack.code; } },
    make("strong", { textContent: pack.code === "AUSLAN" ? "Auslan" : pack.code }), make("span", { textContent: pack.name }));
  button.style.setProperty("--i", $("languages").children.length);
  $("languages").append(button);
  return [pack, button];
});

function openLanguage(code) {
  const pack = packs.find((p) => p.code === code?.toUpperCase()) ?? packs[0];
  if (pack === state.pack) return;
  state.pack = pack;
  saved.code = pack.code;
  for (const a of document.querySelectorAll("[data-studio]")) a.setAttribute("href", `studio.html#pack=${pack.code}`);
  save();
  for (const [p, button] of languageButtons) button.setAttribute("aria-pressed", p === pack);
  $("units").replaceChildren(...lesson().units.map((unit) => make("button", { type: "button", textContent: unit.title, onclick: () => openUnit(unit) })));
  showWatch();
  showGaps();
  openUnit(lesson().units[0]);
  loadWords();
}

function openUnit(unit) {
  endQuiz();
  state.unit = unit;
  [...$("units").children].forEach((button, i) => button.setAttribute("aria-pressed", lesson().units[i] === unit));
  setText("unit-note", unit.note ?? "");
  setText("tiles-title", `${unit.title} in ${state.pack.name}`);
  $("tiles").classList.toggle("words", unit.signs.some((s) => [...s.label].length > 3));
  $("tiles").replaceChildren(...unit.signs.map((item, i) => {
    const tile = make("button", { type: "button", className: "tile", onclick: () => { openSign(i); $("lesson").scrollIntoView({ block: "nearest" }); } });
    if (item.kind === "image") {
      const picture = make("img", { alt: "", loading: "lazy", src: mediaUrl(item, 120) });
      picture.onerror = () => picture.remove();
      tile.append(picture);
    }
    tile.append(make("strong", { textContent: item.label }));
    if (item.meaning) tile.append(make("span", { textContent: item.meaning }));
    return tile;
  }));
  $("quiz-toggle").hidden = quizPool().length < 4;
  const first = unit.signs.findIndex((item) => !saved.learned.has(keyOf(item)));
  openSign(Math.max(0, first));
}

function openSign(index) {
  endQuiz();
  const count = state.unit.signs.length;
  state.index = (index + count) % count;
  const item = sign();
  setText("sign-label", item.label);
  setText("sign-meaning", item.meaning ?? "");
  setText("sign-how", item.kind === "text" ? "" : item.how ?? "");
  showCredit(item);
  showDemo(item);
  resetPractice();
  showProgress();
}

function showProgress() {
  const { signs } = state.unit;
  const learned = signs.filter((item) => saved.learned.has(keyOf(item))).length;
  setText("progress-text", `${learned} of ${signs.length} learned`);
  $("progress-bar").style.transform = `scaleX(${learned / signs.length})`;
  [...$("tiles").children].forEach((tile, i) => {
    const done = saved.learned.has(keyOf(signs[i]));
    tile.dataset.learned = done;
    tile.setAttribute("aria-current", i === state.index);
    tile.setAttribute("aria-label", [signs[i].label, signs[i].meaning, done && "learned"].filter(Boolean).join(", "));
  });
  $("learned").textContent = saved.learned.has(keyOf(sign())) ? "Mark as not learned" : "I've got it";
  $("learned").classList.toggle("solid", !saved.learned.has(keyOf(sign())));
}

function markLearned(on = true) {
  if (on) saved.learned.add(keyOf(sign()));
  else saved.learned.delete(keyOf(sign()));
  save();
  showProgress();
}

/* ---------- Showing a sign ---------- */

const player = new FigurePlayer($("demo-canvas"));
const motionFiles = new Map();
const view = { slow: false, mirror: false, paused: false };

function motionFile(code) {
  if (!motionFiles.has(code)) {
    const loading = fetch(`assets/lessons/${code.toLowerCase()}.json`).then((r) => {
      if (!r.ok) throw new Error(`The ${code} signs could not be downloaded.`);
      return r.json();
    });
    loading.catch(() => motionFiles.delete(code));
    motionFiles.set(code, loading);
  }
  return motionFiles.get(code);
}

const link = (text, href) => make("a", { textContent: text, href, target: "_blank", rel: "noopener" });

function showCredit(item) {
  const el = $("sign-credit");
  if (item.kind === "text") {
    const source = lesson().textSource;
    el.replaceChildren("Written from ", link(source.label, source.url));
  } else if (item.kind === "motion") {
    const { by, license, url } = lesson().motion;
    el.replaceChildren("Drawn from a real signer in ", link(by, url), ", ", link(license, LICENSES[license]));
  } else {
    el.replaceChildren(item.kind === "image" ? "Picture by " : "Clip by ", `${item.by}, `, link(item.license, LICENSES[item.license]), ", ", link("Wikimedia Commons", sourcePage(item)));
  }
}

let shown = 0;
async function showDemo(item, { quiz = false } = {}) {
  const version = ++shown;
  const media = $("demo-media");
  const name = quiz ? "The sign to name" : `${item.label} in ${state.pack.name}`;
  player.stop();
  media.className = "demo-media";
  media.replaceChildren();
  view.paused = stillness.matches;
  $("demo-canvas").hidden = item.kind !== "motion";
  $("play").hidden = $("slow").hidden = !["motion", "video"].includes(item.kind);
  $("mirror").hidden = item.kind === "text";

  if (item.kind === "text") {
    media.classList.add("text");
    media.append(make("p", { textContent: item.how }));
  } else if (item.kind === "motion") {
    $("demo-canvas").setAttribute("aria-label", name);
    try {
      const file = await motionFile(state.pack.code);
      if (version === shown) player.show(file, item.motion, { play: !view.paused });
    } catch (error) {
      if (version === shown) showMissing(error.message, lesson().motion.url);
    }
  } else {
    const wrapper = make("div", { className: "picture" });
    const failed = () => { if (version === shown) showMissing("This one could not be loaded.", quiz ? null : sourcePage(item)); };
    const element = item.kind === "video"
      ? make("video", { src: mediaUrl(item), muted: true, loop: true, playsInline: true, autoplay: !view.paused, onerror: failed, onloadeddata: applyView })
      : make("img", { src: mediaUrl(item, 500), alt: name, onerror: failed });
    if (item.kind === "video") element.setAttribute("aria-label", name);
    wrapper.append(element);
    if (quiz && item.printed) {
      const [left, top, width, height] = item.printed;
      const patch = make("i");
      Object.assign(patch.style, { left: `${left}%`, top: `${top}%`, width: `${width}%`, height: `${height}%` });
      wrapper.append(patch);
    }
    media.append(wrapper);
  }
  applyView();
}

function showMissing(message, href) {
  $("demo-canvas").hidden = true;
  $("demo-media").className = "demo-media failed";
  $("demo-media").replaceChildren(make("p", { textContent: message }));
  if (href) $("demo-media").append(link("Open it at its source", href));
}

function applyView() {
  player.speed = view.slow ? 0.4 : 0.8;
  player.mirror = view.mirror;
  $("demo").classList.toggle("mirrored", view.mirror);
  const video = $("demo-media").querySelector("video");
  if (video) {
    video.playbackRate = view.slow ? 0.5 : 1;
    if (view.paused) video.pause();
    else video.play().catch(() => {});
  }
  if (!$("demo-canvas").hidden && player.sign) {
    if (view.paused) player.stop();
    else player.play();
    player.draw();
  }
  $("slow").setAttribute("aria-pressed", view.slow);
  $("mirror").setAttribute("aria-pressed", view.mirror);
  $("play").removeAttribute("aria-pressed");
  $("play").textContent = view.paused ? "Play" : "Pause";
}

function showWatch() {
  const talk = lesson().watch;
  $("watch").hidden = !talk;
  $("watch-frame").replaceChildren();
  if (!talk) return;
  setText("watch-title", talk.title);
  setText("watch-note", `${talk.by}. ${talk.note}`);
  $("watch-link").href = `https://www.youtube.com/watch?v=${talk.id}`;
  // Nothing is requested from YouTube until the visitor asks for the video.
  const play = make("button", { type: "button", onclick: () => $("watch-frame").replaceChildren(make("iframe", {
    src: `https://www.youtube-nocookie.com/embed/${talk.id}?autoplay=1`, title: talk.title, allow: "autoplay; encrypted-media; fullscreen; picture-in-picture", referrerPolicy: "strict-origin-when-cross-origin"
  })) });
  play.innerHTML = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 3l15 9-15 9z"/></svg>';
  play.append("Play the video from YouTube");
  $("watch-frame").append(play);
}

function showGaps() {
  const { missing, more } = lesson();
  $("gaps").replaceChildren();
  if (missing) $("gaps").append(make("p", { textContent: missing }));
  if (more) $("gaps").append(make("p", {}, link(more.label, more.url)));
}

/* ---------- Webcam practice ---------- */

const tracker = new HandTracker();
const models = new SignModels();
const poses = new PoseKNN();
const resampler = new FrameResampler();
const recent = new SlidingWindow();
const gate = new MotionGate();
// Practice only accepts a clear letter.
const hold = new HoldDecoder({ unsure: 0 });
const words = new DynamicDecoder({ ignore: BACKGROUND });
const strokes = new StrokeDecoder();

/** Lesson titles that the ready-made words file under a shorter name. */
const READ_AS = { MOTHER: "MOM", FATHER: "DAD", GOODBYE: "BYE" };
const wordFor = (item) => READ_AS[item.label] ?? item.label;
/** True for a letter that the language's trained alphabet knows, also before it has downloaded. */
const inAlphabet = (item) => Object.hasOwn(LETTER_MODELS, state.pack.code) && !state.lettersFailed && /^[A-Z]$/.test(item.label);
// J and Z are drawn in the air. Every other letter is held.
const readsStroke = (item) => inAlphabet(item) && MOVING_LETTERS.includes(item.label);
const readsPose = (item) => Object.values(state.pack.staticSigns).includes(item.label) || (inAlphabet(item) && !readsStroke(item));
const readsWord = (item) => Boolean(BUILT_IN_WORDS[state.pack.code]?.includes(wordFor(item)));

function resetPractice() {
  state.matched = false;
  for (const part of [resampler, gate, hold, words, strokes]) part.reset();
  recent.clear();
  $("viewport").dataset.state = "";
  $("hold").style.transform = "";
  $("target").hidden = !state.camera;
  setText("target", sign().label);
  showHint();
}

function showHint() {
  const item = sign();
  const checks = readsPose(item) || readsStroke(item) || readsWord(item);
  if (!checks) setText("feedback", `SayLess cannot check ${item.label} yet. Compare yourself with the example, then mark it yourself.`);
  else if (!state.camera) setText("feedback", `Start your webcam and SayLess will tell you when it reads ${item.label}.`);
  else if (readsStroke(item)) setText("feedback", `Draw ${item.label} in the air with your whole hand in view.`);
  else setText("feedback", readsPose(item) ? `Hold ${item.label} still in front of the camera.` : `Sign ${item.label} with the whole movement in view.`);
}

const CAMERA_ERRORS = {
  NotAllowedError: "Webcam access was blocked. Allow it in your browser's site settings, then try again.",
  NotFoundError: "No webcam was found. You can still watch the signs and mark them yourself.",
  NotReadableError: "Another app is using the webcam. Close it, then try again."
};

async function startCamera() {
  const button = $("start-camera");
  button.disabled = true;
  let stream;
  try {
    if (!navigator.mediaDevices?.getUserMedia) throw new Error("Webcams only work on https:// or localhost.");
    setText("mirror-title", "Starting your webcam");
    setText("mirror-text", "Allow access if your browser asks.");
    stream = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 960 }, height: { ideal: 720 }, frameRate: { ideal: 30 }, facingMode: "user" }, audio: false });
    $("video").srcObject = stream;
    await $("video").play();
    setText("mirror-title", "Loading hand tracking");
    setText("mirror-text", "This downloads about 20 MB the first time.");
    await tracker.load();
    stream.getVideoTracks()[0].addEventListener("ended", () => stopCamera("The webcam was disconnected."));
    state.camera = true;
    $("viewport").dataset.on = true;
    $("mirror-start").hidden = true;
    $("stop-camera").hidden = false;
    resetPractice();
    loadWords();
    requestAnimationFrame(watch);
  } catch (error) {
    stream?.getTracks().forEach((t) => t.stop());
    $("video").srcObject = null;
    console.error(error);
    setText("mirror-title", "The webcam could not start");
    setText("mirror-text", CAMERA_ERRORS[error.name] ?? error.message);
  } finally {
    button.disabled = false;
  }
}

function stopCamera(message = "Your webcam shows you next to the sign. The video stays on this device.") {
  $("video").srcObject?.getTracks().forEach((t) => t.stop());
  $("video").srcObject = null;
  state.camera = false;
  state.frame = null;
  $("viewport").dataset.on = false;
  $("mirror-start").hidden = false;
  $("stop-camera").hidden = true;
  setText("mirror-title", "Your turn");
  setText("mirror-text", message);
  resetPractice();
}

async function loadWords() {
  if (!state.camera) return;
  const { code } = state.pack;
  state.letters = null;
  state.lettersFailed = false;
  try {
    const letters = await loadLetters(code);
    if (code !== state.pack.code) return;
    state.letters = letters;
    if (letters && !state.matched) showHint();
  } catch (error) {
    // The easier letters are still checked by the handshape rules.
    console.error(error);
    if (code !== state.pack.code) return;
    state.lettersFailed = true;
    if (!state.matched) showHint();
  }
  if (!BUILT_IN_WORDS[code]) return;
  tracker.loadFaceFinder().catch((error) => console.warn("Words are checked without the face:", error));
  try {
    await models.loadBuiltIn(code);
  } catch (error) {
    console.error(error);
    if (code === state.pack.code && readsWord(sign())) setText("feedback", `${error.message} Compare yourself with the example instead.`);
  }
}

let lastVideoTime = -1;
function watch(now) {
  if (!state.camera) return;
  requestAnimationFrame(watch);
  const video = $("video");
  if (video.readyState < 2 || video.currentTime === lastVideoTime) return;
  lastVideoTime = video.currentTime;
  try {
    const frame = tracker.detect(video, now);
    drawHands(frame);
    for (const tick of resampler.ticks(frame)) check(tick.vector, frame, handPlaces(tick));
    checkStroke(frame);
  } catch (error) {
    console.error(error);
    stopCamera(`Tracking stopped. ${error.message}`);
  }
}

function drawHands(frame) {
  const { ctx, width, height } = fitCanvas($("overlay"));
  const h = Math.min(height, width / frame.aspect);
  const w = h * frame.aspect;
  const project = (p) => ({ x: (width + w) / 2 - p.x * h, y: (height - h) / 2 + p.y * h, z: p.z * h });
  for (const side of ["Left", "Right"]) {
    if (frame.hands[side]) drawSkeleton(ctx, frame.hands[side].points.map(project), SIDE_COLORS[side], Math.max(0.7, h / 620));
  }
}

/** J and Z are movements, so every camera frame counts. */
function checkStroke(frame) {
  const item = sign();
  if (!state.letters || !readsStroke(item) || state.matched || state.quiz) return;
  const found = strokes.push(frame, state.letters);
  if (found?.label === item.label) match();
  else if (found) setText("feedback", `That looked like ${found.label}. Try ${item.label} again.`);
}

/** Runs 30 times a second and only looks for the sign being practised. */
async function check(vector, frame, place) {
  const item = sign();
  recent.push(vector, place);
  const moving = gate.push(motionEnergy(vector), frame.time);
  if (state.matched || state.quiz) return;

  if (readsPose(item)) {
    const reading = moving ? null : classifyStatic(frame.hands, vector.subarray(0, POSITION_VALUES), state.pack, poses, state.letters);
    const right = reading?.label === item.label;
    const { progress, commit } = hold.push(right ? reading : null, THRESHOLD, frame.time);
    $("hold").style.transform = `scaleX(${progress})`;
    if (commit) return match();
    if (!frame.hands.Left && !frame.hands.Right) showHint();
    else if (right) setText("feedback", reading.confidence >= THRESHOLD ? `That looks like ${item.label}. Hold it.` : `Close. Make ${item.label} a little clearer.`);
    else if (reading?.confidence >= THRESHOLD) setText("feedback", `That looks like ${reading.label}. Try ${item.label} again.`);
  }
  if (readsWord(item) && moving && recent.full && models.canRead(state.pack.code) && models.seesEnough(state.pack.code, recent)) {
    const reading = await models.predict(state.pack.code, recent);
    if (!reading || item !== sign() || state.matched || state.quiz || !state.camera) return;
    const { commit } = words.push(reading.probabilities, reading.labels, THRESHOLD, frame.time);
    if (commit === wordFor(item)) match();
    else if (commit) setText("feedback", `That looked like ${commit}. Watch ${item.label} again and copy the movement.`);
  }
}

function match() {
  state.matched = true;
  $("viewport").dataset.state = "match";
  $("hold").style.transform = "scaleX(1)";
  setText("feedback", `Yes, that is ${sign().label}. Go to the next sign when you are ready.`);
  markLearned();
}

/* ---------- Quiz ---------- */

const shuffle = (list) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

/** Written descriptions would be a reading test, so only signs you can see are asked. */
const quizPool = () => state.unit.signs.filter((item) => item.kind !== "text");

function startQuiz() {
  const questions = shuffle(quizPool()).slice(0, QUIZ_LENGTH);
  state.quiz = { questions, at: 0, right: 0 };
  $("sign-text").hidden = true;
  $("quiz").hidden = false;
  $("practice").hidden = $("tiles-section").hidden = true;
  $("quiz-toggle").textContent = "End quiz";
  ask();
}

function ask() {
  const { questions, at } = state.quiz;
  const answer = questions[at];
  const others = shuffle(quizPool().filter((item) => item.label !== answer.label)).slice(0, 3);
  setText("quiz-title", `Which sign is this? ${at + 1} of ${questions.length}`);
  setText("quiz-result", "");
  $("quiz-next").hidden = true;
  $("choices").replaceChildren(...shuffle([answer, ...others]).map((item) => {
    const button = make("button", { type: "button", onclick: () => reply(item, answer, button) }, item.label);
    if (item === answer) button.dataset.answer = "";
    if (item.meaning) button.append(make("small", { textContent: item.meaning }));
    return button;
  }));
  showDemo({ ...answer, printed: state.unit.printed }, { quiz: true });
}

function reply(item, answer, button) {
  const { quiz } = state;
  const right = item === answer;
  if (right) quiz.right++;
  for (const choice of $("choices").children) {
    choice.disabled = true;
    if ("answer" in choice.dataset) choice.dataset.state = "right";
  }
  if (!right) button.dataset.state = "wrong";
  setText("quiz-result", right ? "Right." : `Not quite. This is ${answer.label}.`);
  $("quiz-next").textContent = quiz.at + 1 < quiz.questions.length ? "Next question" : "See your score";
  $("quiz-next").hidden = false;
  $("quiz-next").focus();
}

function nextQuestion() {
  const { quiz } = state;
  if (quiz.done) return startQuiz();
  if (++quiz.at < quiz.questions.length) return ask();
  quiz.done = true;
  setText("quiz-title", `You knew ${quiz.right} of ${quiz.questions.length}`);
  setText("quiz-result", quiz.right === quiz.questions.length ? "Every one of them." : "Go over the ones you missed, then try again.");
  $("choices").replaceChildren();
  $("quiz-next").textContent = "Try again";
}

function endQuiz() {
  if (!state.quiz) return;
  state.quiz = null;
  $("sign-text").hidden = false;
  $("quiz").hidden = true;
  $("practice").hidden = $("tiles-section").hidden = false;
  $("quiz-toggle").textContent = "Quiz me";
}

/* ---------- Start ---------- */

const toggle = (key) => () => { view[key] = !view[key]; applyView(); };
$("slow").addEventListener("click", toggle("slow"));
$("mirror").addEventListener("click", toggle("mirror"));
$("play").addEventListener("click", toggle("paused"));
$("next").addEventListener("click", () => openSign(state.index + 1));
$("previous").addEventListener("click", () => openSign(state.index - 1));
$("learned").addEventListener("click", () => markLearned(!saved.learned.has(keyOf(sign()))));
$("start-camera").addEventListener("click", startCamera);
$("stop-camera").addEventListener("click", () => stopCamera());
$("quiz-toggle").addEventListener("click", () => (state.quiz ? openSign(state.index) : startQuiz()));
$("quiz-next").addEventListener("click", nextQuestion);
addEventListener("resize", () => player.draw());
addEventListener("hashchange", () => {
  const code = location.hash.slice(1).toUpperCase();
  if (LESSONS[code]) openLanguage(code);
});
openLanguage(LESSONS[location.hash.slice(1).toUpperCase()] ? location.hash.slice(1) : saved.code);
