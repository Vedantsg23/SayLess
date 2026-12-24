import assert from "node:assert/strict";
import { test } from "node:test";
import { buildSentence } from "../sentence-rules.js";

const check = (rows) => {
  for (const [gloss, expected, cue] of rows) assert.equal(buildSentence(gloss, cue), expected, gloss);
};

test("signing order becomes English order", () => check([
  ["ME STORE GO YESTERDAY", "I went to the store yesterday."],
  ["ME WATER WANT", "I want some water."],
  ["ME/MY WANT GO HOME", "I want to go home."],
  ["WE GO STORE BUY FOOD", "We go to the store to buy some food."],
  ["ME BOOK READ", "I read a book."],
  ["ME/MY WANT MORE FOOD", "I want more food."]
]));

test("tense, helpers and describing words", () => check([
  ["TOMORROW ME/MY GO SCHOOL", "I will go to school tomorrow."],
  ["BABY SLEEP NOW", "The baby is sleeping now."],
  ["WE HAPPY YESTERDAY", "We were happy yesterday."],
  ["ME CAN HELP YOU", "I can help you."],
  ["HE/SHE HUNGRY", "They are hungry."],
  ["MOM GO WORK TODAY", "My mom goes to work today."]
]));

test("the same sign means I or my", () => check([
  ["ME/MY MOM SICK", "My mom is sick."],
  ["ME/MY TIRED", "I am tired."],
  ["ME NAME VED", "My name is Ved."]
]));

test("questions and negatives, from words or the face", () => check([
  ["BATHROOM WHERE", "Where is the bathroom?"],
  ["YOU WANT WHAT", "What do you want?"],
  ["HE/SHE GO WHERE", "Where do they go?"],
  ["YOU WANT COFFEE", "Do you want some coffee?", "question"],
  ["ME/MY NOT LIKE MILK", "I don't like milk."],
  ["ME LIKE COFFEE", "I don't like coffee.", "negation"]
]));

test("greetings, requests and single words", () => check([
  ["HELLO HOW YOU", "Hello, how are you?"],
  ["GOOD MORNING", "Good morning."],
  ["HELP ME PLEASE", "Help me, please."],
  ["ME FINE THANK YOU", "I am fine. Thank you."],
  ["NO", "No."],
  ["WATER", "Water."]
]));

test("people, amounts and reasons", () => check([
  ["MOM HELP ME", "My mom helps me."],
  ["TEACHER GIVE ME BOOK", "The teacher gives me a book."],
  ["MANY PEOPLE HUNGRY", "Many people are hungry."],
  ["ME HAVE MANY BOOK", "I have many books."],
  ["WE BUY GIFT GRANDMA", "We buy a gift for my grandma."],
  ["ME NOT GO SCHOOL BECAUSE ME SICK", "I don't go to school because I am sick."],
  ["YOU NAME WHAT", "What is your name?"],
  ["CAN YOU HELP ME", "Can you help me?"],
  ["SORRY ME FORGET", "Sorry, I forget."],
  ["ME WANT SAME", "I want the same."],
  ["HOW MANY BOOK YOU HAVE", "How many books do you have?"],
  ["ME CRY BECAUSE SAD", "I cry because I am sad."],
  ["COMPUTER WORK NOT", "The computer doesn't work."],
  ["ME PHONE WORK NOT", "My phone doesn't work."],
  ["ME HAVE NOTHING", "I have nothing."],
  ["NICE SEE YOU", "Nice to see you."],
  ["TIME GO HOME", "Time to go home."],
  ["ME EAT FIRST", "I eat first."]
]));

test("any mix of words gives a sentence, never an error", () => {
  const words = "ME/MY HE/SHE WE GO WANT EAT FINISH NOT GOOD SICK WATER STORE MOM NOW YESTERDAY WHAT WHERE HOW PLEASE HELLO THANK YOU MORE CAN XYZ THINK NAME BECAUSE ALL SAME POLICE SIT OUTSIDE YOU MANY TIME COMPUTER FIRST NOTHING".split(" ");
  for (const a of words) for (const b of words) for (const c of words) {
    const text = buildSentence(`${a} ${b} ${c}`);
    assert.match(text, /^\S.*[.?]$/, `${a} ${b} ${c}`);
    assert.doesNotMatch(text, /undefined|null|  | [.?,]/, `${a} ${b} ${c} -> ${text}`);
  }
});
