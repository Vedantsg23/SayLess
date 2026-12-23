import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { cleanGloss, glossToSentence } from "../gloss-translator.js";

const realFetch = globalThis.fetch;
afterEach(() => { globalThis.fetch = realFetch; });

test("letters merge, repeats collapse and a space ends a word", () => {
  assert.equal(cleanGloss(["C", "A", "T"]), "CAT");
  assert.equal(cleanGloss(["HELLO", "HELLO", "me", "V", "E", "D"]), "HELLO ME VED");
  assert.equal(cleanGloss(["H", "I", " ", "B", "O"]), "HI BO");
  assert.equal(cleanGloss(["B", "E", "L", "L"]), "BELL");
  assert.equal(cleanGloss(["あ", "い"]), "あい");
  assert.equal(cleanGloss(["是", "不"]), "是 不");
  assert.equal(cleanGloss([]), "");
});

test("offline: dictionary, then readable gloss", async () => {
  assert.equal(await glossToSentence(["ME", "STORE", "GO", "YESTERDAY"]), "I went to the store yesterday.");
  assert.equal(await glossToSentence(["WATER", "PLEASE"]), "Water please.");
  assert.equal(await glossToSentence(["HELP"], { nonManualCue: "question" }), "Help?");
  assert.equal(await glossToSentence(["谢谢"], { targetLocale: "zh-CN" }), "谢谢。");
});

test("a facial cue that changes the meaning skips the dictionary", async () => {
  assert.equal(await glossToSentence(["ME", "WATER", "WANT"], { nonManualCue: "negation" }), "Me water want.");
  assert.equal(await glossToSentence(["HELLO", "HOW", "YOU"], { nonManualCue: "question" }), "Hello, how are you?");
});

test("the server receives data only, and its failure falls back", async () => {
  let sent;
  globalThis.fetch = async (url, options) => {
    sent = JSON.parse(options.body);
    return Response.json({ sentence: " I need coffee. " });
  };
  const options = { sourceSignLang: "ISL", targetLocale: "en-IN", apiEndpoint: "/api/translate-gloss" };
  assert.equal(await glossToSentence(["ME", "COFFEE", "NEED"], options), "I need coffee.");
  assert.deepEqual(sent, { gloss: "ME COFFEE NEED", cue: "neutral", sourceSignLang: "ISL", targetLocale: "en-IN" });
  globalThis.fetch = async () => new Response("", { status: 500 });
  assert.equal(await glossToSentence(["ME", "COFFEE"], { ...options, nonManualCue: "question" }), "Me coffee?");
});
