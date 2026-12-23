// decoder.js
// Turns a noisy stream of guesses into single, deliberate tokens.

/** Averages the last few softmax outputs. */
export class ProbabilitySmoother {
  constructor(size = 5) {
    this.size = size;
    this.history = [];
  }

  push(probabilities) {
    this.history.push(probabilities);
    if (this.history.length > this.size) this.history.shift();
    const out = new Array(probabilities.length).fill(0);
    for (const row of this.history) row.forEach((v, i) => { out[i] += v / this.history.length; });
    return out;
  }

  get full() {
    return this.history.length === this.size;
  }

  clear() {
    this.history = [];
  }
}

/**
 * Commits a word when the smoothed confidence is high. The same word needs a long
 * pause before it counts again, but the next word of a sentence only a short one.
 */
export class DynamicDecoder {
  constructor({ cooldownMs = 1500, nextWordMs = 700, ignore = null } = {}) {
    this.cooldownMs = cooldownMs;
    this.nextWordMs = nextWordMs;
    this.ignore = ignore;
    this.smoother = new ProbabilitySmoother();
    this.last = null;
    this.readyAt = 0;
  }

  /** Returns { ranked, commit }. `commit` is a label or null. */
  push(probabilities, labels, threshold, time) {
    const smoothed = this.smoother.push(Array.from(probabilities));
    const ranked = labels.map((label, i) => ({ label, confidence: smoothed[i] }))
      .sort((a, b) => b.confidence - a.confidence);
    const [top] = ranked;
    const readyAt = top.label === this.last ? this.readyAt : this.readyAt - this.cooldownMs + this.nextWordMs;
    if (this.smoother.full && time >= readyAt && top.label !== this.ignore && top.confidence >= threshold) {
      this.last = top.label;
      this.readyAt = time + this.cooldownMs;
      this.smoother.clear();
      return { ranked, commit: top.label };
    }
    return { ranked, commit: null };
  }

  /** Reads no word at all for a full cooldown. */
  pause(time) {
    this.smoother.clear();
    this.last = null;
    this.readyAt = time + 2 * this.cooldownMs - this.nextWordMs;
  }

  cooldown(time) {
    return Math.max(0, Math.min(1, (this.readyAt - time) / this.cooldownMs));
  }

  reset() {
    this.smoother.clear();
    this.last = null;
    this.readyAt = 0;
  }
}

/** Commits a pose once it has been held steady. It must be released to repeat. */
export class HoldDecoder {
  constructor({ holdMs = 800, graceMs = 160, slack = 0.25 } = {}) {
    this.holdMs = holdMs;
    this.slack = slack;
    this.graceMs = graceMs;
    this.reset();
  }

  /** `reading` is { label, confidence } or null. Returns { progress, commit }. */
  push(reading, threshold, time) {
    // A hold has to start clearly. Tracking noise after that does not restart it.
    const needed = reading && reading.label === this.label ? threshold - this.slack : threshold;
    const label = reading && reading.confidence >= needed ? reading.label : null;
    if (label && label === this.label) {
      this.seenAt = time;
    } else if (this.label && time - this.seenAt <= this.graceMs) {
      // A dropped frame or a brief misread does not restart the hold.
    } else {
      this.label = label;
      this.since = time;
      this.seenAt = time;
      this.done = false;
    }
    if (!this.label) return { progress: 0, commit: null };
    const progress = Math.min(1, (time - this.since) / this.holdMs);
    if (progress >= 1 && !this.done) {
      this.done = true;
      return { progress, commit: this.label };
    }
    return { progress, commit: null };
  }

  reset() {
    this.label = null;
    this.since = 0;
    this.seenAt = 0;
    this.done = false;
  }
}

/** Chooses static or dynamic from motion, with hysteresis so it does not flicker. */
export class MotionGate {
  constructor({ on = 0.06, off = 0.03, settleMs = 350 } = {}) {
    Object.assign(this, { on, off, settleMs });
    this.reset();
  }

  push(energy, time) {
    this.level += (energy - this.level) * 0.35;
    if (this.level > this.on) {
      this.moving = true;
      this.lastMotion = time;
    } else if (this.level > this.off && this.moving) {
      this.lastMotion = time;
    } else if (time - this.lastMotion > this.settleMs) {
      this.moving = false;
    }
    return this.moving;
  }

  reset() {
    this.level = 0;
    this.moving = false;
    this.lastMotion = -Infinity;
  }
}
