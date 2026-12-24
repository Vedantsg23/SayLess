// mirror.js
// The practice webcam of the Learn and Speak pages: starts the camera, tracks the
// hands, draws them over the picture and hands every frame on.

import { brightness } from "./checker.js";
import { drawSkeleton, fitCanvas, SIDE_COLORS } from "./overlay.js";
import { HandTracker } from "./vision.js";

const $ = (id) => document.getElementById(id);
const setText = (id, text) => { if ($(id).textContent !== text) $(id).textContent = text; };
const LIGHT_EVERY_MS = 1000;

const CAMERA_ERRORS = {
  NotAllowedError: "Webcam access was blocked. Allow it in your browser's site settings, then try again.",
  NotFoundError: "No webcam was found. You can still watch the signs and go through them yourself.",
  NotReadableError: "Another app is using the webcam. Close it, then try again."
};

export class Mirror {
  /** `onframe(frame, light)` gets every tracked frame, `onchange(on)` runs when the camera starts or stops. */
  constructor({ onframe, onchange }) {
    Object.assign(this, { onframe, onchange });
    this.tracker = new HandTracker();
    this.on = false;
    this.lastVideoTime = -1;
    this.lightAt = 0;
    $("start-camera").addEventListener("click", () => this.start());
    $("stop-camera").addEventListener("click", () => this.stop());
  }

  async start() {
    if (this.on || $("start-camera").disabled) return;
    $("start-camera").disabled = true;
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
      await this.tracker.load();
      stream.getVideoTracks()[0].addEventListener("ended", () => this.stop("The webcam was disconnected."));
      this.show(true);
      requestAnimationFrame((t) => this.watch(t));
    } catch (error) {
      stream?.getTracks().forEach((t) => t.stop());
      $("video").srcObject = null;
      console.error(error);
      setText("mirror-title", "The webcam could not start");
      setText("mirror-text", CAMERA_ERRORS[error.name] ?? error.message);
    } finally {
      $("start-camera").disabled = false;
    }
  }

  stop(message = "Your webcam shows you next to the sign. The video stays on this device.") {
    $("video").srcObject?.getTracks().forEach((t) => t.stop());
    $("video").srcObject = null;
    setText("mirror-title", "Your turn");
    setText("mirror-text", message);
    this.show(false);
  }

  show(on) {
    this.on = on;
    $("viewport").dataset.on = on;
    $("mirror-start").hidden = on;
    $("stop-camera").hidden = !on;
    this.onchange(on);
  }

  watch(now) {
    if (!this.on) return;
    requestAnimationFrame((t) => this.watch(t));
    const video = $("video");
    if (video.readyState < 2 || video.currentTime === this.lastVideoTime) return;
    this.lastVideoTime = video.currentTime;
    try {
      const frame = this.tracker.detect(video, now);
      this.draw(frame);
      let light;
      if (now - this.lightAt > LIGHT_EVERY_MS) {
        this.lightAt = now;
        light = brightness(video);
      }
      this.onframe(frame, light);
    } catch (error) {
      console.error(error);
      this.stop(`Tracking stopped. ${error.message}`);
    }
  }

  draw(frame) {
    const { ctx, width, height } = fitCanvas($("overlay"));
    const h = Math.min(height, width / frame.aspect);
    const w = h * frame.aspect;
    const project = (p) => ({ x: (width + w) / 2 - p.x * h, y: (height - h) / 2 + p.y * h, z: p.z * h });
    for (const side of ["Left", "Right"]) {
      if (frame.hands[side]) drawSkeleton(ctx, frame.hands[side].points.map(project), SIDE_COLORS[side], Math.max(0.7, h / 620));
    }
  }
}
