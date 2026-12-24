// speak.js
// The Speak page: type or say a sentence and watch it signed, with the meaning of
// each sign written on the picture. Then sign it to the webcam, first sign by sign
// and then in one go, and every sign is checked.

import { MAX_TEXT, writeGloss } from "./gloss-writer.js";
import { BUILT_IN_PACKS } from "./language-packs.js";
import { SentencePlayer } from "./lesson-player.js";
import { LICENSES } from "./lessons.js";
import { SignModels } from "./lstm-model.js";
import { Mirror } from "./mirror.js";
import { Practice, stepsOf } from "./practice.js";
import { creditsFor, loadParts, meaningOf, SIGNED } from "./signs.js";
import "./studio-window.js";

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const stillness = matchMedia("(prefers-reduced-motion: reduce)");

const SAMPLES = {
  ASL: ["Where is the bathroom?", "My name is Anna.", "I am learning sign language.", "Do you want coffee?", "I don't like milk.", "Tomorrow we are going to school.", "I will help you."],
  ISL: ["Today is hot.", "She is a doctor.", "My brother is happy.", "Good morning, teacher.", "Is he a student?", "The house is big."]
};
const NAMES = { ASL: "American (ASL)", ISL: "Indian (ISL)" };

const player = new SentencePlayer($("figure"));
const view = { slow: false, mirror: false, paused: false };
/** What is on screen: the written sentences, and the place of each playable sign in them. */
const state = { code: "ASL", sentences: [], playable: [], chips: [], flow: false };

/* ---------- From text to signs ---------- */

let shown = 0;
async function speak(text, { announce = true } = {}) {
  const typed = text.trim().slice(0, MAX_TEXT);
  const version = ++shown;
  if (!typed) {
    setStatus("Type a sentence first.");
    $("text").focus();
    return;
  }
  const sentences = writeGloss(typed, state.code);
  if (!sentences.length) {
    setStatus("There is nothing to sign in that. Try a sentence with words.");
    return;
  }
  state.sentences = sentences;
  // A pause between two sentences keeps them apart.
  state.playable = sentences.flatMap((sentence, s) => sentence.tokens.map((token, t) => ({ token, s, t, gap: s && !t ? 14 : 0 }))).filter(({ token }) => !token.missing);
  history.replaceState(null, "", address(typed));
  player.clear();
  render();
  startPractice();
  setStatus("");
  $("spoken").hidden = false;
  view.paused = stillness.matches;
  try {
    const parts = await loadParts(state.code, state.playable.map((p) => p.token));
    if (version !== shown) return;
    parts.forEach((part, i) => { part.gap = state.playable[i].gap; });
    if (!parts.length) {
      player.clear();
      showCaption(null);
    } else {
      player.show(parts, { play: !view.paused });
    }
    applyView();
    showPractice();
    if (announce) $("spoken").scrollIntoView({ block: "nearest", behavior: stillness.matches ? "auto" : "smooth" });
  } catch (error) {
    if (version !== shown) return;
    console.error(error);
    player.clear();
    setStatus("The signs could not be downloaded. Check your connection, then try again.");
  }
}

const address = (text) => `#${state.code}/${encodeURIComponent(text)}`;
const setStatus = (text) => { $("say-status").textContent = text; };

function render() {
  state.chips = [];
  $("sentences").replaceChildren(...state.sentences.map((sentence, s) => {
    const chips = sentence.tokens.map((token, t) => {
      const index = state.playable.findIndex((p) => p.s === s && p.t === t);
      const word = token.letters ? [...token.letters].join("-") : token.gloss;
      const button = make("button", { type: "button", disabled: index < 0, title: index < 0 ? "No sign yet" : "Watch this sign", onclick: () => { view.paused = true; applyView(); player.jumpTo(index); } },
        make("strong", { textContent: word }), make("small", { textContent: token.missing ? "no sign yet" : meaningOf(state.code, token) }));
      if (token.face) button.dataset.face = token.face;
      const li = make("li", {}, button);
      if (index >= 0) state.chips[index] = li;
      return li;
    });
    return make("div", { className: "spoken-sentence" },
      make("h2", { textContent: sentence.english }),
      make("ol", { className: "gloss", ariaLabel: "Signs in order" }, ...chips),
      make("ul", { className: "rules" }, ...sentence.notes.map((note) => make("li", { textContent: note }))));
  }));
  const tokens = state.sentences.flatMap((s) => s.tokens);
  const names = (list) => [...new Set(list.map((t) => t.gloss))].join(", ");
  const spelled = tokens.filter((t) => t.letters);
  const missing = tokens.filter((t) => t.missing);
  $("left-out").replaceChildren(
    ...(spelled.length ? [make("li", { textContent: `Spelled with the alphabet, because there is no recorded sign here: ${names(spelled)}. Names are always spelled.` })] : []),
    ...(missing.length ? [make("li", { textContent: `Not signed, because no recording was found: ${names(missing)}.` })] : [])
  );
  $("figure").setAttribute("aria-label", `A drawn signer signs: ${tokens.filter((t) => !t.missing).map((t) => t.gloss).join(" ") || "nothing"}`);
  const credits = creditsFor(state.code, tokens);
  $("credit").replaceChildren(...(credits.length ? ["Drawn from ", ...credits.flatMap(({ by, url, license }, i) => [
    ...(i ? [i === credits.length - 1 ? " and " : ", "] : []),
    url ? make("a", { href: url, textContent: by, target: "_blank", rel: "noopener" }) : by,
    ...(license ? [" (", make("a", { href: LICENSES[license], textContent: license, target: "_blank", rel: "noopener" }), ")"] : [])
  ]), "."] : []));
}

/* ---------- The figure ---------- */

/** The meaning, unless it only repeats the name of the sign. */
const note = (text, word) => (text.toLowerCase() === word.toLowerCase() ? [] : [make("span", { textContent: text })]);

function showCaption(token, letter) {
  $("caption").hidden = !token;
  if (!token) return;
  const word = token.letters ? token.letters.join("-") : token.gloss;
  $("caption").replaceChildren(make("strong", { textContent: letter ?? word }), ...note(letter ? `spelling ${word}` : meaningOf(state.code, token), word));
}

player.onpart = (index, letter) => {
  showCaption(state.playable[index].token, letter);
  state.chips.forEach((li, i) => li.classList.toggle("now", i === index));
};

function applyView() {
  player.speed = view.slow ? 0.45 : 0.9;
  player.mirror = view.mirror;
  if (view.paused) player.stop();
  else player.play();
  player.draw();
  $("play").textContent = view.paused ? "Play" : "Pause";
  for (const id of ["slow", "mirror"]) $(id).setAttribute("aria-pressed", view[id]);
}

$("play").addEventListener("click", () => { view.paused = !view.paused; applyView(); });
for (const id of ["slow", "mirror"]) $(id).addEventListener("click", () => { view[id] = !view[id]; applyView(); });
addEventListener("resize", () => player.draw());

/* ---------- Your turn ---------- */

const practice = new Practice(new SignModels(), { onchange: showPractice, ondone: finishPractice });
const mirror = new Mirror({
  onframe: (frame, light) => {
    practice.push(frame, light);
    $("hold").style.transform = `scaleX(${practice.done ? 1 : practice.progress})`;
  },
  onchange: (on) => {
    startPractice();
    if (on) practice.load(mirror.tracker);
  }
});

/** Everything typed, as English. */
const english = () => state.sentences.map((s) => s.english).join(" ");

function startPractice({ flow = false } = {}) {
  state.flow = flow;
  practice.start(stepsOf(state.code, state.playable.map((p) => p.token)));
}

function showPractice() {
  const { goal, done, steps } = practice;
  const on = mirror.on && steps.length > 0;
  $("target").hidden = !on;
  $("target").replaceChildren(make("strong", { textContent: goal ? goal.label : english() }), ...(goal ? note(goal.meaning, goal.label).map((el) => make("small", { textContent: el.textContent })) : []));
  $("viewport").dataset.state = on && done ? "match" : "";
  $("read").hidden = !on || !practice.said;
  $("read").textContent = practice.said;
  $("step-next").hidden = !on || done;
  $("step-restart").hidden = !on || (!done && !practice.step);
  $("step-again").hidden = !on || !done;
  $("step-again").textContent = state.flow ? "Once more" : "Sign it all in one go";
  $("hear").hidden = !on || !done || !window.speechSynthesis;
  const stage = !on ? 0 : state.flow ? 2 : 1;
  [...$("stages").children].forEach((li, i) => {
    li.dataset.done = i < stage || (on && done && i === stage);
    li.setAttribute("aria-current", i === stage ? "step" : "false");
  });
  state.chips.forEach((li, i) => {
    li.classList.toggle("signed", on && (done || i < goal.part));
    li.classList.toggle("next", on && !done && i === goal.part);
  });
  // The figure repeats the sign to copy, so there is time to compare.
  player.focus(on && goal && !state.flow ? goal.part : null);
  if (done) return;
  $("feedback").textContent = !steps.length ? "There is no recorded sign in this sentence to practise."
    : on ? practice.problem || practice.message
      : "Watch the sentence a few times. When you are ready, start your webcam and sign it one sign at a time.";
}

function finishPractice() {
  $("hold").style.transform = "scaleX(1)";
  $("feedback").textContent = state.flow ? `You said it in one go: ${english()}` : `You signed every part: ${english()} Now sign it all in one go, without stopping.`;
}

$("step-next").addEventListener("click", () => practice.next());
$("step-restart").addEventListener("click", () => startPractice());
$("step-again").addEventListener("click", () => startPractice({ flow: true }));
$("hear").addEventListener("click", () => {
  const voice = new SpeechSynthesisUtterance(english());
  voice.lang = "en-US";
  speechSynthesis.cancel();
  speechSynthesis.speak(voice);
});

/* ---------- Controls ---------- */

function openLanguage(code) {
  if (code !== practice.pack?.code) {
    practice.setPack(BUILT_IN_PACKS.find((pack) => pack.code === code));
    if (mirror.on) practice.load(mirror.tracker);
  }
  state.code = code;
  $("languages").replaceChildren(...SIGNED.map((each) => {
    const button = make("button", { type: "button", textContent: NAMES[each], onclick: () => {
      if (each === state.code) return;
      openLanguage(each);
      speak($("text").value = SAMPLES[each][0], { announce: false });
    } });
    button.setAttribute("aria-pressed", each === code);
    return button;
  }));
  $("samples").replaceChildren(...SAMPLES[code].map((text) => make("button", { type: "button", textContent: text, onclick: () => { $("text").value = text; speak(text); } })));
  for (const a of document.querySelectorAll("[data-learn]")) a.setAttribute("href", `learn.html#${code}`);
  for (const a of document.querySelectorAll("[data-studio]")) a.setAttribute("href", `studio.html#pack=${code}`);
}

$("say").addEventListener("submit", (e) => {
  e.preventDefault();
  speak($("text").value);
});
// Enter signs the sentence. Shift and Enter starts a new line.
$("text").addEventListener("keydown", (e) => {
  if (e.key !== "Enter" || e.shiftKey || e.isComposing) return;
  e.preventDefault();
  $("say").requestSubmit();
});

$("share").addEventListener("click", async () => {
  try {
    await navigator.clipboard.writeText(location.href);
    $("share").textContent = "Copied";
  } catch {
    $("share").textContent = "Copy it from the address bar";
  }
  setTimeout(() => { $("share").textContent = "Copy link"; }, 2000);
});

/* ---------- Microphone, where the browser can write down speech ---------- */

const Recognition = window.SpeechRecognition ?? window.webkitSpeechRecognition;
if (Recognition) {
  const button = $("listen");
  const ears = new Recognition();
  ears.lang = "en-US";
  ears.interimResults = true;
  let on = false;
  const problems = { "not-allowed": "The microphone is blocked. Allow it in your browser, or type instead.", "no-speech": "Nothing was heard. Try again.", network: "Speech needs an internet connection. You can type instead.", "audio-capture": "No microphone was found. You can type instead." };
  button.hidden = false;
  button.addEventListener("click", () => {
    if (on) return ears.stop();
    try { ears.start(); } catch { /* already starting */ }
  });
  ears.onstart = () => {
    on = true;
    button.setAttribute("aria-pressed", "true");
    button.textContent = "Stop";
    setStatus("Listening. Your browser may send the sound to its own speech service.");
  };
  ears.onresult = (e) => {
    const heard = [...e.results].map((r) => r[0].transcript).join(" ").trim();
    $("text").value = heard.slice(0, MAX_TEXT);
    if (e.results[e.results.length - 1].isFinal) speak($("text").value);
  };
  ears.onerror = (e) => { if (e.error !== "aborted") setStatus(problems[e.error] ?? "That did not work. You can type instead."); };
  ears.onend = () => {
    on = false;
    button.setAttribute("aria-pressed", "false");
    button.textContent = "Use microphone";
    if ($("say-status").textContent.startsWith("Listening")) setStatus("");
  };
}

/* ---------- Start: a shared sentence, or the first sample ---------- */

function readAddress() {
  const [code, ...rest] = location.hash.slice(1).split("/");
  let text = "";
  try { text = decodeURIComponent(rest.join("/")); } catch { /* a broken link starts with the sample */ }
  openLanguage(SIGNED.includes(code.toUpperCase()) ? code.toUpperCase() : "ASL");
  $("text").value = text.slice(0, MAX_TEXT);
  return text.trim() || SAMPLES[state.code][0];
}
speak(readAddress(), { announce: false });
addEventListener("hashchange", () => speak(readAddress()));
