import assert from "node:assert/strict";
import { test } from "node:test";
import { HandCaption } from "../overlay.js";

/** Records where the bubble is drawn. */
function canvas() {
  const calls = [];
  const ctx = new Proxy({ font: "" }, {
    get: (own, key) => {
      if (key === "calls") return calls;
      if (key === "measureText") return (text) => ({ width: text.length * parseFloat(own.font.split(" ")[1]) * 0.6 });
      return key in own ? own[key] : (...args) => calls.push([key, ...args]);
    },
    set: (own, key, value) => { own[key] = value; return true; }
  });
  return ctx;
}
const box = { left: 0, top: 40, width: 800, height: 560 };
const hand = (x, y) => [{ x: x - 50, y }, { x: x + 50, y: y + 150 }];
const bubble = (hands, text = "A") => {
  const ctx = canvas();
  new HandCaption().draw(ctx, hands, box, { text, kind: "static" });
  const [, x, y, width, height] = ctx.calls.find(([name]) => name === "roundRect");
  return { x, y, width, height };
};

test("the text sits above the hand, centred on it", () => {
  const b = bubble([hand(400, 300)]);
  assert.ok(b.y + b.height < 300);
  assert.ok(Math.abs(b.x + b.width / 2 - 400) < 1);
});

test("with two hands it sits above the middle of both", () => {
  const b = bubble([hand(200, 320), hand(600, 300)]);
  assert.ok(Math.abs(b.x + b.width / 2 - 400) < 1);
});

test("a hand at the top or the edge never pushes the text out of the picture", () => {
  for (const [x, y] of [[400, 45], [60, 45], [740, 45], [10, 300], [790, 300]]) {
    const b = bubble([hand(x, y)], "GOOD MORNING");
    assert.ok(b.x >= 0 && b.x + b.width <= 800 && b.y >= 40, `${x},${y}`);
  }
});
