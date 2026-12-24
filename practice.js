// practice.js
// Practising one sign or a whole sentence in front of the camera: which sign comes
// next, what to tell the signer, and what they have said so far. It knows nothing
// about the page, so Learn, Speak and the Studio share it.

import { CameraCoach, isRough, SignChecker, waysToCheck } from "./checker.js";
import { loadLetters } from "./letter-model.js";
import { BUILT_IN_WORDS } from "./lstm-model.js";
import { meaningOf } from "./signs.js";

/** The signs of a sentence one by one. Spelled words become a step for each letter. */
export const stepsOf = (code, tokens) => tokens.flatMap((token, part) => (token.letters
  ? token.letters.map((label) => ({ label, part, spelling: token.gloss, meaning: `spelling ${token.gloss}` }))
  : [{ label: token.gloss, part, kind: "motion", meaning: meaningOf(code, token) }]));

/** One sign of a lesson as the only step. */
export const stepFor = (item, level) => ({ label: item.label, part: 0, kind: item.kind, how: item.how, meaning: item.meaning, letter: level === 1 && item.kind !== "motion" });

/** What to do for a step, before any attempt. */
export function instruction(pack, step, options) {
  const way = waysToCheck(pack, step, options);
  if (way === "stroke") return `Draw ${step.label} in the air with your whole hand in view.`;
  if (way === "pose") return `Hold ${step.label} still in front of the camera.`;
  if (!way) return `Copy ${step.label} from the example. SayLess cannot check this one, so go on when it matches.`;
  return `Sign ${step.label} with the whole movement in view.${isRough(pack, step) ? " This one is only compared with the figure, so the check is rough." : ""}`;
}

/** Tips about the camera stay a while, or they would flicker. */
const TIP_MS = 2500;
const HINT_MS = 3500;

export class Practice {
  /**
   * `onchange()` runs whenever something to show has changed. `onstep(step, rough)` runs
   * when a sign counted, and `ondone()` after the last one.
   */
  constructor(models, { onchange, onstep = () => {}, ondone = () => {} }) {
    Object.assign(this, { models, onchange, onstep, ondone });
    this.coach = new CameraCoach();
    this.checker = new SignChecker(models, {
      onaccept: (step, rough) => this.next(step, rough),
      onhint: (text) => this.tell(text, HINT_MS),
      onprogress: (value) => { this.progress = value; }
    });
    this.pack = null;
    this.steps = [];
    this.step = 0;
    this.progress = 0;
    this.message = "";
    this.problem = "";
    this.tip = null;
  }

  /** The step to sign now, or undefined when everything is done. */
  get goal() {
    return this.steps[this.step];
  }

  get done() {
    return this.steps.length > 0 && this.step >= this.steps.length;
  }

  /** Whether the camera decides about the current step. */
  get checks() {
    return Boolean(this.goal && waysToCheck(this.pack, this.goal, this.checker));
  }

  setPack(pack) {
    this.pack = pack;
    this.checker.setPack(pack);
    this.steps = [];
    this.problem = "";
  }

  start(steps) {
    this.steps = steps;
    this.step = 0;
    this.begin();
  }

  begin(praise = "") {
    this.tip = null;
    this.progress = 0;
    this.praise = praise;
    this.checker.expect(this.goal ?? null);
    this.message = this.goal ? [praise, instruction(this.pack, this.goal, this.checker)].filter(Boolean).join(" ") : "";
    this.hintUntil = 0;
    this.onchange();
  }

  tell(text, ms) {
    this.hintUntil = (this.now ?? 0) + ms;
    if (this.message === text) return;
    this.message = text;
    this.onchange();
  }

  /** Moves on, because the sign counted or because the signer says so. */
  next(step = null, rough = false) {
    if (!this.goal) return;
    const signed = this.goal;
    this.step++;
    if (step) this.onstep(signed, rough);
    const meaning = signed.meaning && !signed.spelling && signed.meaning.toLowerCase() !== signed.label.toLowerCase() ? `, "${signed.meaning}"` : "";
    this.begin(!step ? "" : rough ? `That looks like ${signed.label}${meaning}.` : `Yes, ${signed.label}${meaning}.`);
    if (!this.goal) this.ondone();
  }

  /** Takes every tracked camera frame. `light` is the brightness of the picture, if it was measured. */
  push(frame, light) {
    this.now = frame.time;
    if (light !== undefined) this.coach.light = light;
    if (!this.goal) return;
    const tip = this.coach.push(frame);
    const seen = Boolean(frame.hands.Left || frame.hands.Right);
    if (tip && !(this.hintUntil > frame.time)) {
      this.tip = { text: tip, seen, until: frame.time + TIP_MS };
      this.show(tip);
    } else if (this.tip && (frame.time > this.tip.until || (seen && !this.tip.seen))) {
      this.tip = null;
      this.show(instruction(this.pack, this.goal, this.checker));
    }
    this.checker.push(frame);
  }

  show(text) {
    if (this.message === text) return;
    this.message = text;
    this.onchange();
  }

  /** Downloads what checking this language needs. `tracker` also learns to find the face. */
  async load(tracker) {
    const { pack } = this;
    const { code } = pack;
    const current = () => this.pack === pack;
    try {
      const letters = await loadLetters(code);
      if (!current()) return;
      this.checker.letters = letters;
    } catch (error) {
      // The easier letters are still checked by the handshape rules.
      console.error(error);
      if (!current()) return;
      this.checker.lettersFailed = true;
      if (this.goal) this.begin();
    }
    if (!BUILT_IN_WORDS[code]) return;
    tracker?.loadFaceFinder().catch((error) => console.warn("Words are checked without the face:", error));
    try {
      await this.models.loadBuiltIn(code);
    } catch (error) {
      console.error(error);
      if (current()) {
        this.problem = `${error.message} Compare yourself with the example instead.`;
        this.onchange();
      }
    }
  }

  /** What was signed so far, with spelled letters joined up. */
  get said() {
    return this.steps.slice(0, this.step).reduce((text, step, i, all) => text + (i && step.spelling && all[i - 1].part === step.part ? "" : " ") + step.label, "").trim();
  }
}
