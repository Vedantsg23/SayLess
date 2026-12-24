// storage.js
// IndexedDB persistence for recordings, custom packs and model metadata, plus
// the JSON import and export format. Model weights are stored separately by
// TensorFlow.js under indexeddb://sign-lstm-<code>.

import { FRAME_VALUES, POSITION_VALUES, WINDOW_FRAMES } from "./features.js";
import { cleanLabel, createPack } from "./language-packs.js";

const DB_NAME = "sayless";
const DB_VERSION = 1;
export const FILE_FORMAT = "sayless-language-pack";
export const FILE_VERSION = 1;
const MAX_SAMPLES = 5000;

let opening;

function open() {
  opening ??= new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      request.result.createObjectStore("data", { keyPath: "code" });
      request.result.createObjectStore("packs", { keyPath: "code" });
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => {
      opening = undefined;
      reject(request.error);
    };
  });
  return opening;
}

async function run(store, mode, action) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const tx = db.transaction(store, mode);
    const request = action(tx.objectStore(store));
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = tx.onabort = () => reject(tx.error);
  });
}

export const emptyData = (code) => ({ code, labels: [], sequences: [], poses: [], model: null });

export const loadData = async (code) => (await run("data", "readonly", (s) => s.get(code))) ?? emptyData(code);
export const saveData = (data) => run("data", "readwrite", (s) => s.put(data));
export const deleteData = (code) => run("data", "readwrite", (s) => s.delete(code));
export const loadPacks = () => run("packs", "readonly", (s) => s.getAll());
export const savePack = (pack) => run("packs", "readwrite", (s) => s.put(pack));
export const deletePack = (code) => run("packs", "readwrite", (s) => s.delete(code));

export const newId = () => crypto.randomUUID?.() ?? `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

/* ---------- Base64 for compact numeric data ---------- */

export function toBase64(array) {
  const bytes = new Uint8Array(array.buffer, array.byteOffset, array.byteLength);
  let text = "";
  for (let i = 0; i < bytes.length; i += 0x8000) text += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(text);
}

export function fromBase64(text, expectedLength) {
  const raw = atob(text);
  if (raw.length % 4 || (expectedLength && raw.length !== expectedLength * 4)) throw new Error("Unexpected data length");
  const bytes = new Uint8Array(raw.length);
  for (let i = 0; i < raw.length; i++) bytes[i] = raw.charCodeAt(i);
  const out = new Float32Array(bytes.buffer);
  if (!out.every(Number.isFinite)) throw new Error("Data contains invalid numbers");
  return out;
}

/** Numbers stored in two bytes each. The ready-made words come this way, which halves the download. */
export function fromHalfBase64(text, expectedLength) {
  const raw = atob(text);
  if (raw.length % 2 || (expectedLength && raw.length !== expectedLength * 2)) throw new Error("Unexpected data length");
  const out = new Float32Array(raw.length / 2);
  for (let i = 0; i < out.length; i++) {
    const high = raw.charCodeAt(i * 2 + 1);
    const exponent = (high >> 2) & 31;
    const fraction = ((high & 3) << 8) | raw.charCodeAt(i * 2);
    if (exponent === 31) throw new Error("Data contains invalid numbers");
    const size = exponent ? 2 ** (exponent - 15) * (1 + fraction / 1024) : 2 ** -14 * (fraction / 1024);
    out[i] = high & 128 ? -size : size;
  }
  return out;
}

/* ---------- Import and export ---------- */

export function toFile(pack, data, weights) {
  return {
    format: FILE_FORMAT,
    version: FILE_VERSION,
    exportedAt: new Date().toISOString(),
    pack: {
      code: pack.code, flag: pack.flag, name: pack.name, region: pack.region,
      handedness: pack.handedness, locales: pack.locales,
      staticSet: pack.staticSet ?? null, words: pack.words
    },
    shape: { frames: WINDOW_FRAMES, values: FRAME_VALUES, poseValues: POSITION_VALUES },
    labels: data.labels,
    sequences: data.sequences.map((s) => ({ id: s.id, label: s.label, data: toBase64(s.frames) })),
    poses: data.poses.map((p) => ({ id: p.id, label: p.label, data: toBase64(p.vector) })),
    model: data.model && weights
      ? { ...data.model, weights: weights.map((w) => ({ shape: w.shape, data: toBase64(w.values) })) }
      : null
  };
}

const cleanId = (id) => (typeof id === "string" && id.length > 0 && id.length <= 64 ? id : newId());

/** Validates an imported file. Nothing in it is trusted. */
export function fromFile(file) {
  if (file?.format !== FILE_FORMAT) throw new Error("This is not a SayLess language pack file.");
  if (file.version !== FILE_VERSION) throw new Error(`This file uses format version ${file.version}, which this app cannot read.`);
  if (file.shape?.frames !== WINDOW_FRAMES || file.shape?.values !== FRAME_VALUES || file.shape?.poseValues !== POSITION_VALUES) {
    throw new Error("This file was recorded with a different feature layout.");
  }
  const pack = createPack(file.pack ?? {});
  const read = (list, length, field) => (Array.isArray(list) ? list : []).slice(0, MAX_SAMPLES).map((s) => {
    const label = cleanLabel(s.label);
    if (!label) throw new Error("The file contains a sample without a label.");
    return { id: cleanId(s.id), label, [field]: fromBase64(s.data, length) };
  });
  const data = {
    code: pack.code,
    labels: [...new Set((Array.isArray(file.labels) ? file.labels : []).map(cleanLabel).filter(Boolean))].slice(0, 200),
    sequences: read(file.sequences, WINDOW_FRAMES * FRAME_VALUES, "frames"),
    poses: read(file.poses, POSITION_VALUES, "vector"),
    model: null
  };

  let weights = null;
  if (file.model && Array.isArray(file.model.labels) && Array.isArray(file.model.weights)) {
    const accuracy = (v) => (Number.isFinite(v) ? Math.max(0, Math.min(1, v)) : null);
    data.model = {
      labels: file.model.labels.map(cleanLabel),
      nonManual: file.model.nonManual === true,
      trainedAt: Number.isFinite(file.model.trainedAt) ? file.model.trainedAt : Date.now(),
      samples: Number.isInteger(file.model.samples) ? file.model.samples : 0,
      accuracy: accuracy(file.model.accuracy),
      validation: accuracy(file.model.validation)
    };
    weights = file.model.weights.map((w) => ({ shape: w.shape, values: fromBase64(w.data) }));
  }
  return { pack, data, weights };
}

/** Adds imported samples to existing ones, skipping any already present. */
export function mergeData(current, incoming) {
  const join = (a, b) => {
    const seen = new Set(a.map((s) => s.id));
    return [...a, ...b.filter((s) => !seen.has(s.id))];
  };
  return {
    ...current,
    labels: [...new Set([...current.labels, ...incoming.labels])],
    sequences: join(current.sequences, incoming.sequences),
    poses: join(current.poses, incoming.poses)
  };
}
