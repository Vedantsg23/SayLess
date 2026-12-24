// studio-lessons.js
// The Studio's Learn tab: every lesson from the first letter to conversations next
// to the large camera picture, which checks each sign as it is made.

import { FigurePlayer, SentencePlayer } from "./lesson-player.js";
import { LESSONS, LEVELS, mediaUrl } from "./lessons.js";
import { Practice, stepFor, stepsOf } from "./practice.js";
import { isLearned, learnedIn, save, saved, setLearned } from "./progress.js";
import { loadParts, loadSign, meaningOf } from "./signs.js";

const $ = (id) => document.getElementById(id);
const make = (tag, props = {}, ...children) => {
  const el = Object.assign(document.createElement(tag), props);
  el.append(...children);
  return el;
};
const stillness = matchMedia("(prefers-reduced-motion: reduce)");
const inParts = (item) => item.kind === "sentence" || item.kind === "talk";
const NEXT_MS = 1600;

export class StudioLessons {
  /** `watching()` tells whether a camera is on. `onmatch(text)` runs when a sign counted. */
  constructor(models, { watching, onmatch }) {
    this.watching = watching;
    this.onmatch = onmatch;
    this.active = false;
    this.pack = null;
    this.units = [];
    this.shown = 0;
    this.slow = false;
    this.paused = stillness.matches;
    this.flow = false;
    this.practice = new Practice(models, {
      onchange: () => this.show(),
      onstep: (step) => this.onmatch(step),
      ondone: () => this.finish()
    });
    this.player = new FigurePlayer($("lesson-figure"));
    this.sentence = new SentencePlayer($("lesson-figure"));
    this.sentence.onpart = (index, letter) => {
      const token = this.line.tokens[index];
      this.caption(letter ?? token.gloss, letter ? `spelling ${token.gloss}` : meaningOf(this.pack.code, token));
      [...$("lesson-gloss").children].forEach((li, i) => li.classList.toggle("now", i === index));
    };
    $("lesson-unit").addEventListener("change", (e) => this.openUnit(this.units.find((unit) => unit.id === e.target.value)));
    $("lesson-previous").addEventListener("click", () => this.openItem(this.index - 1));
    $("lesson-next").addEventListener("click", () => this.openItem(this.index + 1));
    $("lesson-skip").addEventListener("click", () => this.practice.next());
    $("lesson-flow").addEventListener("click", () => this.start(true));
    $("lesson-learned").addEventListener("click", () => this.mark(!isLearned(this.pack.code, this.unit, this.item)));
    $("lesson-play").addEventListener("click", () => { this.paused = !this.paused; this.applyView(); });
    $("lesson-slow").addEventListener("click", () => { this.slow = !this.slow; this.applyView(); });
    addEventListener("resize", () => { if (this.active) this.figure?.draw(); });
  }

  get item() {
    return this.unit.signs[this.index];
  }

  /** The sentence on screen: the item itself, or the current line of a conversation. */
  get line() {
    return this.item.kind === "talk" ? this.item.lines[this.lineIndex] : this.item;
  }

  /** The player that draws the current item, if it is drawn. */
  get figure() {
    return inParts(this.item) ? this.sentence : this.item.kind === "motion" ? this.player : null;
  }

  setPack(pack) {
    clearTimeout(this.timer);
    this.pack = pack;
    this.units = LESSONS[pack.code]?.units ?? [];
    this.practice.setPack(pack);
    $("lessons").hidden = !this.units.length;
    $("no-lessons").hidden = this.units.length > 0;
    this.unit = null;
    if (this.active) this.open();
  }

  /** Starts or stops the lessons, when their tab is opened or left. */
  setActive(on) {
    this.active = on;
    clearTimeout(this.timer);
    if (on) this.open();
    else {
      this.player.stop();
      this.sentence.stop();
      $("lesson-target").hidden = true;
    }
  }

  open() {
    if (!this.units.length) {
      $("lesson-target").hidden = true;
      return;
    }
    if (!this.unit) return this.openUnit(this.units.find((unit) => unit.id === saved.units[this.pack.code]) ?? this.units[0]);
    this.openItem(this.index);
  }

  /** The camera was started or stopped. */
  cameraChanged() {
    if (!this.active || !this.unit) return;
    this.start();
  }

  openUnit(unit) {
    this.unit = unit;
    saved.units[this.pack.code] = unit.id;
    save();
    const first = unit.signs.findIndex((item) => !isLearned(this.pack.code, unit, item));
    this.openItem(Math.max(0, first));
  }

  showPath() {
    const { code } = this.pack;
    const levels = LEVELS.filter((level) => this.units.some((unit) => unit.level === level.id));
    $("lesson-levels").replaceChildren(...levels.map((level) => {
      const own = this.units.filter((unit) => unit.level === level.id);
      const total = own.reduce((sum, unit) => sum + unit.signs.length, 0);
      const done = own.reduce((sum, unit) => sum + learnedIn(code, unit), 0);
      const button = make("button", { type: "button", textContent: level.title, title: `${done} of ${total} learned`, onclick: () => this.openUnit(own.find((unit) => learnedIn(code, unit) < unit.signs.length) ?? own[0]) });
      button.setAttribute("aria-current", level.id === this.unit.level ? "step" : "false");
      button.style.setProperty("--done", done / total);
      return make("li", {}, button);
    }));
    $("lesson-unit").replaceChildren(...this.units.filter((unit) => unit.level === this.unit.level).map((unit) => make("option", { value: unit.id, textContent: `${unit.title} (${learnedIn(code, unit)} of ${unit.signs.length})` })));
    $("lesson-unit").value = this.unit.id;
    const learned = isLearned(code, this.unit, this.item);
    $("lesson-learned").textContent = learned ? "✓ Learned" : "I've got it";
    $("lesson-learned").setAttribute("aria-pressed", learned);
  }

  mark(on = true) {
    setLearned(this.pack.code, this.unit, this.item, on);
    this.showPath();
  }

  /** Opens a sign of the lesson. Going past the last one opens the next lesson. */
  openItem(index) {
    const { units, unit } = this;
    if (index >= unit.signs.length && unit !== units.at(-1)) return this.openUnit(units[units.indexOf(unit) + 1]);
    this.index = (index + unit.signs.length) % unit.signs.length;
    this.lineIndex = 0;
    this.showPath();
    this.openLine();
  }

  openLine() {
    clearTimeout(this.timer);
    const { item, line } = this;
    $("lesson-title").textContent = line.label;
    $("lesson-meaning").textContent = [item.kind === "talk" ? `${item.label}, line ${this.lineIndex + 1} of ${item.lines.length}` : item.meaning, item.kind === "text" ? "" : line.how].filter(Boolean).join(". ");
    $("lesson-gloss").hidden = !inParts(item);
    $("lesson-gloss").replaceChildren(...(inParts(item) ? line.tokens.map((token) => make("li", {}, make("strong", { textContent: token.letters ? token.letters.join("-") : token.gloss }), make("small", { textContent: meaningOf(this.pack.code, token) }))) : []));
    this.showExample();
    this.start();
  }

  start(flow = false) {
    this.flow = flow;
    const { item } = this;
    const readOnly = item.kind === "text" && this.unit.level !== 1;
    this.practice.start(readOnly ? [] : inParts(item) ? stepsOf(this.pack.code, this.line.tokens) : [stepFor(item, this.unit.level)]);
    if (this.watching() && !this.practice.checker.letters) this.load();
  }

  load() {
    this.practice.load(null);
  }

  caption(word, meaning = "") {
    $("lesson-caption").replaceChildren(make("strong", { textContent: word }), ...(meaning && meaning.toLowerCase() !== word.toLowerCase() ? [make("span", { textContent: meaning })] : []));
  }

  async showExample() {
    const { item, pack: { code } } = this;
    const version = ++this.shown;
    const media = $("lesson-media");
    this.player.clear();
    this.sentence.clear();
    media.replaceChildren();
    $("lesson-figure").hidden = !this.figure;
    $("lesson-play").hidden = $("lesson-slow").hidden = !this.figure && item.kind !== "video";
    $("lesson-caption").replaceChildren();
    const failed = () => { if (version === this.shown) media.replaceChildren(make("p", { textContent: "This example could not be loaded. Check your connection, then open it again." })); };
    if (item.kind === "text") media.append(make("p", { textContent: [item.how, item.example].filter(Boolean).join(" ") }));
    else if (item.kind === "image") media.append(make("img", { src: mediaUrl(item, 500), alt: `${item.label} in ${this.pack.name}`, onerror: failed }));
    else if (item.kind === "video") {
      const video = make("video", { src: mediaUrl(item), muted: true, loop: true, playsInline: true, onerror: failed, onloadeddata: () => this.applyView() });
      video.setAttribute("aria-label", `${item.label} in ${this.pack.name}`);
      media.append(video);
    } else {
      $("lesson-figure").setAttribute("aria-label", `${this.line.label} in ${this.pack.name}`);
      try {
        const ready = inParts(item) ? await loadParts(code, this.line.tokens) : await loadSign(code, item.motion);
        if (version !== this.shown || !this.active) return;
        this.figure.show(ready, { play: !this.paused });
        if (!inParts(item)) this.caption(item.label, item.meaning);
        this.show();
      } catch (error) {
        console.error(error);
        return failed();
      }
    }
    this.applyView();
  }

  applyView() {
    const { figure } = this;
    if (figure) {
      figure.speed = this.slow ? 0.45 : 0.9;
      if (this.paused) figure.stop();
      else figure.play();
      figure.draw();
    }
    const video = $("lesson-media").querySelector("video");
    if (video) {
      video.playbackRate = this.slow ? 0.5 : 1;
      if (this.paused) video.pause();
      else video.play().catch(() => {});
    }
    $("lesson-play").textContent = this.paused ? "Play" : "Pause";
    $("lesson-slow").setAttribute("aria-pressed", this.slow);
  }

  /** Shows the sign to make on the camera picture, and the advice beside it. */
  show() {
    if (!this.active || !this.unit) return;
    const { practice, item } = this;
    const { goal, done, steps } = practice;
    const several = inParts(item);
    const on = this.watching() && steps.length > 0;
    const shown = goal ?? { label: this.line.label, meaning: several ? "" : item.meaning };
    $("lesson-target").hidden = !on;
    $("lesson-target").dataset.done = done;
    $("lesson-target").replaceChildren(make("strong", { textContent: shown.label }),
      ...(shown.meaning && shown.meaning.toLowerCase() !== shown.label.toLowerCase() ? [make("span", { textContent: shown.meaning })] : []),
      ...(several && !done && practice.said ? [make("small", { textContent: `So far: ${practice.said}` })] : []));
    $("lesson-skip").hidden = !on || !several || done;
    $("lesson-flow").hidden = !on || !several || !done;
    [...$("lesson-gloss").children].forEach((li, i) => {
      li.classList.toggle("signed", on && (done || i < goal.part));
      li.classList.toggle("next", on && !done && i === goal.part);
    });
    // The figure repeats the sign to copy, so there is time to compare.
    if (several) this.sentence.focus(on && goal && !this.flow ? goal.part : null);
    if (done) return;
    $("lesson-feedback").textContent = !steps.length ? "Read this one, then go to the next."
      : on ? practice.problem || practice.message
        : several ? "Start your webcam and sign the sentence one sign at a time. Each one is checked." : "Start your webcam and copy the example.";
  }

  finish() {
    const { item } = this;
    const { signs } = this.unit;
    const lineLeft = item.kind === "talk" && this.lineIndex < item.lines.length - 1;
    $("lesson-feedback").textContent = inParts(item) ? `You signed: ${this.line.label}` : `Yes, that is ${item.label}${item.meaning ? `, "${item.meaning}"` : ""}.`;
    if (!lineLeft) this.mark();
    // Single signs and conversations go on by themselves. After a sentence there is the choice to sign it in one go.
    if (item.kind === "sentence" || (!lineLeft && this.index === signs.length - 1)) return;
    this.timer = setTimeout(() => {
      if (!this.active) return;
      if (!lineLeft) return this.openItem(this.index + 1);
      this.lineIndex++;
      this.openLine();
    }, NEXT_MS);
  }

  push(frame, light) {
    this.practice.push(frame, light);
  }
}
