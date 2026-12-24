// lstm-model.js
// Per-language sequence classifier: 30 frames in, one probability per word out.
// Trained, stored and run entirely in the browser with TensorFlow.js.

import { FRAME_VALUES, MANUAL_VALUES, POSITION_VALUES, WINDOW_FRAMES, motionEnergy } from "./features.js";
import { fromBase64, fromHalfBase64 } from "./storage.js";
import { signingCoverage, twoHandInput, WORD_COVERAGE, WORD_VALUES, wordInput } from "./word-input.js";

const TFJS_URL = "https://cdn.jsdelivr.net/npm/@tensorflow/tfjs@4.22.0/dist/tf.min.js";

/**
 * A softmax always picks something, so without a "nothing" class a resting hand
 * would be read as a word. This label is trained automatically and never spoken.
 */
export const BACKGROUND = "(NO SIGN)";
export const MIN_SAMPLES = 3;
export const MOVING = 0.045;

// Hands move only a few hundredths of a palm per frame, while positions are near
// 1. Unscaled, the network ignores motion and cannot tell a wave from a held hand.
const VELOCITY_GAIN = 10;

let loading;

export function loadTensorFlow() {
  loading ??= new Promise((resolve, reject) => {
    if (globalThis.tf) return resolve(globalThis.tf);
    const script = document.createElement("script");
    script.src = TFJS_URL;
    script.crossOrigin = "anonymous";
    script.onload = () => globalThis.tf.ready().then(() => resolve(globalThis.tf), reject);
    script.onerror = () => {
      loading = undefined;
      script.remove();
      reject(new Error("TensorFlow.js could not be downloaded. Check your connection and try again."));
    };
    document.head.append(script);
  });
  return loading;
}

/** Languages that ship with ready-made words. The files are listed in assets/models. */
export const BUILT_IN_WORDS = {
  ASL: [
    "APPLE", "BABY", "BAD", "BATHROOM", "BECAUSE", "BETTER", "BOOK", "BROTHER", "BROWN", "BYE", "CAN",
    "CAR", "CAT", "CHILD", "CHOCOLATE", "COFFEE", "COLD", "COMPUTER", "CRY", "DAD", "DEAF", "DIRTY",
    "DOCTOR", "DRINK", "EAT", "FAST", "FIND", "FINISH", "FIRST", "FORGET", "FRIEND", "GIRL", "GO",
    "GRANDPA", "HAPPY", "HAVE", "HE/SHE", "HELLO", "HELP", "HOME", "HOW", "HUNGRY", "HURRY", "HURT",
    "LEARN", "LIKE", "LIVE", "LOUD", "LOVE", "MAN", "MANY", "ME/MY", "MILK", "MOM", "MORE", "MORNING",
    "NAME", "NEED", "NEW", "NICE", "NIGHT", "NO", "NOT", "NOTHING", "NOW", "OLD", "ORANGE", "OUTSIDE",
    "PHONE", "PLAY", "PLEASE", "PRETTY", "READ", "SAD", "SEE", "SHIRT", "SICK", "SISTER", "SIT", "SLEEP",
    "SMILE", "SORRY", "STOP", "STORE", "STORY", "SUN", "TEACHER", "THANK YOU", "THIRSTY", "TIRED",
    "TOMORROW", "TOOTHBRUSH", "WAIT", "WAKE", "WANT", "WASH", "WATER", "WE", "WHAT", "WHEN", "WHERE", "WHO",
    "WHY", "WORK", "YES", "YESTERDAY", "YOU"
  ],
  ISL: [
    "ALRIGHT", "BABY", "BAD", "BANK", "BICYCLE", "BROTHER", "BUS", "CAR", "CITY", "COLD", "DOCTOR", "DOOR",
    "FAMILY", "FAST", "FATHER", "HAPPY", "HE/SHE", "HELLO", "HOT", "HOUSE", "HOW ARE YOU", "HUSBAND",
    "ME/MY", "INDIA", "IT", "LIBRARY", "MAN", "MARKET", "MONTH", "MOTHER", "NEW", "OLD", "PARK", "PLANE", "RESTAURANT",
    "SAD", "SCHOOL", "SICK", "SLOW", "TEACHER", "TEMPLE", "THANK YOU", "THEY", "TIME", "TRAIN", "WEEK", "WIFE",
    "WINDOW", "WOMAN", "YEAR", "YESTERDAY", "YOU", "YOUNG"
  ]
};

/**
 * Outputs past the labels were trained as signs to ignore, but each stands for one
 * word. They are too unsure to read freely. They do help to check a sign that a
 * lesson asks for. Each lesson word is followed by its place among them.
 */
export const OTHER_OUTPUTS = {
  ASL: {
    FINE: 101, ANGRY: 172, SCARED: 229, GRANDMOTHER: 125, AUNT: 15, BOY: 40, WOMAN: 158, PEOPLE: 198, NURSE: 181, POLICE: 204,
    WATCH: 170, LOOK: 170, THINK: 284, STAND: 264, RIDE: 222, MAKE: 173, TALK: 277, LISTEN: 166, HEAR: 134, OPEN: 185, CLOSE: 67,
    HATE: 132, DRAW: 89, SING: 240, SWIM: 274, HUG: 142, FIX: 106, TODAY: 289, TIME: 1, TONIGHT: 291, DAY: 79, LATER: 161, AFTER: 4,
    ROOM: 226, KITCHEN: 154, STREET: 269, PARTY: 192, PIZZA: 201, LUNCH: 171, DINNER: 81, CHICKEN: 60, CHEESE: 59, CANDY: 51,
    JUICE: 150, TRAIN: 295, PLANE: 6, BUS: 47, CHAIR: 56, TABLE: 276, DOOR: 86, WINDOW: 313, SHOE: 233, DOG: 83, FISH: 104,
    HORSE: 140, PIG: 200, RAIN: 219, SNOW: 251, RED: 220, YELLOW: 319, BLUE: 37, WHITE: 310, HOT: 141, BIG: 33, SMALL: 167,
    SHORT: 234, QUIET: 217, CAREFUL: 52, WILL: 311, SAME: 228, ALL: 7, SOME: 259, LAST: 160, UP: 304, DOWN: 87, THAT: 281,
    CHILDREN: 61, SCHOOL: 0, AGAIN: 5, HARD: 131, "I LOVE YOU": 143, BUT: 48, WHICH: 309, ANY: 12, BUY: 50, COOK: 72, BRING: 41,
    CLEAN: 65, CHOOSE: 63, BOAT: 38, BALL: 17, BED: 25, COUCH: 257, ANIMAL: 11, BEFORE: 28
  }
};
/** In the shipped file "no sign" and the outputs after it are held back by this much, to favour the words. */
const HELD_BACK = 0.3;

export const modelUrl = (code) => `indexeddb://sign-lstm-${code}`;
/** `input` is "one-hand" or "two-hand" for ready-made words, see word-input.js. The user's own models have none. */
export const inputSize = ({ nonManual, input }) =>
  (input === "one-hand" ? WORD_VALUES : input === "two-hand" ? WORD_VALUES * 2 : nonManual ? FRAME_VALUES : MANUAL_VALUES);
const WORD_INPUTS = { "one-hand": wordInput, "two-hand": twoHandInput };

/** `blank` skips the random starting weights, which take seconds to make and are wasted when stored ones follow. */
export function buildModel(tf, numFeatures, numClasses, { units: [first, second] = [64, 32], blank = false } = {}) {
  const model = tf.sequential();
  const recurrentInitializer = blank ? "zeros" : "orthogonal";
  model.add(tf.layers.lstm({
    units: first, returnSequences: true, dropout: 0.2, recurrentInitializer, inputShape: [WINDOW_FRAMES, numFeatures]
  }));
  model.add(tf.layers.lstm({ units: second, returnSequences: false, dropout: 0.2, recurrentInitializer }));
  model.add(tf.layers.dense({ units: 32, activation: "relu" }));
  model.add(tf.layers.dense({ units: numClasses, activation: "softmax" }));
  model.compile({ optimizer: tf.train.adam(0.001), loss: "categoricalCrossentropy", metrics: ["accuracy"] });
  return model;
}

/**
 * The network behind the ready-made words. It looks for short movements anywhere
 * in the window, of three lengths, so it does not matter when the sign starts.
 */
export function buildMotionModel(tf, numFeatures, numClasses, { filters = 96 } = {}) {
  const { layers } = tf;
  const input = tf.input({ shape: [WINDOW_FRAMES, numFeatures] });
  const norm = (x) => layers.activation({ activation: "relu" }).apply(layers.batchNormalization({ momentum: 0.95 }).apply(x));
  let x = norm(layers.conv1d({ filters, kernelSize: 1, useBias: false }).apply(input));
  for (const kernelSize of [5, 7, 9]) {
    const y = norm(layers.conv1d({ filters, kernelSize, padding: "same", useBias: false }).apply(x));
    x = layers.add().apply([x, layers.dropout({ rate: 0.15 }).apply(y)]);
  }
  const seen = layers.concatenate().apply([layers.globalAveragePooling1d({}).apply(x), layers.globalMaxPooling1d({}).apply(x)]);
  const output = layers.dense({ units: numClasses, activation: "softmax" }).apply(layers.dropout({ rate: 0.4 }).apply(seen));
  return tf.model({ inputs: input, outputs: output });
}

/** Extra outputs past the labels stand for signs to ignore. Their scores count as the last label, "no sign". */
export function foldOthers(probabilities, count) {
  const out = Float32Array.from(probabilities.slice(0, count));
  for (let i = count; i < probabilities.length; i++) out[count - 1] += probabilities[i];
  return out;
}

/** The score of an ignored output, without what holds it back in the shipped file. */
export function otherScore(scores, labelCount, index) {
  const p = (scores[labelCount + index] ?? 0) / HELD_BACK;
  return p / (1 - p * HELD_BACK + p);
}

/* ---------- Training data ---------- */

const frameAt = (frames, i) => frames.subarray(i * FRAME_VALUES, (i + 1) * FRAME_VALUES);

const clearVelocity = (frames, i) => frames.fill(0, i * FRAME_VALUES + POSITION_VALUES, i * FRAME_VALUES + MANUAL_VALUES);

export function meanEnergy(frames) {
  let sum = 0;
  for (let i = 0; i < WINDOW_FRAMES; i++) sum += motionEnergy(frameAt(frames, i));
  return sum / WINDOW_FRAMES;
}

/** Slides a recording in time, holding its first or last frame still. */
export function shiftSequence(frames, offset) {
  const out = new Float32Array(frames.length);
  for (let i = 0; i < WINDOW_FRAMES; i++) {
    const from = i - offset;
    const clamped = Math.max(0, Math.min(WINDOW_FRAMES - 1, from));
    out.set(frameAt(frames, clamped), i * FRAME_VALUES);
    if (clamped !== from) clearVelocity(out, i);
  }
  return out;
}

function jitter(frames, random, amount = 0.012) {
  const out = Float32Array.from(frames);
  for (let i = 0; i < out.length; i++) if (out[i] !== 0) out[i] += (random() - 0.5) * 2 * amount;
  return out;
}

/** One frame of a recording, held still for the whole window. */
function holdFrame(frames, index) {
  const out = new Float32Array(frames.length);
  for (let i = 0; i < WINDOW_FRAMES; i++) {
    out.set(frameAt(frames, index), i * FRAME_VALUES);
    clearVelocity(out, i);
  }
  return out;
}

function shuffle(list, random) {
  for (let i = list.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [list[i], list[j]] = [list[j], list[i]];
  }
  return list;
}

/**
 * Splits recordings into training and validation, augments only the training
 * side, and synthesises the background class.
 */
export function prepareDataset(sequences, { random = Math.random, copies = 3 } = {}) {
  const groups = new Map();
  for (const s of sequences) {
    if (!groups.has(s.label)) groups.set(s.label, []);
    groups.get(s.label).push(s.frames);
  }
  const labels = [...groups.keys()].filter((l) => l !== BACKGROUND && groups.get(l).length >= MIN_SAMPLES).sort();
  const train = [];
  const validation = [];
  const background = [...(groups.get(BACKGROUND) ?? [])];

  labels.forEach((label) => {
    const items = shuffle([...groups.get(label)], random);
    const held = items.length >= 6 ? Math.max(1, Math.round(items.length * 0.15)) : 0;
    items.forEach((frames, i) => {
      if (i < held) {
        validation.push({ label, frames });
        return;
      }
      train.push({ label, frames });
      for (let c = 0; c < copies; c++) {
        train.push({ label, frames: jitter(shiftSequence(frames, Math.round((random() - 0.5) * 10)), random) });
      }
    });
    // A frozen frame from a moving sign is not that sign. Signs that are held
    // still are left out, because for them a frozen frame is correct.
    items.slice(held).filter((f) => meanEnergy(f) > MOVING).slice(0, 15)
      .forEach((f) => background.push(jitter(holdFrame(f, Math.floor(random() * WINDOW_FRAMES)), random)));
  });

  for (let i = 0; i < 4; i++) background.push(new Float32Array(WINDOW_FRAMES * FRAME_VALUES));
  background.forEach((frames) => train.push({ label: BACKGROUND, frames }));
  return { labels: [...labels, BACKGROUND], train: shuffle(train, random), validation };
}

/** Picks the model's inputs and scales velocity up to the size of the positions. */
export function selectFeatures(frames, numFeatures) {
  const out = new Float32Array(WINDOW_FRAMES * numFeatures);
  for (let i = 0; i < WINDOW_FRAMES; i++) {
    const row = i * numFeatures;
    out.set(frames.subarray(i * FRAME_VALUES, i * FRAME_VALUES + numFeatures), row);
    for (let k = POSITION_VALUES; k < MANUAL_VALUES; k++) out[row + k] *= VELOCITY_GAIN;
  }
  return out;
}

function toTensors(tf, items, labels, numFeatures) {
  const x = new Float32Array(items.length * WINDOW_FRAMES * numFeatures);
  const y = new Float32Array(items.length * labels.length);
  items.forEach((item, i) => {
    x.set(selectFeatures(item.frames, numFeatures), i * WINDOW_FRAMES * numFeatures);
    y[i * labels.length + labels.indexOf(item.label)] = 1;
  });
  return [tf.tensor3d(x, [items.length, WINDOW_FRAMES, numFeatures]), tf.tensor2d(y, [items.length, labels.length])];
}

/** Raises scores to a power and makes them add up to 1 again. */
export function sharpen(probabilities, gain = 1) {
  if (gain === 1) return Array.from(probabilities);
  const raised = Array.from(probabilities, (p) => p ** gain);
  const total = raised.reduce((a, b) => a + b, 0) || 1;
  return raised.map((p) => p / total);
}

/**
 * Joins the user's own model with the ready-made words. A word both know keeps its
 * higher score, and "nothing" needs both to agree. When the user's model sees one
 * of its signs, that wins: a personal sign may look just like a ready-made one.
 */
export function mergeReadings(own, builtIn) {
  if (!own || !builtIn) return own ?? builtIn;
  const scores = new Map(own.labels.map((label, i) => [label, own.probabilities[i]]));
  const claimed = own.labels.some((label, i) => label !== BACKGROUND && own.probabilities[i] >= 0.5);
  builtIn.labels.forEach((label, i) => {
    const p = builtIn.probabilities[i];
    if (label === BACKGROUND) scores.set(label, Math.min(scores.get(label) ?? p, p));
    else if (scores.has(label)) scores.set(label, Math.max(scores.get(label), p));
    else scores.set(label, claimed ? 0 : p);
  });
  return { labels: [...scores.keys()], probabilities: [...scores.values()] };
}

/** Builds a network here and fills it with weights, or throws if they do not fit. */
function modelFromWeights(tf, meta, weights) {
  const model = meta.network === "motion"
    ? buildMotionModel(tf, inputSize(meta), meta.labels.length + meta.others, { filters: meta.filters })
    : buildModel(tf, inputSize(meta), meta.labels.length, { units: meta.units, blank: true });
  const expected = model.getWeights();
  const matches = expected.length === weights.length && expected.every((w, i) =>
    Array.isArray(weights[i].shape) && w.shape.join() === weights[i].shape.join() && w.size === weights[i].values.length);
  if (!matches) {
    model.dispose();
    throw new Error("The model in this file does not match its labels.");
  }
  const tensors = weights.map((w) => tf.tensor(w.values, w.shape));
  model.setWeights(tensors);
  tensors.forEach((t) => t.dispose());
  return model;
}

/* ---------- Classifier ---------- */

/** One loaded model per language, kept in memory so switching is immediate. */
export class SignModels {
  constructor() {
    this.loaded = new Map();
    this.builtIn = new Map();
    this.training = null;
    this.busy = false;
  }

  has(code) {
    return this.loaded.has(code);
  }

  /** Loads the words that ship with a language. They are never written to storage. */
  async loadBuiltIn(code) {
    if (this.builtIn.has(code) || !Object.hasOwn(BUILT_IN_WORDS, code)) return this.builtIn.has(code);
    const [tf, response] = await Promise.all([loadTensorFlow(), fetch(`assets/models/${code.toLowerCase()}.json`)]);
    if (!response.ok) throw new Error(`The ready-made ${code} words could not be downloaded.`);
    const file = await response.json();
    if (this.builtIn.has(code)) return true;
    const weights = file.weights.map((w) => ({ shape: w.shape, values: file.half ? fromHalfBase64(w.data) : fromBase64(w.data) }));
    const meta = {
      labels: file.labels, nonManual: false, input: file.input, units: file.units, gain: file.gain,
      network: file.network, filters: file.filters, others: file.others
    };
    const model = modelFromWeights(tf, meta, weights);
    // The first run compiles the network, which would otherwise freeze the first sign.
    tf.tidy(() => { model.predict(tf.zeros([1, WINDOW_FRAMES, inputSize(meta)])); });
    this.builtIn.set(code, { model, meta });
    return true;
  }

  /** True when motion can be read, from the user's own model or the built-in one. */
  canRead(code) {
    return this.loaded.has(code) || this.builtIn.has(code);
  }

  /** True when a hand was in view for long enough to be read. */
  seesEnough(code, window) {
    if (this.builtIn.get(code)?.meta.input && !this.loaded.has(code)) return signingCoverage(window.frames) >= WORD_COVERAGE;
    return window.coverage >= 0.5;
  }

  meta(code) {
    return this.loaded.get(code)?.meta ?? null;
  }

  async load(code, meta) {
    if (this.loaded.has(code) || !meta) return this.has(code);
    const tf = await loadTensorFlow();
    try {
      const model = await tf.loadLayersModel(modelUrl(code));
      this.loaded.set(code, { model, meta });
      return true;
    } catch (error) {
      console.warn(`No stored model for ${code}:`, error);
      return false;
    }
  }

  /** Trains a fresh model and replaces the stored one only if training completes. */
  async train(code, sequences, { epochs = 35, nonManual = false, onEpoch = () => {} } = {}) {
    if (this.training) throw new Error("Training is already running.");
    const { labels, train, validation } = prepareDataset(sequences);
    if (labels.length < 2) {
      throw new Error(`Record at least ${MIN_SAMPLES} samples of one word first.`);
    }
    const run = { cancelled: false, model: null };
    this.training = run;
    const tensors = [];
    let keep = false;
    try {
      const tf = await loadTensorFlow();
      const numFeatures = inputSize({ nonManual });
      const model = buildModel(tf, numFeatures, labels.length);
      run.model = model;
      const [x, y] = toTensors(tf, train, labels, numFeatures);
      tensors.push(x, y);
      let validationData;
      if (validation.length) {
        validationData = toTensors(tf, validation, labels, numFeatures);
        tensors.push(...validationData);
      }
      let last = {};
      await model.fit(x, y, {
        epochs,
        batchSize: 16,
        shuffle: true,
        validationData,
        callbacks: {
          onBatchEnd: async () => {
            if (run.cancelled) model.stopTraining = true;
            await tf.nextFrame();
          },
          onEpochEnd: (epoch, logs) => {
            last = { loss: logs.loss, accuracy: logs.acc, validation: logs.val_acc ?? null };
            if (!run.cancelled) onEpoch({ epoch: epoch + 1, epochs, ...last });
          }
        }
      });
      if (run.cancelled) return null;
      const meta = {
        labels, nonManual, trainedAt: Date.now(), samples: sequences.length,
        accuracy: last.accuracy, validation: last.validation
      };
      await model.save(modelUrl(code));
      this.unload(code);
      this.loaded.set(code, { model, meta });
      keep = true;
      return meta;
    } finally {
      tensors.forEach((t) => t.dispose());
      if (!keep) run.model?.dispose();
      this.training = null;
    }
  }

  cancelTraining() {
    if (this.training) this.training.cancelled = true;
  }

  /** Labels with a score each for a full SlidingWindow, or null when busy or untrained. */
  async predict(code, window) {
    const entries = [this.loaded.get(code), this.builtIn.get(code)];
    if (!entries.some(Boolean) || this.busy || this.training) return null;
    this.busy = true;
    const flat = window.flatten();
    const tf = globalThis.tf;
    const outputs = entries.map((entry) => entry && tf.tidy(() => {
      const { model, meta } = entry;
      const numFeatures = inputSize(meta);
      const input = meta.input ? WORD_INPUTS[meta.input](window.frames, window.places) : selectFeatures(flat, numFeatures);
      return model.predict(tf.tensor3d(input, [1, WINDOW_FRAMES, numFeatures]));
    }));
    try {
      const scores = await Promise.all(outputs.map((o) => o?.data()));
      return mergeReadings(...scores.map((s, i) => s && { labels: entries[i].meta.labels, probabilities: sharpen(foldOthers(s, entries[i].meta.labels.length), entries[i].meta.gain) }));
    } finally {
      outputs.forEach((o) => o?.dispose());
      this.busy = false;
    }
  }

  /**
   * Runs the ready-made network for checking one expected sign. Takes network inputs
   * and returns for each the plain score of every output, and what the network saw as
   * a vector of length 1. Two people making the same sign give vectors that point the
   * same way, also for signs that the network has no output for.
   */
  async look(code, inputs) {
    const entry = this.builtIn.get(code);
    if (!entry || this.busy || this.training || !inputs.length) return null;
    this.busy = true;
    const tf = globalThis.tf;
    const size = inputSize(entry.meta);
    entry.probe ??= tf.model({ inputs: entry.model.inputs, outputs: [entry.model.layers.find((l) => l.getClassName() === "Concatenate").output, entry.model.outputs[0]] });
    const flat = new Float32Array(inputs.length * WINDOW_FRAMES * size);
    inputs.forEach((input, i) => flat.set(input, i * WINDOW_FRAMES * size));
    const outputs = tf.tidy(() => entry.probe.predict(tf.tensor3d(flat, [inputs.length, WINDOW_FRAMES, size])));
    try {
      const [seen, scores] = await Promise.all(outputs.map((o) => o.data()));
      const [width, count] = [seen.length / inputs.length, scores.length / inputs.length];
      return inputs.map((_, i) => {
        const vector = seen.slice(i * width, (i + 1) * width);
        const length = Math.hypot(...vector) || 1;
        return { vector: vector.map((v) => v / length), scores: scores.slice(i * count, (i + 1) * count) };
      });
    } finally {
      outputs.forEach((o) => o.dispose());
      this.busy = false;
    }
  }

  /** The network input a language's ready-made words take, from a window of frames. */
  inputFor(code, window) {
    const meta = this.builtIn.get(code)?.meta;
    return meta ? WORD_INPUTS[meta.input](window.frames, window.places) : null;
  }

  /** Plain weight arrays for export. */
  async exportWeights(code) {
    const entry = this.loaded.get(code);
    if (!entry) return null;
    return Promise.all(entry.model.getWeights().map(async (w) => ({ shape: w.shape, values: await w.data() })));
  }

  /**
   * Installs imported weights into an architecture built here, so a shared file
   * can supply numbers but never its own network definition.
   */
  async importWeights(code, meta, weights) {
    const tf = await loadTensorFlow();
    const model = modelFromWeights(tf, meta, weights);
    await model.save(modelUrl(code));
    this.unload(code);
    this.loaded.set(code, { model, meta });
  }

  unload(code) {
    this.loaded.get(code)?.model.dispose();
    this.loaded.delete(code);
  }

  async remove(code, hadModel) {
    this.unload(code);
    if (!hadModel) return;
    const tf = await loadTensorFlow();
    await tf.io.removeModel(modelUrl(code)).catch(() => {});
  }
}
