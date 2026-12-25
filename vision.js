// vision.js
// MediaPipe Tasks Vision: two-hand tracking, with optional pose and face.

import { distance, handScale, nonManualVector, SIDES } from "./features.js";

// 0.10.35 is the last release that does not send usage metrics to Google. Later
// versions post to a logging endpoint with no switch to turn it off.
const VERSION = "0.10.35";
const BASE = `https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@${VERSION}`;
const MODELS = "https://storage.googleapis.com/mediapipe-models";
const HAND_MODEL = `${MODELS}/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task`;
const POSE_MODEL = `${MODELS}/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task`;
const FACE_MODEL = `${MODELS}/face_landmarker/face_landmarker/float16/1/face_landmarker.task`;

const FINDER_MODEL = `${MODELS}/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite`;

const OTHER = { Left: "Right", Right: "Left" };

/**
 * MediaPipe names the signer's own hand when the frame is not mirrored, which is
 * why tracking runs on the raw video and only the display is flipped.
 * Assigns detections to left and right, keeping both when the labels collide.
 */
export function assignHands(result, aspect) {
  const found = result.landmarks.map((points, i) => {
    const category = (result.handedness ?? result.handednesses)[i][0];
    return {
      side: category.categoryName,
      score: category.score,
      points: points.map((p) => ({ x: p.x * aspect, y: p.y, z: p.z * aspect }))
    };
  }).sort((a, b) => b.score - a.score);

  const hands = { Left: null, Right: null };
  for (const hand of found) {
    const side = hands[hand.side] ? OTHER[hand.side] : hand.side;
    if (!hands[side]) hands[side] = { ...hand, side };
  }
  return hands;
}

/**
 * Keeps each hand on its side. The tracker names every frame on its own and now
 * and then calls a right hand left, which would cut a sign into pieces.
 */
export class HandSides {
  constructor({ maxGapMs = 300, reach = 2 } = {}) {
    this.maxGapMs = maxGapMs;
    this.reach = reach;
    this.tracks = [];
  }

  reset() {
    this.tracks = [];
  }

  /** Takes the hands of one frame and returns them under their steady sides. */
  push(hands, time) {
    this.tracks = this.tracks.filter((t) => time > t.time && time - t.time <= this.maxGapMs);
    const pairs = SIDES.filter((side) => hands[side]).flatMap((side) => this.tracks.map((track) => {
      const points = hands[side].points;
      const palms = distance(points[0], track.wrist) / (handScale(points) || 1);
      return { side, track, far: palms, cost: palms + (track.side === side ? 0 : 0.5) };
    })).filter((pair) => pair.far < this.reach).sort((a, b) => a.cost - b.cost);
    const found = new Map();
    for (const { side, track } of pairs) {
      if (!found.has(side) && ![...found.values()].includes(track)) found.set(side, track);
    }

    const out = { Left: null, Right: null };
    const seen = SIDES.filter((side) => hands[side]).sort((a, b) => found.has(b) - found.has(a));
    for (const side of seen) {
      const track = found.get(side) ?? { side, votes: { Left: 0, Right: 0 } };
      if (!found.has(side)) this.tracks.push(track);
      for (const s of SIDES) track.votes[s] = track.votes[s] * 0.9 + (s === side ? 1 : 0);
      // Most names of the last half second decide, so a wrong first guess is put right.
      if (track.votes[OTHER[track.side]] > track.votes[track.side] * 2) track.side = OTHER[track.side];
      if (out[track.side]) track.side = OTHER[track.side];
      track.wrist = hands[side].points[0];
      track.time = time;
      out[track.side] = { ...hands[side], side: track.side };
    }
    return out;
  }
}

/** Middle and width of the largest face, in image heights like the hands. */
export function findFace({ detections }, { videoWidth, videoHeight }) {
  const box = detections.map((d) => d.boundingBox).sort((a, b) => b.width - a.width)[0];
  if (!box) return null;
  return { x: (box.originX + box.width / 2) / videoHeight, y: (box.originY + box.height / 2) / videoHeight, width: box.width / videoHeight };
}

/**
 * False when the browser draws in software, for example with hardware acceleration
 * switched off. "GPU" tracking still runs there, but about four times slower than
 * on the CPU, which is too slow to follow J and Z.
 */
export function hasGraphicsCard(canvas = document.createElement("canvas")) {
  const gl = canvas.getContext("webgl2", { failIfMajorPerformanceCaveat: true });
  if (!gl) return false;
  // Some browsers hand out a software renderer all the same. Its name gives it away.
  const names = gl.getExtension("WEBGL_debug_renderer_info");
  const name = String(gl.getParameter(names ? names.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
  gl.getExtension("WEBGL_lose_context")?.loseContext();
  return !/swiftshader|llvmpipe|softpipe|software|basic render/i.test(name);
}

export class HandTracker {
  constructor() {
    this.library = null;
    this.files = null;
    this.hand = null;
    this.pose = null;
    this.face = null;
    this.finder = null;
    this.lastFace = null;
    this.nonManualOn = false;
    this.lastNonManual = null;
    this.frameCount = 0;
    this.lastTime = 0;
    this.sides = new HandSides();
    this.useGraphics = null;
  }

  async load() {
    if (this.hand) return;
    try {
      this.library = await import(`${BASE}/vision_bundle.mjs`);
      this.files = await this.library.FilesetResolver.forVisionTasks(`${BASE}/wasm`);
    } catch (error) {
      throw new Error("MediaPipe could not be downloaded. Check your connection and try again.", { cause: error });
    }
    // The usual 0.5 misses hands that are far away or in dim light. On films of signers,
    // 0.3 found them and did not see more hands where there were none.
    this.hand = await this.create(this.library.HandLandmarker, HAND_MODEL, {
      numHands: 2, minHandDetectionConfidence: 0.3, minHandPresenceConfidence: 0.3, minTrackingConfidence: 0.3
    });
  }

  /** Finds where the face is, which the ready-made ASL words need. Loads once. */
  async loadFaceFinder() {
    if (!this.library || this.finder) return;
    this.finder = await this.create(this.library.FaceDetector, FINDER_MODEL, {});
  }

  async create(Task, modelAssetPath, options) {
    const build = (delegate) => Task.createFromOptions(this.files, {
      baseOptions: { modelAssetPath, delegate }, runningMode: "VIDEO", ...options
    });
    this.useGraphics ??= hasGraphicsCard();
    if (!this.useGraphics) return build("CPU");
    try {
      return await build("GPU");
    } catch (error) {
      console.warn("GPU tracking is unavailable, using the CPU instead:", error);
      return build("CPU");
    }
  }

  /** Loads pose and face tracking the first time they are switched on. */
  async setNonManual(on) {
    this.nonManualOn = on;
    this.lastNonManual = null;
    if (!on || !this.library) return;
    this.pose ??= await this.create(this.library.PoseLandmarker, POSE_MODEL, { numPoses: 1 });
    this.face ??= await this.create(this.library.FaceLandmarker, FACE_MODEL, { numFaces: 1, outputFaceBlendshapes: true });
  }

  /** Tracks one video frame. Coordinates come back unmirrored, in image heights. */
  detect(video, now) {
    const time = Math.max(now, this.lastTime + 1);
    this.lastTime = time;
    this.frameCount++;
    const aspect = video.videoWidth / video.videoHeight;
    const hands = this.sides.push(assignHands(this.hand.detectForVideo(video, time), aspect), time);

    if (this.finder && this.frameCount % 3 === 0) this.lastFace = findFace(this.finder.detectForVideo(video, time), video);

    // The face and body move slowly next to the hands, so every third frame is enough.
    if (this.nonManualOn && this.pose && this.face && this.frameCount % 3 === 0) {
      const scale = (points) => points?.map((p) => ({ x: p.x * aspect, y: p.y, z: p.z * aspect }));
      const pose = this.pose.detectForVideo(video, time);
      const face = this.face.detectForVideo(video, time);
      this.lastNonManual = nonManualVector({
        pose: scale(pose.landmarks[0]),
        face: scale(face.faceLandmarks[0]),
        blendshapes: face.faceBlendshapes[0]?.categories
      });
    }
    return { time, aspect, hands, face: this.finder ? this.lastFace : null, nonManual: this.nonManualOn ? this.lastNonManual : null };
  }
}

export const countHands = (hands) => SIDES.filter((s) => hands[s]).length;
