// lstm-model.js
// Per-language sequence classifier: 30 frames in, one probability per word out.
// Trained, stored and run entirely in the browser with TensorFlow.js.

import { FRAME_VALUES, MANUAL_VALUES, POSITION_VALUES, WINDOW_FRAMES, motionEnergy } from "./features.js";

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

export const modelUrl = (code) => `indexeddb://sign-lstm-${code}`;
export const inputSize = (nonManual) => (nonManual ? FRAME_VALUES : MANUAL_VALUES);

export function buildModel(tf, numFeatures, numClasses) {
  const model = tf.sequential();
  model.add(tf.layers.lstm({
    units: 64, returnSequences: true, dropout: 0.2, inputShape: [WINDOW_FRAMES, numFeatures]
  }));
  model.add(tf.layers.lstm({ units: 32, returnSequences: false, dropout: 0.2 }));
  model.add(tf.layers.dense({ units: 32, activation: "relu" }));
  model.add(tf.layers.dense({ units: numClasses, activation: "softmax" }));
  model.compile({ optimizer: tf.train.adam(0.001), loss: "categoricalCrossentropy", metrics: ["accuracy"] });
  return model;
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

/* ---------- Classifier ---------- */

/** One loaded model per language, kept in memory so switching is immediate. */
export class SignModels {
  constructor() {
    this.loaded = new Map();
    this.training = null;
    this.busy = false;
  }

  has(code) {
    return this.loaded.has(code);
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
      const numFeatures = inputSize(nonManual);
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

  /** Probability per label for a full window, or null when busy or untrained. */
  async predict(code, windowFrames) {
    const entry = this.loaded.get(code);
    if (!entry || this.busy || this.training) return null;
    this.busy = true;
    const tf = globalThis.tf;
    const numFeatures = inputSize(entry.meta.nonManual);
    const output = tf.tidy(() => entry.model.predict(
      tf.tensor3d(selectFeatures(windowFrames, numFeatures), [1, WINDOW_FRAMES, numFeatures])
    ));
    try {
      return await output.data();
    } finally {
      output.dispose();
      this.busy = false;
    }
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
    const model = buildModel(tf, inputSize(meta.nonManual), meta.labels.length);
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
