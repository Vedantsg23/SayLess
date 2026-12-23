// landing.js
// Everything around the studio: the 3D signer, scroll scenes and page motion.
// The letters the signer spells are read back by the studio's own classifier.

import { createSigner, PALM, Speller } from "./signer.js";
import { placeHand, POSES } from "./hand-model.js";
import { scoreShapes } from "./static-classifier.js";
import { normalizeHand } from "./features.js";
import { drawSkeleton, drawSolidHand, fitCanvas } from "./overlay.js";
import { BUILT_IN_PACKS } from "./language-packs.js";
import { BUILT_IN_WORDS } from "./lstm-model.js";
import { loadAlphabet, toLetters, WordSpeller } from "./spelling.js";
import { openStudio } from "./studio-window.js";

const $ = (id) => document.getElementById(id);
const all = (selector, root = document) => [...root.querySelectorAll(selector)];
const still = matchMedia("(prefers-reduced-motion: reduce)");
const narrow = matchMedia("(max-width: 820px)");
const clamp = (v, lo = 0, hi = 1) => Math.max(lo, Math.min(hi, v));
const lerp = (a, b, t) => a + (b - a) * t;
const ease = (t) => t * t * (3 - 2 * t);
/** Progress of `v` through a range, eased. */
const phase = (v, from, to) => ease(clamp((v - from) / (to - from)));
const element = (tag, className = "", ...children) => {
  const el = document.createElement(tag);
  el.className = className;
  el.append(...children);
  return el;
};

/* ---------- Text effects ---------- */

for (const el of all("[data-roll]")) {
  const text = el.textContent;
  const roll = element("span", "roll");
  roll.setAttribute("aria-hidden", "true");
  [...text].forEach((c, i) => {
    const span = element("span", "", c);
    span.dataset.c = c;
    span.style.setProperty("--i", i);
    roll.append(span);
  });
  el.replaceChildren(element("span", "sr", text), roll);
}

/** Swaps the text of a .rollbox by rolling the old line up and out. */
function rollTo(el, text) {
  if (el.dataset.text === text) return;
  el.dataset.text = text;
  if (still.matches || !el.animate) {
    el.textContent = text;
    return;
  }
  const old = element("span", "", el.textContent);
  const next = element("span", "", text);
  el.replaceChildren(next);
  const timing = { duration: 520, easing: "cubic-bezier(.2,.7,.1,1)" };
  next.animate([{ transform: "translateY(105%)" }, { transform: "none" }], timing);
  old.style.position = "absolute";
  el.style.position = "relative";
  old.style.inset = "0 auto auto 0";
  old.style.whiteSpace = "nowrap";
  el.prepend(old);
  old.animate([{ transform: "none" }, { transform: "translateY(-105%)" }], timing).finished.then(() => old.remove(), () => old.remove());
}

/** Wraps each rendered line in a mask so lines can rise into place. */
function splitLines(el) {
  const source = [...el.childNodes].flatMap((node) => {
    const accent = node.nodeType === 1;
    return node.textContent.split(/\s+/).filter(Boolean).map((word) => {
      const span = element(accent ? "em" : "span", "", word);
      return span;
    });
  });
  if (!source.length) return;
  el.setAttribute("aria-label", el.textContent.trim());
  el.setAttribute("role", el.tagName === "P" ? "paragraph" : "heading");
  if (el.tagName !== "P") el.setAttribute("aria-level", el.tagName[1]);
  el.replaceChildren(...source.flatMap((w) => [w, " "]));
  const lines = [];
  let top = null;
  for (const word of source) {
    if (top === null || Math.abs(word.offsetTop - top) > 4) {
      top = word.offsetTop;
      lines.push([]);
    }
    lines.at(-1).push(word);
  }
  el.replaceChildren(...lines.map((words, i) => {
    const line = element("span", "line", ...words.flatMap((w) => [w, " "]));
    line.style.setProperty("--l", i);
    const mask = element("span", "line-mask", line);
    mask.setAttribute("aria-hidden", "true");
    return mask;
  }));
}

const lineSources = new Map(all("[data-lines]").map((el) => [el, el.innerHTML]));
function layLines() {
  for (const [el, html] of lineSources) {
    el.innerHTML = html;
    splitLines(el);
  }
}

const entrance = new IntersectionObserver((entries) => {
  for (const e of entries) {
    if (!e.isIntersecting) continue;
    e.target.classList.add("in");
    entrance.unobserve(e.target);
  }
}, { threshold: 0.18 });

const statement = document.querySelector("[data-words]");
const words = statement.textContent.trim().split(/\s+/).map((word) => element("span", "", word));
statement.replaceChildren(...words.flatMap((w, i) => (i ? [" ", w] : [w])));

/* ---------- 3D signer ---------- */

// Letters the static classifier can really read, so the match shown beside them is true.
const speller = new Speller(["V", "O", "I", "L", "A"]);
const pointer = { x: 0, y: 0, sx: 0, sy: 0, over: 0, hover: false };
let signer = null;
let takePrint = false;
let printed = 0;
let autoPrinted = false;

addEventListener("pointermove", (e) => {
  pointer.x = e.clientX / innerWidth - 0.5;
  pointer.y = e.clientY / innerHeight - 0.5;
}, { passive: true });

const stage = $("hero-stage");
stage.addEventListener("pointerenter", () => { pointer.hover = true; });
stage.addEventListener("pointerleave", () => { pointer.hover = false; });
stage.addEventListener("click", () => { takePrint = true; });

function eject(shot, letter, place) {
  const picture = element("canvas");
  picture.width = 320;
  picture.height = 400;
  const { canvas } = signer;
  const side = canvas.height * 0.62;
  picture.getContext("2d").drawImage(canvas, shot.x * canvas.width - side * 0.4, shot.y * canvas.height - side * 0.5, side * 0.8, side, 0, 0, 320, 400);
  const print = element("div", "print", picture, `${letter}, frame ${++printed}`);
  print.style.setProperty("--x", place[0]);
  print.style.setProperty("--y", place[1]);
  print.style.setProperty("--r", `${place[2]}deg`);
  $("prints").append(print);
  while ($("prints").children.length > 5) $("prints").firstChild.remove();
}

let hudState = "";
function updateHud(pose, letter) {
  // Same points, same classifier as the studio.
  const score = scoreShapes({ points: placeHand(pose) })[letter] ?? 0;
  const percent = Math.round(score * 100);
  $("needle").style.transform = `translateX(${(score * ($("ruler").clientWidth - 2)).toFixed(1)}px)`;
  const next = `${letter}${percent}`;
  if (next === hudState) return;
  hudState = next;
  rollTo($("hero-letter"), letter);
  $("hero-match").textContent = `${percent}%`;
}

const blinkAt = (time) => {
  const t = time % 3700;
  return t < 150 ? Math.sin((t / 150) * Math.PI) : 0;
};

function drawHero(time) {
  const p = scenes.hero.value;
  const box = { width: stage.clientWidth, height: stage.clientHeight };
  signer.resize(box.width, box.height);
  pointer.sx = lerp(pointer.sx, pointer.x, 0.07);
  pointer.sy = lerp(pointer.sy, pointer.y, 0.07);
  pointer.over = lerp(pointer.over, pointer.hover ? 1 : 0, 0.1);

  const clock = still.matches ? 700 : time;
  const spelled = speller.at(clock);
  updateHud(spelled.pose, spelled.letter);

  const tall = box.width < box.height;
  const aside = phase(p, 0.16, 0.42);
  const dive = phase(p, 0.76, 0.98);
  const palm = signer.arms.Right.points[9];
  const view = {
    x: lerp(lerp(tall ? -0.12 : -0.06, tall ? -0.12 : 0, aside), palm.x, dive),
    y: lerp(lerp(tall ? 0.98 : 1.2, tall ? 1.0 : 1.32, aside), palm.y, dive),
    z: lerp(0, palm.z, dive),
    distance: lerp(lerp(tall ? 6.3 : 4.7, tall ? 6 : 4, aside), 0.55, dive),
    yaw: pointer.sx * 0.35 * (1 - dive) - 0.32 * aside * (1 - dive),
    pitch: -pointer.sy * 0.12 * (1 - dive),
    shiftX: tall ? 0 : 0.21 * aside * (1 - dive),
    shiftY: lerp(tall ? 0 : -0.13, tall ? 0.16 : 0, aside) * (1 - dive)
  };
  signer.render({
    time: clock, view, dotsOpacity: Math.max(pointer.over * (1 - aside), phase(p, 0.7, 0.8)),
    right: { pose: spelled.pose, wrist: [-0.47 + pointer.sx * 0.05, 1.16 + Math.sin(clock / 1300) * 0.012, 0.44], rotation: [0, pointer.sx * 0.3, 0.04] },
    left: { rotation: [Math.PI, 1.2, 0], wrist: [0.52, 0.16 + Math.sin(clock / 1100) * 0.005, 0.1] },
    face: { yaw: pointer.sx * 0.6, pitch: pointer.sy * 0.28, tilt: Math.sin(clock / 2300) * 0.04, blink: blinkAt(clock), brow: pointer.over * 0.7 }
  });

  const automatic = p > 0.4 && !autoPrinted;
  if (takePrint || automatic) {
    const shot = { x: 0.5 + view.shiftX - 0.04, y: 0.52 };
    if (automatic) {
      autoPrinted = true;
      eject(shot, spelled.letter, tall ? ["18vw", "-34vh", 7] : ["-9vw", "17vh", -4]);
    } else {
      const side = printed % 2 ? 1 : -1;
      eject(shot, spelled.letter, [`calc(-50% + ${side * (17 + Math.random() * 7)}vw)`, `${Math.random() * 16 - 14}vh`, side * (4 + Math.random() * 8)]);
      stage.classList.remove("flash");
      void stage.offsetWidth;
      stage.classList.add("flash");
      if (!still.matches) speller.skip(clock);
    }
    takePrint = false;
  }
}

function drawFooter(time) {
  const box = $("footer-stage");
  signer.resize(box.clientWidth, box.clientHeight);
  pointer.sx = lerp(pointer.sx, pointer.x, 0.07);
  pointer.sy = lerp(pointer.sy, pointer.y, 0.07);
  const swing = still.matches ? 0.3 : Math.sin(time / 260);
  signer.render({
    time, view: { y: 1.24, distance: 4.4, yaw: 0.12 + pointer.sx * 0.2, shiftY: -0.04 },
    right: { pose: POSES["OPEN PALM"], wrist: [-0.52 + swing * 0.07, 1.34, 0.4], rotation: [0, 0, -swing * 0.32] },
    face: { yaw: 0.1 + pointer.sx * 0.5, pitch: pointer.sy * 0.2, tilt: swing * 0.03, blink: blinkAt(time), smile: 1.25 }
  });
}

/* ---------- Spelling a visitor's word ---------- */

const spell = { word: "", alphabet: null, how: {}, speller: null, clock: 0, last: 0, shown: -1, paused: still.matches, slow: false };
const spellStage = $("spell-stage");

function setWord(text) {
  spell.word = toLetters(text);
  spell.clock = 0;
  spell.shown = -1;
  spell.speller = spell.alphabet && spell.word ? new WordSpeller(spell.alphabet, spell.word) : null;
  $("spell-letters").replaceChildren(...[...spell.word].map((letter, i) => {
    const button = element("button", "", letter);
    button.type = "button";
    button.setAttribute("aria-label", `Show ${letter}`);
    button.addEventListener("click", () => {
      if (!spell.speller) return;
      spell.clock = spell.speller.startOf(i);
      showLetter(i);
    });
    return button;
  }));
  if (!spell.word) {
    $("spell-now").textContent = "";
    $("spell-how").textContent = "Type a word with the letters A to Z.";
  }
}

function showLetter(index) {
  if (index === spell.shown) return;
  spell.shown = index;
  [...$("spell-letters").children].forEach((button, i) => {
    if (i === index) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  });
  const letter = spell.word[index];
  rollTo($("spell-now"), letter);
  $("spell-how").textContent = spell.how[letter];
}

async function loadSpelling() {
  if (spell.alphabet) return;
  try {
    const [alphabet, { ASL_LETTERS }] = await Promise.all([loadAlphabet(), import("./lessons.js")]);
    Object.assign(spell, { alphabet, how: ASL_LETTERS });
    setWord($("spell-input").value);
  } catch (error) {
    console.error(error);
    $("spell-how").textContent = "The alphabet could not be loaded. Check your connection, then type again.";
  }
}

function setSpellToggles() {
  $("spell-pause").textContent = spell.paused ? "Play" : "Pause";
  $("spell-slow").setAttribute("aria-pressed", String(spell.slow));
}
$("spell-input").addEventListener("input", (e) => {
  setWord(e.target.value);
  loadSpelling();
});
$("spell-form").addEventListener("submit", (e) => {
  e.preventDefault();
  setWord($("spell-input").value);
});
$("spell-pause").addEventListener("click", () => {
  spell.paused = !spell.paused;
  setSpellToggles();
});
$("spell-slow").addEventListener("click", () => {
  spell.slow = !spell.slow;
  setSpellToggles();
});
setSpellToggles();
setWord($("spell-input").value);

const RESTING = { pose: POSES["OPEN PALM"], move: [0, 0, 0] };

function drawSpell(time) {
  // A tab that was in the background picks up where it stopped.
  const passed = Math.min(100, time - spell.last);
  spell.last = time;
  if (spell.speller && !spell.paused) spell.clock = (spell.clock + passed * (spell.slow ? 0.45 : 1)) % spell.speller.length;
  const now = spell.speller?.at(spell.clock) ?? RESTING;
  if (spell.speller) showLetter(now.index);

  const box = { width: spellStage.clientWidth, height: spellStage.clientHeight };
  if (!signer) {
    const { ctx, width, height } = fitCanvas($("spell-flat"));
    const size = height * 0.24;
    drawSolidHand(ctx, placeHand({ roll: 0, ...now.pose }, { x: width * (width > 820 ? 0.72 : 0.5) + now.move[0] * size, y: height * 0.5 - now.move[1] * size, size }));
    return;
  }
  signer.resize(box.width, box.height);
  pointer.sx = lerp(pointer.sx, pointer.x, 0.07);
  pointer.sy = lerp(pointer.sy, pointer.y, 0.07);
  const tall = box.width < box.height * 1.1;
  signer.render({
    time, view: { x: tall ? -0.2 : -0.12, y: tall ? 1.37 : 1.42, distance: 3.2, yaw: pointer.sx * 0.3, pitch: -pointer.sy * 0.1, shiftX: tall ? 0 : 0.2 },
    right: { pose: now.pose, wrist: [-0.44 + now.move[0] * PALM, 1.24 + now.move[1] * PALM, 0.48], rotation: [0, 0, 0] },
    face: { yaw: -0.12 + pointer.sx * 0.4, pitch: 0.04 + pointer.sy * 0.2, tilt: Math.sin(time / 2300) * 0.03, blink: blinkAt(time), smile: 1.15 }
  });
}

/* ---------- Hero scroll scene ---------- */

const heroType = $("hero-type");
const outgoing = all("[data-hero-out]");
const about = all("[data-about]");
let typeBox = null;

function measureType() {
  const old = heroType.style.transform;
  heroType.style.transform = "none";
  const rect = heroType.getBoundingClientRect();
  const pin = heroType.parentElement.getBoundingClientRect();
  const brand = $("brand").firstElementChild.getBoundingClientRect();
  typeBox = { x: rect.left - pin.left, y: rect.top - pin.top, w: rect.width, h: rect.height, tx: brand.left, ty: brand.top, tw: brand.width, th: brand.height };
  heroType.style.transform = old;
}

function layHero(p) {
  const shrink = phase(p, 0.02, 0.24);
  const scale = lerp(1, typeBox.tw / typeBox.w, shrink);
  const x = lerp(0, typeBox.tx - typeBox.x, shrink);
  const y = lerp(0, typeBox.ty + typeBox.th / 2 - (typeBox.h * (typeBox.tw / typeBox.w)) / 2 - typeBox.y, shrink);
  heroType.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
  // The large type hands over to the fixed brand once they line up.
  $("brand").classList.toggle("on", shrink >= 1);
  heroType.style.visibility = shrink >= 1 ? "hidden" : "";

  const leave = phase(p, 0.02, 0.13);
  for (const el of outgoing) {
    el.style.opacity = 1 - leave;
    el.style.transform = `translateY(${-40 * leave}px)`;
    el.style.visibility = leave >= 1 ? "hidden" : "";
  }
  about.forEach((el, i) => {
    const enter = phase(p, 0.26 + i * 0.035, 0.4 + i * 0.035);
    const exit = phase(p, 0.68, 0.78);
    const shown = enter * (1 - exit);
    el.style.opacity = shown;
    el.style.visibility = shown > 0.01 ? "visible" : "hidden";
    el.style.transform = `translateY(${(1 - enter) * 40 - exit * 40}px)`;
  });
  $("prints").style.opacity = 1 - phase(p, 0.7, 0.78);
  $("hero-wash").style.opacity = phase(p, 0.9, 0.995);
}

/* ---------- Smoothed scroll values ---------- */

/** 0 when a tall section reaches the top of the screen, 1 when it is about to leave. */
const pinned = (el) => () => {
  const r = el.getBoundingClientRect();
  return clamp(-r.top / Math.max(1, r.height - innerHeight));
};
const scenes = {
  hero: { read: pinned($("top")), apply: layHero, value: 0 },
  how: {
    read: pinned($("how")), value: 0,
    apply: (v) => {
      if (narrow.matches) return;
      const track = $("h-track");
      track.style.transform = `translateX(${-v * (track.scrollWidth - innerWidth)}px)`;
      for (const media of mediaBoxes) {
        const r = media.parentElement.getBoundingClientRect();
        media.style.transform = `translateX(${clamp(r.left / innerWidth, -1, 1) * -8}%)`;
      }
    }
  },
  invite: {
    value: 0,
    read: () => {
      const r = $("invite-window").parentElement.getBoundingClientRect();
      return clamp((innerHeight - r.top) / Math.min(r.height, innerHeight * 1.1));
    },
    apply: (v) => { $("invite-window").style.transform = `scale(${lerp(0.72, 1, ease(v))})`; }
  },
  timeline: {
    value: 0,
    read: () => {
      const r = $("tl").getBoundingClientRect();
      return clamp((innerHeight * 0.62 - r.top) / r.height);
    },
    apply: (v) => {
      $("tl-fill").style.transform = `scaleY(${v})`;
      $("tl-node").style.top = `${v * 100}%`;
    }
  }
};

/* ---------- How it works visuals ---------- */

const PALE = "#e9f6fe";
const LABELS = ["HELLO", "THANK YOU", "PLEASE", "HELP", "(NO SIGN)"];

function wavePoints(time, w, h, scale = 0.27) {
  const t = time / 520;
  return placeHand(POSES["OPEN PALM"], { x: w / 2 + Math.sin(t) * w * 0.1, y: h * 0.52, size: Math.min(w, h) * scale, roll: -Math.sin(t) * 14 });
}

const visuals = [
  function hand(ctx, w, h, time) {
    const points = wavePoints(time, w, h);
    drawSolidHand(ctx, points);
    drawSkeleton(ctx, points, PALE, 1.4);
  },
  function numbers(ctx, w, h, time) {
    const vector = normalizeHand(wavePoints(time, w, h));
    const cell = Math.min((w * 0.72) / 9, (h * 0.7) / 7);
    const x0 = (w - cell * 9) / 2;
    const y0 = (h - cell * 7) / 2;
    ctx.font = `${Math.max(9, cell * 0.24)}px "Instrument Sans", sans-serif`;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    vector.forEach((v, i) => {
      const x = x0 + (i % 9) * cell;
      const y = y0 + Math.floor(i / 9) * cell;
      ctx.globalAlpha = 0.08 + Math.min(1, Math.abs(v)) * 0.8;
      ctx.fillStyle = v < 0 ? "#e9f6fe" : "#38bdf8";
      ctx.fillRect(x + 1, y + 1, cell - 2, cell - 2);
      ctx.globalAlpha = 1;
      ctx.fillStyle = Math.abs(v) > 0.45 ? "#04121f" : PALE;
      ctx.fillText(v.toFixed(2), x + cell / 2, y + cell / 2);
    });
  },
  function frames(ctx, w, h, time) {
    const rows = 5;
    const cell = h / rows;
    const flow = (time / 900) % 1;
    for (let i = -1; i <= rows; i++) {
      const moment = Math.floor(time / 900) - i;
      const y = (i + flow) * cell;
      const wide = Math.min(w * 0.5, cell * 1.5);
      ctx.strokeStyle = "rgba(233,246,254,0.4)";
      ctx.strokeRect((w - wide) / 2, y + cell * 0.05, wide, cell * 0.9);
      const t = moment * 0.9;
      drawSkeleton(ctx, placeHand(POSES["OPEN PALM"], { x: w / 2 + Math.sin(t) * wide * 0.16, y: y + cell * 0.54, size: cell * 0.36, roll: -Math.sin(t) * 16 }), "#7dd3fc", 0.7);
    }
  },
  function match(ctx, w, h, time) {
    const lead = Math.floor(time / 2600) % LABELS.length;
    const settle = ease(clamp((time % 2600) / 900));
    const score = (leader, i) => (i === leader ? 0.93 : 0.03 + 0.02 * ((i * 7) % 3));
    const row = Math.min(h * 0.12, 84);
    const y0 = (h - row * LABELS.length) / 2;
    const [x0, x1] = [w * 0.17, w * 0.83];
    ctx.font = `${Math.min(28, w * 0.044)}px "Host Grotesk", sans-serif`;
    ctx.textBaseline = "middle";
    LABELS.forEach((label, i) => {
      const v = lerp(score((lead + LABELS.length - 1) % LABELS.length, i), score(lead, i), settle);
      const y = y0 + i * row;
      ctx.fillStyle = v > 0.5 ? "#38bdf8" : "rgba(233,246,254,0.35)";
      ctx.fillRect(x0, y + row * 0.7, (x1 - x0) * v, 3);
      ctx.fillStyle = v > 0.5 ? "#ffffff" : "#a9d4ec";
      ctx.textAlign = "left";
      ctx.fillText(label, x0, y + row * 0.4);
      ctx.textAlign = "right";
      ctx.fillText(`${Math.round(v * 100)}%`, x1, y + row * 0.4);
    });
  },
  function sentence(ctx, w, h, time) {
    const gloss = ["ME", "STORE", "GO", "YESTERDAY"];
    const lines = ["I went to the", "store yesterday."];
    const clock = (still.matches ? 5000 : time) % 6500;
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.font = `${Math.min(21, w * 0.034)}px "Instrument Sans", sans-serif`;
    const gap = w * 0.03;
    const widths = gloss.map((g) => ctx.measureText(g).width);
    let x = (w - widths.reduce((a, b) => a + b, 0) - gap * 3) / 2;
    gloss.forEach((g, i) => {
      ctx.globalAlpha = clamp((clock - i * 350) / 250);
      ctx.fillStyle = "#7dd3fc";
      ctx.fillText(g, x + widths[i] / 2, h * 0.38);
      x += widths[i] + gap;
    });
    ctx.globalAlpha = 1;
    ctx.fillStyle = "#ffffff";
    const size = Math.min(58, w * 0.08);
    ctx.font = `${size}px "Host Grotesk", sans-serif`;
    let left = Math.round(clamp((clock - 1700) / 1300) * lines.join("").length);
    lines.forEach((line, i) => {
      ctx.fillText(line.slice(0, Math.max(0, left)), w / 2, h * 0.5 + i * size * 1.15);
      left -= line.length;
    });
  }
];
const mediaBoxes = all("[data-visual]");

/* ---------- Slider ---------- */

const SLIDES = [
  ["letters", "Held letters", "Fingerspelling, read from a single still hand."],
  ["motion", "Moving signs", "Words that live in the path a hand takes."],
  ["two-hands", "Two hands", "British, Australian and Indian vowels touch fingertip to fingertip."],
  ["face", "Faces", "Raised brows ask, a head shake says no."],
  ["yours", "Your own signs", "Record a pose or a movement, and it joins the pack."]
];
const slider = $("signs");
const thumb = $("next-thumb");
const thumbAt = { x: 0, y: 0, tx: 0, ty: 0, follow: false };
let slide = 0;
let sliding = false;
const picture = (name) => Object.assign(new Image(), { src: `assets/scenes/${name}.webp`, alt: "", draggable: false });

function restThumb() {
  thumbAt.follow = false;
  thumbAt.tx = slider.clientWidth - thumb.offsetWidth - Math.min(96, Math.max(20, innerWidth * 0.05));
  thumbAt.ty = slider.clientHeight - thumb.offsetHeight - innerHeight * 0.07;
}

slider.addEventListener("pointermove", (e) => {
  if (e.pointerType !== "mouse") return;
  const r = slider.getBoundingClientRect();
  thumbAt.follow = true;
  thumbAt.tx = clamp(e.clientX - r.left - thumb.offsetWidth / 2, 0, r.width - thumb.offsetWidth);
  thumbAt.ty = clamp(e.clientY - r.top - thumb.offsetHeight / 2, 0, r.height - thumb.offsetHeight);
});
slider.addEventListener("pointerleave", restThumb);

function showNext() {
  if (sliding) return;
  sliding = true;
  slide = (slide + 1) % SLIDES.length;
  const [name, title, text] = SLIDES[slide];
  const image = picture(name);
  const { width, height } = slider.getBoundingClientRect();
  const [w, h] = [thumb.offsetWidth, thumb.offsetHeight];
  const from = `inset(${thumbAt.y}px ${width - thumbAt.x - w}px ${height - thumbAt.y - h}px ${thumbAt.x}px)`;
  $("slides").append(image);
  thumb.style.opacity = 0;
  rollTo($("slide-index"), String(slide + 1).padStart(2, "0"));
  rollTo($("slide-title"), title);
  rollTo($("slide-text"), text);
  $("slide-live").textContent = `${slide + 1} of ${SLIDES.length}: ${title}. ${text}`;
  const done = () => {
    while ($("slides").children.length > 1) $("slides").firstChild.remove();
    thumb.querySelector("img").src = `assets/scenes/${SLIDES[(slide + 1) % SLIDES.length][0]}.webp`;
    thumb.style.opacity = "";
    sliding = false;
  };
  const grow = image.animate([{ clipPath: from, scale: 1.15 }, { clipPath: "inset(0px)", scale: 1 }], {
    duration: still.matches ? 1 : 950, easing: "cubic-bezier(.7,0,.2,1)"
  });
  grow.finished.then(done, done);
}
slider.addEventListener("click", showNext);
$("slides").append(picture(SLIDES[0][0]));
thumb.querySelector("img").src = `assets/scenes/${SLIDES[1][0]}.webp`;

/* ---------- Rolling digits ---------- */

const facts = all(".fact");
const strips = all("#digit-mask g");
const factImages = all("#digits image");
const FACT_DIGITS = ["21", "30", "08", "00"];
let fact = -1;
function layFacts() {
  const next = Math.max(0, facts.findLastIndex((f) => f.getBoundingClientRect().top < innerHeight * 0.5));
  if (next === fact) return;
  fact = next;
  strips.forEach((g, i) => { g.style.transform = `translateY(${-100 * Number(FACT_DIGITS[fact][i])}px)`; });
  factImages.forEach((image, i) => image.classList.toggle("on", i === fact));
}

/* ---------- Language deck ---------- */

const FAN = [0, 5.4, -4.4, 6.8];
/** What a pack can read at once, or what is waiting to be recorded. */
const startingWords = ({ code, words }) => {
  const ready = BUILT_IN_WORDS[code];
  if (!ready) return `Starts with ${words.slice(0, 5).join(", ")} ready to record.`;
  if (ready.length < 8) return `Reads ${ready.join(", ")} from the start.`;
  return `Reads ${ready.length} words from the start, such as ${words.filter((word) => ready.includes(word)).slice(0, 5).join(", ")}.`;
};

const cards = BUILT_IN_PACKS.map((pack) => {
  const image = Object.assign(new Image(), { src: `assets/scenes/pack-${pack.code.toLowerCase()}.webp`, alt: "", loading: "lazy", width: 640, height: 800 });
  const use = element("button", "button", `Use ${pack.code}`);
  use.type = "button";
  use.addEventListener("click", (e) => {
    e.stopPropagation();
    openStudio(`studio.html#pack=${pack.code}&start=camera`);
  });
  const meta = element("div", "pack-meta", element("b", "", pack.code), `${pack.handedness}, ${pack.locales.join(", ")}`);
  const body = element("div", "", element("h3", "", pack.name), element("p", "", `${pack.region}. ${startingWords(pack)}`), element("footer", "", use, meta));
  const card = element("article", "pack-card", image, body);
  $("deck").append(card);
  return card;
});
let front = 0;
let dealing = false;

function layDeck() {
  cards.forEach((card, i) => {
    const place = (i - front + cards.length) % cards.length;
    card.style.transform = `rotate(${FAN[Math.min(place, 3)]}deg)`;
    card.style.zIndex = cards.length - place;
    card.style.opacity = place > 3 ? 0 : 1;
    card.classList.toggle("front", place === 0);
    card.inert = place !== 0;
  });
  rollTo($("deck-count"), String(front + 1).padStart(2, "0"));
}

async function turnDeck(by) {
  if (dealing) return;
  dealing = true;
  const next = (front + by + cards.length) % cards.length;
  // Forward throws the top card aside, back pulls the last one in over it.
  const moving = cards[by > 0 ? front : next];
  const aside = { transform: `translate(${by > 0 ? 72 : -72}%, -8%) rotate(${by * 14}deg)` };
  const timing = { duration: still.matches ? 1 : 480, easing: "cubic-bezier(.7,0,.2,1)" };
  const resting = { transform: getComputedStyle(moving).transform };
  await moving.animate([resting, aside], { ...timing, fill: "forwards" }).finished.catch(() => {});
  front = next;
  layDeck();
  moving.getAnimations().forEach((a) => a.cancel());
  await moving.animate([aside, { transform: moving.style.transform }], timing).finished.catch(() => {});
  dealing = false;
}
$("deck").addEventListener("click", () => turnDeck(1));
$("deck-next").addEventListener("click", () => turnDeck(1));
$("deck-prev").addEventListener("click", () => turnDeck(-1));

/* ---------- Notes ---------- */

const notes = $("notes");
function layNotes() {
  $("notes-prev").disabled = notes.scrollLeft < 4;
  $("notes-next").disabled = notes.scrollLeft > notes.scrollWidth - notes.clientWidth - 4;
}
const turnNotes = (by) => notes.scrollBy({ left: by * (notes.children[1].offsetLeft - notes.children[0].offsetLeft), behavior: still.matches ? "auto" : "smooth" });
$("notes-prev").addEventListener("click", () => turnNotes(-1));
$("notes-next").addEventListener("click", () => turnNotes(1));
notes.addEventListener("scroll", layNotes, { passive: true });
new ResizeObserver(layNotes).observe(notes);

/* ---------- Navigation ---------- */

const navLinks = all("[data-nav]");
const sections = all("[data-section]");
let current = "";
let lastTone = "";

function layNav() {
  const middle = innerHeight * 0.45;
  const active = sections.findLast((s) => s.getBoundingClientRect().top < middle)?.dataset.section ?? "top";
  if (active !== current) {
    current = active;
    navLinks.forEach((a) => {
      const on = a.dataset.nav === active;
      a.classList.toggle("on", on);
      if (on) a.setAttribute("aria-current", "true");
      else a.removeAttribute("aria-current");
    });
  }
  // Follows the open label while it expands.
  const link = navLinks.find((a) => a.dataset.nav === active);
  if (link?.offsetWidth) {
    const marker = $("pill-active").style;
    marker.width = `${lerp(parseFloat(marker.width) || link.offsetWidth, link.offsetWidth, 0.25)}px`;
    marker.transform = `translateX(${(layNav.x = lerp(layNav.x ?? link.offsetLeft, link.offsetLeft, 0.18))}px)`;
  }
  const line = 50;
  const under = all("main > section, .footer-wrap").findLast((s) => s.getBoundingClientRect().top <= line);
  if (document.body.dataset.at !== under?.id) document.body.dataset.at = under?.id ?? "";
  const washed = under?.id === "top" && scenes.hero.value > 0.95;
  const tone = under?.dataset.tone === "dark" && !washed ? "dark" : "light";
  if (menuButton.getAttribute("aria-expanded") === "true") return;
  if (tone !== lastTone) document.body.dataset.tone = lastTone = tone;
}

const menuButton = $("menu-button");
function setMenu(open) {
  $("menu").classList.toggle("open", open);
  $("menu").inert = !open;
  menuButton.setAttribute("aria-expanded", String(open));
  menuButton.setAttribute("aria-label", open ? "Close menu" : "Open menu");
  document.body.style.overflow = open ? "hidden" : "";
  document.body.dataset.tone = lastTone = open ? "dark" : "";
}
menuButton.addEventListener("click", () => setMenu(menuButton.getAttribute("aria-expanded") !== "true"));
all("#menu a").forEach((a) => a.addEventListener("click", () => setMenu(false)));
addEventListener("keydown", (e) => { if (e.key === "Escape") setMenu(false); });

/* ---------- Cursor frame ---------- */

const frame = $("cursor-frame");
const box = { x: 0, y: 0, w: 26, h: 26 };
const mouse = { x: 0, y: 0, target: null };
if (matchMedia("(pointer: fine)").matches) {
  addEventListener("pointermove", (e) => {
    Object.assign(mouse, { x: e.clientX, y: e.clientY, target: e.target.closest?.("[data-frame]") });
    frame.style.opacity = e.target.closest?.(".slider") ? 0 : 1;
  }, { passive: true });
  document.documentElement.addEventListener("pointerleave", () => { frame.style.opacity = 0; });
}
function layCursor() {
  const r = mouse.target?.getBoundingClientRect();
  const to = r ? { x: r.left - 5, y: r.top - 5, w: r.width + 10, h: r.height + 10 } : { x: mouse.x - 13, y: mouse.y - 13, w: 26, h: 26 };
  for (const k of ["x", "y", "w", "h"]) box[k] = lerp(box[k], to[k], 0.22);
  frame.style.transform = `translate(${box.x}px, ${box.y}px)`;
  frame.style.width = `${box.w}px`;
  frame.style.height = `${box.h}px`;
}

/* ---------- Frame loop ---------- */

const visible = new Set();
const watch = new IntersectionObserver((entries) => {
  for (const e of entries) visible[e.isIntersecting ? "add" : "delete"](e.target);
});
new IntersectionObserver((entries, near) => {
  if (!entries.some((e) => e.isIntersecting)) return;
  near.disconnect();
  loadSpelling();
}, { rootMargin: "100%" }).observe(spellStage);
[$("top"), $("footer"), spellStage, slider, ...mediaBoxes].forEach((el) => watch.observe(el));

function loop(time) {
  requestAnimationFrame(loop);
  for (const scene of Object.values(scenes)) {
    const target = scene.read();
    const next = still.matches || Math.abs(target - scene.value) < 0.0002 ? target : lerp(scene.value, target, 0.13);
    if (next === scene.value && scene.drawn) continue;
    scene.value = next;
    scene.drawn = true;
    scene.apply(next);
  }
  const box = statement.getBoundingClientRect();
  const read = clamp((innerHeight * 0.85 - box.top) / (box.height + innerHeight * 0.32));
  words.forEach((w, i) => w.classList.toggle("on", read * words.length > i));
  layFacts();
  layNav();
  layCursor();

  const home = visible.has($("top")) ? stage : visible.has(spellStage) ? spellStage : visible.has($("footer")) ? $("footer-stage") : null;
  if (signer && home && signer.canvas.parentElement !== home) home.append(signer.canvas);
  if (home === spellStage) drawSpell(time);
  else if (signer && home === stage) drawHero(time);
  else if (signer && home) drawFooter(time);
  if (visible.has(slider)) {
    thumbAt.x = lerp(thumbAt.x, thumbAt.tx, 0.14);
    thumbAt.y = lerp(thumbAt.y, thumbAt.ty, 0.14);
    thumb.style.transform = `translate(${thumbAt.x}px, ${thumbAt.y}px)`;
  }
  for (const canvas of mediaBoxes) {
    if (!visible.has(canvas)) continue;
    const { ctx, width, height } = fitCanvas(canvas);
    ctx.save();
    visuals[Number(canvas.dataset.visual)](ctx, width, height, still.matches ? 700 : time);
    ctx.restore();
  }
}

let lastWidth = innerWidth;
addEventListener("resize", () => {
  measureType();
  for (const scene of Object.values(scenes)) scene.drawn = false;
  restThumb();
  // Mobile browsers resize when the address bar hides. Only width changes line breaks.
  if (innerWidth === lastWidth) return;
  lastWidth = innerWidth;
  layLines();
});

async function start() {
  document.body.classList.add("loading");
  const patience = new Promise((resolve) => setTimeout(resolve, 6000));
  const build = createSigner({ look: "sky" }).then((s) => { signer = s; }).catch((error) => {
    console.warn("The 3D signer could not start, showing a picture instead:", error);
    stage.classList.add("flat");
    $("spell-flat").hidden = false;
  });
  await Promise.race([Promise.all([document.fonts?.ready, build]), patience]);
  measureType();
  layLines();
  layDeck();
  restThumb();
  thumbAt.x = thumbAt.tx;
  thumbAt.y = thumbAt.ty;
  requestAnimationFrame(loop);
  $("loader").classList.add("done");
  document.body.classList.remove("loading");
  all("[data-reveal], [data-lines], .tl-item, .h-card").forEach((el) => entrance.observe(el));
}
start();
