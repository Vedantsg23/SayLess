// learn.js
// The Learn page: a path from the alphabet to conversations. Watch a sign or a
// sentence with its meaning, copy it in front of the webcam, then take a quiz.

import { DynamicDecoder, HoldDecoder, MotionGate } from "./decoder.js";
import { FrameResampler, motionEnergy, POSITION_VALUES, SlidingWindow } from "./features.js";
import { BUILT_IN_PACKS } from "./language-packs.js";
import { FigurePlayer, SentencePlayer } from "./lesson-player.js";
import { LETTER_MODELS, loadLetters, MOVING_LETTERS } from "./letter-model.js";
import { StrokeDecoder } from "./letter-motion.js";
import { LESSONS, LEVELS, LICENSES, mediaUrl, sourcePage } from "./lessons.js";
import { BACKGROUND, BUILT_IN_WORDS, SignModels } from "./lstm-model.js";
import { drawSkeleton, fitCanvas, SIDE_COLORS } from "./overlay.js";
import { loadParts, loadSign, meaningOf, signFor, SOURCES } from "./signs.js";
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
const NEXT_LINE_MS = 1800;
const STORE = "sayless-learn";

/* ---------- State and progress ---------- */

const packs = BUILT_IN_PACKS.filter((pack) => LESSONS[pack.code]);
const state = { pack: null, unit: null, index: 0, line: 0, steps: [], step: 0, quiz: null, camera: false, frame: null, matched: false, letters: null, lettersFailed: false };
const sign = () => state.unit.signs[state.index];
const lesson = () => LESSONS[state.pack.code];
const inParts = (item) => item.kind === "sentence" || item.kind === "talk";

function loadSaved() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORE)) ?? {};
    return { code: saved.code, units: saved.units && typeof saved.units === "object" ? saved.units : {}, learned: new Set(Array.isArray(saved.learned) ? saved.learned : []) };
  } catch {
    return { units: {}, learned: new Set() };
  }
}
const saved = loadSaved();
function save() {
  try {
    localStorage.setItem(STORE, JSON.stringify({ code: saved.code, units: saved.units, learned: [...saved.learned] }));
  } catch (error) {
    console.warn("Progress could not be saved:", error);
  }
}
const keyOf = (item, unit = state.unit) => `${state.pack.code}/${unit.id}/${item.label}`;
const learnedIn = (unit) => unit.signs.filter((item) => saved.learned.has(keyOf(item, unit))).length;
const levelsHere = () => LEVELS.filter((level) => lesson().units.some((unit) => unit.level === level.id));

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
  for (const a of document.querySelectorAll("[data-speak]")) a.setAttribute("href", `speak.html#${pack.code}`);
  showWatch();
  showGaps();
  // Returning learners carry on where they stopped.
  openUnit(lesson().units.find((unit) => unit.id === saved.units[pack.code]) ?? lesson().units[0]);
  loadWords();
}

function openUnit(unit) {
  endQuiz();
  state.unit = unit;
  saved.units[state.pack.code] = unit.id;
  save();
  $("finished").hidden = true;
  showPath();
  setText("unit-note", unit.note ?? "");
  setText("tiles-title", `${unit.title} in ${state.pack.name}`);
  $("tiles").classList.toggle("words", unit.signs.some((s) => [...s.label].length > 3));
  $("tiles").classList.toggle("sentences", unit.signs.some(inParts));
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

/** The five steps from the alphabet to conversations, then the lessons of the open step. */
function showPath() {
  const { units } = lesson();
  $("path").replaceChildren(...levelsHere().map((level) => {
    const own = units.filter((unit) => unit.level === level.id);
    const total = own.reduce((sum, unit) => sum + unit.signs.length, 0);
    const done = own.reduce((sum, unit) => sum + learnedIn(unit), 0);
    const button = make("button", { type: "button", onclick: () => openUnit(own.find((unit) => learnedIn(unit) < unit.signs.length) ?? own[0]) },
      make("small", { textContent: level.stage }), make("strong", { textContent: level.title }), make("span", { textContent: done === total ? "Done" : `${done} of ${total}` }));
    button.setAttribute("aria-current", level.id === state.unit.level ? "step" : "false");
    button.style.setProperty("--done", done / total);
    return make("li", {}, button);
  }));
  $("units").replaceChildren(...units.filter((unit) => unit.level === state.unit.level).map((unit) => {
    const button = make("button", { type: "button", textContent: unit.title, onclick: () => openUnit(unit) });
    button.setAttribute("aria-pressed", unit === state.unit);
    if (learnedIn(unit) === unit.signs.length) button.append(make("i", { textContent: "✓", ariaLabel: "done" }));
    return button;
  }));
}

/** Points the way once everything in a lesson is learned. */
function showFinished() {
  const { units } = lesson();
  const next = units.slice(units.indexOf(state.unit) + 1).find((unit) => learnedIn(unit) < unit.signs.length) ?? units.find((unit) => learnedIn(unit) < unit.signs.length);
  const level = (unit) => LEVELS.find((l) => l.id === unit.level).title;
  $("finished").hidden = false;
  setText("finished-title", next ? `You finished ${state.unit.title}` : `You finished everything in ${state.pack.name}`);
  setText("finished-text", !next ? "Go over it with the quizzes, or try saying something of your own." : next.level === state.unit.level ? `Next: ${next.title}.` : `Next step: ${level(next)}, starting with ${next.title}.`);
  $("finished-next").textContent = next ? "Next lesson" : "Speak in sign";
  $("finished-next").onclick = () => {
    if (!next) { location.href = `speak.html#${state.pack.code}`; return; }
    openUnit(next);
    $("path").scrollIntoView({ block: "start" });
  };
}

function openSign(index) {
  endQuiz();
  const count = state.unit.signs.length;
  state.index = (index + count) % count;
  const item = sign();
  state.line = 0;
  setText("sign-label", item.label);
  setText("sign-meaning", item.meaning ?? "");
  setText("sign-how", item.kind === "text" ? "" : item.how ?? "");
  showScript(item);
  showCredit(item);
  showDemo(item);
  resetPractice();
  showProgress();
}

function showProgress() {
  const { signs } = state.unit;
  const learned = learnedIn(state.unit);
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
  showPath();
  if (on && learnedIn(state.unit) === state.unit.signs.length) showFinished();
  else $("finished").hidden = true;
}

/* ---------- Showing a sign ---------- */

const player = new FigurePlayer($("demo-canvas"));
const sentence = new SentencePlayer($("demo-canvas"));
const view = { slow: false, mirror: false, paused: false };
const playerFor = (item) => (inParts(item) ? sentence : player);

/** The signs on screen now: a sentence, or the current line of a conversation. */
const spoken = (item) => (item.kind === "talk" ? item.lines[state.line] : item);

/** Writes the signs of a sentence in order, and every line of a conversation. */
function showScript(item) {
  const own = inParts(item);
  $("gloss").hidden = !own;
  $("script").hidden = item.kind !== "talk";
  if (!own) return;
  $("gloss").replaceChildren(...spoken(item).tokens.map((token, i) => {
    const button = make("button", { type: "button", onclick: () => { view.paused = true; applyView(); sentence.jumpTo(i); } },
      make("strong", { textContent: token.letters ? [...token.gloss].join("-") : token.gloss }), make("small", { textContent: meaningOf(state.pack.code, token) }));
    if (token.face) button.dataset.face = token.face;
    return make("li", {}, button);
  }));
  if (item.kind !== "talk") return;
  $("script").replaceChildren(...item.lines.map((line, i) => {
    const button = make("button", { type: "button", onclick: () => openLine(i) }, make("i", { textContent: line.who }), make("span", { textContent: line.label }));
    button.setAttribute("aria-current", i === state.line);
    return button;
  }));
}

function openLine(index, { keepPlaying = false } = {}) {
  state.line = index;
  showScript(sign());
  showDemo(sign(), { keepPlaying });
  resetPractice();
}

/** The word being signed, written on the picture at the same moment. */
function caption(token, letter) {
  $("caption").hidden = !token;
  if (!token) return;
  const meaning = meaningOf(state.pack.code, token);
  const word = token.letters ? [...token.gloss].join("-") : token.gloss;
  $("caption").replaceChildren(make("strong", { textContent: letter ?? word }), ...(letter || meaning.toLowerCase() !== word.toLowerCase() ? [make("span", { textContent: letter ? `spelling ${word}` : meaning })] : []));
}

sentence.onpart = (index, letter) => {
  if (state.quiz) return;
  const { tokens } = spoken(sign());
  caption(tokens[index], letter);
  [...$("gloss").children].forEach((li, i) => li.classList.toggle("now", i === index));
};
// A conversation moves on by itself, one speaker after the other.
sentence.onend = () => {
  const item = sign();
  if (state.quiz || item.kind !== "talk") return true;
  openLine((state.line + 1) % item.lines.length, { keepPlaying: true });
  return false;
};

const link = (text, href) => make("a", { textContent: text, href, target: "_blank", rel: "noopener" });

function showCredit(item) {
  const el = $("sign-credit");
  if (item.kind === "text") {
    const source = lesson().textSource;
    el.replaceChildren("Written from ", link(source.label, source.url));
  } else if (item.kind === "motion") {
    el.replaceChildren(...creditOf([signFor(state.pack.code, item.motion).by]));
  } else if (inParts(item)) {
    const lines = item.kind === "talk" ? item.lines : [item];
    const used = lines.flatMap((line) => line.tokens).map((token) => (token.letters ? "letters" : signFor(state.pack.code, token.gloss)?.by));
    el.replaceChildren(...creditOf([...new Set(used)].filter(Boolean)));
    if (lesson().textSource) el.append(" Word order follows ", link(lesson().textSource.label, lesson().textSource.url), ".");
  } else {
    el.replaceChildren(item.kind === "image" ? "Picture by " : "Clip by ", `${item.by}, `, link(item.license, LICENSES[item.license]), ", ", link(item.src ? item.source : "Wikimedia Commons", sourcePage(item)), item.src ? ". Resized." : "");
  }
}

/** "Drawn from a real signer in A, and B." with a link and licence for each. */
function creditOf(names) {
  const out = ["Drawn from "];
  names.forEach((name, i) => {
    const { by, license, url } = SOURCES[name];
    if (i) out.push(i === names.length - 1 ? " and " : ", ");
    out.push(url ? link(by, url) : by);
    if (license) out.push(" (", link(license, LICENSES[license]), ")");
  });
  return [...out, "."];
}

let shown = 0;
async function showDemo(item, { quiz = false, keepPlaying = false } = {}) {
  const version = ++shown;
  const media = $("demo-media");
  const name = quiz ? "The sign to name" : `${item.label} in ${state.pack.name}`;
  const drawn = item.kind === "motion" || inParts(item);
  player.clear();
  sentence.stop();
  if (!inParts(item)) sentence.clear();
  media.className = "demo-media";
  media.replaceChildren();
  view.paused = keepPlaying ? false : stillness.matches;
  $("demo-canvas").hidden = !drawn;
  $("demo").classList.toggle("answering", item.kind === "talk" && item.lines[state.line].who === "B");
  caption(quiz || item.kind === "text" || inParts(item) ? null : { gloss: item.label, meaning: item.meaning });
  $("play").hidden = $("slow").hidden = !drawn && item.kind !== "video";
  $("mirror").hidden = item.kind === "text";

  if (item.kind === "text") {
    media.classList.add("text");
    media.append(make("p", { textContent: item.how }));
    if (item.example) media.append(make("strong", { textContent: item.example }));
  } else if (drawn) {
    $("demo-canvas").setAttribute("aria-label", name);
    try {
      const { code } = state.pack;
      const ready = inParts(item) ? await loadParts(code, spoken(item).tokens) : await loadSign(code, item.motion);
      if (version === shown) playerFor(item).show(ready, { play: !view.paused });
    } catch (error) {
      console.error(error);
      if (version === shown) showMissing("This sign could not be downloaded. Check your connection, then open it again.");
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
  for (const each of [player, sentence]) {
    each.speed = view.slow ? 0.45 : 0.9;
    each.mirror = view.mirror;
  }
  $("demo").classList.toggle("mirrored", view.mirror);
  const video = $("demo-media").querySelector("video");
  if (video) {
    video.playbackRate = view.slow ? 0.5 : 1;
    if (view.paused) video.pause();
    else video.play().catch(() => {});
  }
  const active = [sentence, player].find((each) => each.ready);
  if (!$("demo-canvas").hidden && active) {
    if (view.paused) active.stop();
    else active.play();
    active.draw();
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
const READ_AS = { MOTHER: ["MOM"], FATHER: ["DAD"], GOODBYE: ["BYE"], I: ["ME/MY"], ME: ["ME/MY"], MY: ["ME/MY", "ME"] };
const isLetter = (item) => state.unit.level === 1 || Boolean(item.spelling);
/** The ready-made word that a lesson teaches, if there is one. The letter I is not the word I. */
const wordFor = (item) => (isLetter(item) ? undefined : [item.label, ...(READ_AS[item.label] ?? [])].find((word) => BUILT_IN_WORDS[state.pack.code]?.includes(word)));
/** Letters drawn in the air. Some alphabets have none, and hold J and Z still. */
const drawnLetters = () => state.letters?.drawn ?? (state.pack.code === "ASL" ? MOVING_LETTERS : []);
/** True for a letter that the trained alphabet knows. Until it has downloaded, any letter may be one. */
const inAlphabet = (item) => {
  if (!isLetter(item) || !Object.hasOwn(LETTER_MODELS, state.pack.code) || state.lettersFailed) return false;
  return state.letters ? state.letters.labels.includes(item.label) || drawnLetters().includes(item.label) : /^\p{L}$/u.test(item.label);
};
const readsStroke = (item) => inAlphabet(item) && drawnLetters().includes(item.label);
const readsPose = (item) => Object.values(state.pack.staticSigns).includes(item.label) || (inAlphabet(item) && !readsStroke(item));
const readsWord = (item) => Boolean(wordFor(item));

/** What the camera looks for now: the sign itself, or the next sign or letter of a sentence. */
const goal = () => state.steps[state.step] ?? sign();

function stepsOf(item) {
  if (!inParts(item)) return [];
  return spoken(item).tokens.flatMap((token, part) => (token.letters
    ? token.letters.map((label) => ({ label, part, spelling: token.gloss }))
    : [{ label: token.gloss, part, meaning: meaningOf(state.pack.code, token) }]));
}

/** Empties everything the readers remember, before the next sign. */
function clearReaders() {
  for (const part of [resampler, gate, hold, words, strokes]) part.reset();
  recent.clear();
  $("hold").style.transform = "";
}

function resetPractice() {
  state.matched = false;
  state.steps = stepsOf(sign());
  state.step = 0;
  $("read").hidden = true;
  clearReaders();
  $("viewport").dataset.state = "";
  $("target").hidden = !state.camera;
  showGoal();
  showHint();
}

/** Names the sign to make next, above the signer, with its meaning. */
function showGoal() {
  const item = goal();
  const meaning = item.spelling ? `spelling ${item.spelling}` : item.meaning;
  $("target").replaceChildren(make("strong", { textContent: item.label }), ...(meaning && meaning.toLowerCase() !== item.label.toLowerCase() ? [make("small", { textContent: meaning })] : []));
  $("step-next").hidden = !state.steps.length || state.matched || !state.camera;
  $("learned").classList.toggle("solid", $("step-next").hidden && !saved.learned.has(keyOf(sign())));
  [...$("gloss").children].forEach((li, i) => li.classList.toggle("signed", state.camera && state.steps.length > 0 && (state.matched || i < state.steps[state.step].part)));
}

/** One sign of a sentence is done. The words read so far stay on screen. */
function nextStep() {
  if (!state.steps.length || state.matched) return;
  if (state.step + 1 >= state.steps.length) return match();
  state.step++;
  clearReaders();
  const done = state.steps.slice(0, state.step);
  $("read").hidden = false;
  setText("read", done.reduce((text, step, i) => text + (i && step.spelling && done[i - 1].part === step.part ? "" : " ") + step.label, "").trim());
  showGoal();
  showHint();
}

function showHint() {
  const item = goal();
  const checks = readsPose(item) || readsStroke(item) || readsWord(item);
  if (state.steps.length && !state.camera) return setText("feedback", "Start your webcam and sign the sentence one word at a time. SayLess ticks off the signs it can read.");
  if (state.steps.length && !checks) return setText("feedback", `SayLess cannot check ${item.label} yet. Sign it, then press Next word.`);
  if (!checks) setText("feedback", `SayLess cannot check ${item.label} yet. Compare yourself with the example, then mark it yourself.`);
  else if (!state.camera && inAlphabet(item) && !state.letters && state.pack.code !== "ASL") setText("feedback", `Start your webcam to try ${item.label}. SayLess checks the letters it knows.`);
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
  state.letters = null;
  state.lettersFailed = false;
  if (!state.camera) return;
  const { code } = state.pack;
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
    if (code === state.pack.code && readsWord(goal())) setText("feedback", `${error.message} Compare yourself with the example instead.`);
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
  const item = goal();
  if (!state.letters || !readsStroke(item) || state.matched || state.quiz) return;
  const found = strokes.push(frame, state.letters);
  if (found?.label === item.label) accept();
  else if (found) setText("feedback", `That looked like ${found.label}. Try ${item.label} again.`);
}

/** Runs 30 times a second and only looks for the sign being practised. */
async function check(vector, frame, place) {
  const item = goal();
  recent.push(vector, place);
  const moving = gate.push(motionEnergy(vector), frame.time);
  if (state.matched || state.quiz) return;

  if (readsPose(item)) {
    const reading = moving ? null : classifyStatic(frame.hands, vector.subarray(0, POSITION_VALUES), state.pack, poses, state.letters, frame.time);
    const right = reading?.label === item.label;
    const { progress, commit } = hold.push(right ? reading : null, THRESHOLD, frame.time);
    $("hold").style.transform = `scaleX(${progress})`;
    if (commit) return accept();
    if (!frame.hands.Left && !frame.hands.Right) showHint();
    else if (right) setText("feedback", reading.confidence >= THRESHOLD ? `That looks like ${item.label}. Hold it.` : `Close. Make ${item.label} a little clearer.`);
    else if (reading?.confidence >= THRESHOLD) setText("feedback", reading.label === state.steps[state.step - 1]?.label ? `Good. Now ${item.label}.` : `That looks like ${reading.label}. Try ${item.label} again.`);
  }
  if (readsWord(item) && moving && recent.full && models.canRead(state.pack.code) && models.seesEnough(state.pack.code, recent)) {
    const reading = await models.predict(state.pack.code, recent);
    if (!reading || item !== goal() || state.matched || state.quiz || !state.camera) return;
    const { commit } = words.push(reading.probabilities, reading.labels, THRESHOLD, frame.time);
    if (commit === wordFor(item)) accept();
    else if (commit) setText("feedback", `That looked like ${commit}. Watch ${item.label} again and copy the movement.`);
  }
}

/** The camera read the right sign. */
const accept = () => (state.steps.length ? nextStep() : match());

function match() {
  state.matched = true;
  $("viewport").dataset.state = "match";
  $("hold").style.transform = "scaleX(1)";
  const item = sign();
  if (state.steps.length) {
    const line = spoken(item);
    showGoal();
    $("target").replaceChildren(make("strong", { textContent: line.label }));
    $("read").hidden = false;
    setText("read", line.tokens.map((token) => token.gloss).join(" "));
    setText("feedback", `You signed: ${line.label}`);
    if (item.kind === "talk" && state.line < item.lines.length - 1) {
      // The conversation goes on by itself after a moment to read the line.
      const from = state.line;
      setTimeout(() => { if (item === sign() && state.line === from && state.matched) openLine(from + 1); }, NEXT_LINE_MS);
      return;
    }
  } else {
    setText("feedback", `Yes, that is ${item.label}${item.meaning ? `, "${item.meaning}"` : ""}. Go to the next sign when you are ready.`);
  }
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
const quizPool = () => state.unit.signs.filter((item) => item.kind !== "text" && item.kind !== "talk");

function startQuiz() {
  const questions = shuffle(quizPool()).slice(0, QUIZ_LENGTH);
  state.quiz = { questions, at: 0, right: 0 };
  $("sign-text").hidden = $("finished").hidden = true;
  $("quiz").hidden = false;
  $("practice").hidden = $("tiles-section").hidden = true;
  $("quiz-toggle").textContent = "End quiz";
  ask();
}

/** Every second sentence is given in English, and its signs have to be put in order. */
function askOrder(answer) {
  const { questions, at } = state.quiz;
  setText("quiz-title", `Put "${answer.label}" in sign order. ${at + 1} of ${questions.length}`);
  setText("quiz-result", "");
  const line = make("div", { className: "order-line", ariaLabel: "Your order" });
  const pool = make("div", { className: "order-pool", ariaLabel: "Signs to use" });
  const right = answer.tokens.map((token) => token.gloss);
  const finish = () => {
    const given = [...line.children].map((b) => b.textContent);
    const correct = given.join(" ") === right.join(" ");
    if (correct) state.quiz.right++;
    [...line.children].forEach((b, i) => { b.disabled = true; b.dataset.state = given[i] === right[i] ? "right" : "wrong"; });
    settle(correct ? "Right." : `Not quite. The order is ${right.join(" ")}.`);
    showDemo(answer, { quiz: true });
  };
  for (const gloss of mixed(right)) {
    const button = make("button", { type: "button", textContent: gloss, onclick: () => {
      (button.parentElement === pool ? line : pool).append(button);
      if (!pool.children.length) finish();
    } });
    pool.append(button);
  }
  $("choices").replaceChildren(line, pool);
  $("choices").classList.add("order");
  showDemo({ kind: "text", how: answer.label });
}

/** PLEASE can open or close a sentence, and the choices before WHICH can swap. */
const hasOneOrder = ({ tokens }) => tokens.length > 2 && !tokens.some((token) => ["PLEASE", "WHICH"].includes(token.gloss));

/** Shuffled, and never already in the right order. */
function mixed(list) {
  const out = shuffle(list);
  return out.join() === list.join() && new Set(list).size > 1 ? mixed(list) : out;
}

function ask() {
  const { questions, at } = state.quiz;
  const answer = questions[at];
  $("quiz-next").hidden = true;
  $("choices").classList.remove("order");
  if (answer.kind === "sentence" && at % 2 && hasOneOrder(answer)) return askOrder(answer);
  const others = shuffle(quizPool().filter((item) => item.label !== answer.label)).slice(0, 3);
  setText("quiz-title", `${inParts(answer) ? "What does this mean?" : "Which sign is this?"} ${at + 1} of ${questions.length}`);
  setText("quiz-result", "");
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
  settle(right ? "Right." : `Not quite. This is ${inParts(answer) ? `"${answer.label}"` : answer.label}.`);
}

function settle(message) {
  const { quiz } = state;
  setText("quiz-result", message);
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
$("step-next").addEventListener("click", nextStep);
addEventListener("resize", () => { player.draw(); sentence.draw(); });
addEventListener("hashchange", () => {
  const code = location.hash.slice(1).toUpperCase();
  if (LESSONS[code]) openLanguage(code);
});
openLanguage(LESSONS[location.hash.slice(1).toUpperCase()] ? location.hash.slice(1) : saved.code);
