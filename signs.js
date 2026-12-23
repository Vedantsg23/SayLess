// signs.js
// The moving signs this site can draw: which there are, whose recording each one
// comes from, and how to load them. Every sign is one file in assets/signs/<code>/,
// so a page only downloads the signs it shows.

import { handshape, spell } from "./lesson-player.js";

export const SOURCES = {
  popsign: { by: "PopSign ASL, Georgia Tech and the Deaf Professional Arts Network", license: "CC BY 4.0", url: "https://signdata.cc.gatech.edu" },
  signmatic: { by: "the SignMatic ASL Keypoint Dataset, Joe Elie Sarkis and Ali Mohamad Yaghi", license: "CC BY 4.0", url: "https://github.com/joeElieSarkis/signmatic-asl-realtime-recognition" },
  galt: { by: "the Studio Galt motion capture archive, whose signer is hearing", license: "CC0", url: "https://doi.org/10.5281/zenodo.24378054" },
  include: { by: "INCLUDE, AI4Bharat", license: "CC BY 4.0", url: "https://zenodo.org/records/4010759" },
  letters: { by: "public domain recordings of letters", url: "https://github.com/Vedantsg23/SayLess#credits-and-licenses" },
  drawn: { by: "a written description by SayLess, not a recording" }
};

/** "you, i=I|ME": the file, then the glosses it stands for when they differ from its name. */
const from = (by, list) => list.trim().split(/\s*,\s*/).flatMap((entry) => {
  const [id, names] = entry.split("=");
  return (names ?? id.toUpperCase().replaceAll("-", " ")).split("|").map((gloss) => [gloss, { id, by }]);
});

export const SIGNS = {
  ASL: Object.fromEntries([
    ...from("popsign", `
      hello, bye=GOODBYE, please, thank-you, yes, no, fine, happy, sad, sick, tired, angry, scared, hurt, hungry, thirsty,
      he-she=HE/SHE|IT|THEY, mother, father, sister, grandmother, grandfather, uncle, aunt, boy, girl, man, woman, people, person, doctor, nurse, police,
      who, where, when, why, how, want, need, go, like, finish, wait, read, watch, see, look, think, sit, stand, walk, run, ride, play, make, talk, say, show, listen, hear,
      open, close, stop, hurry, hate, wash, drive, find, write, draw, dance, sing, swim, sleep, drink, hug, cry, smile, fix, wake=WAKE UP, wish,
      today, tomorrow, yesterday, now, time, morning, night, tonight, day, later, after,
      home, store, bathroom, outside, room, kitchen, street, party, food, water, milk, apple, pizza, lunch, dinner, chicken, cheese, candy, juice,
      car, train, plane, bus, chair, table, door, window, shirt, shoe, hat, story, dog, cat, bird, fish, cow, horse, pig, duck, rain, snow, sun,
      red, orange, yellow, green, blue, black, white, hot, big, small, new, old, fast, slow, tall, short, quiet, loud, heavy, careful, dirty,
      can, will, must, should, not, if, more, many, same, every, all, some, first, last, up, down, that, children, phone`),
    ...from("signmatic", `you, i=I|ME, my, name, learn, nice, what, we, work, school, good, deaf, forget, again, have, help, live, book, hard, teacher, love, friend, give, eat, i-love-you`),
    ...from("galt", `
      and, sorry, understand, come, ask, answer, but, or, which, because, this, any, both, everyone, future, busy, different, easy, early, bad, better, best, beautiful, delicious, confused, cold,
      buy, cook, bring, take, start, clean, choose, count, copy, continue, celebrate, congratulate, communicate, appreciate, complain, arrive, call, break,
      baby, child, brother, cousin, boyfriend, birthday, christmas, city, country, class, college, church, computer, camera, bicycle, boat, box, ball, bed, couch, clothes, art, cost,
      animal, bread, banana, chocolate, cookie, coffee, breakfast, before, 0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10`),
    ...from("drawn", `your, his-her=HIS/HER, know, meet, sign, with`)
  ]),
  ISL: Object.fromEntries(from("include", `
    hello, how-are-you, thank-you, good-morning, good-afternoon, good-evening, good-night, i=I|ME|MY, you=YOU|YOUR, he=HE|HIS, she=SHE|HER, we, they=THEY|THEIR,
    mother, father, brother, sister, son, daughter, husband, wife, grandfather, grandmother, family, friend, man, woman, boy, girl, child, baby, neighbour,
    teacher, student, doctor, police, patient, lawyer, artist, waiter, manager, soldier, actor,
    today, tomorrow, yesterday, morning, afternoon, evening, night, time, hour, minute, week, month, year, monday, tuesday, wednesday, thursday, friday, saturday, sunday,
    summer, winter, monsoon, india, house=HOUSE|HOME, school, hospital, city, market, shop=SHOP|STORE, bank, office, park, library, university, restaurant, temple, street, train-station, bathroom, bedroom, kitchen,
    red, green, blue, yellow, black, white, orange, pink, brown,
    cat, dog, cow, bird, fish, horse, animal,
    happy, sad, sick, healthy, beautiful, ugly, good, bad, nice, new, old, young, big, small, tall, short, long, fast, slow, hot, cold, warm, wet, dry, clean, dirty, strong, weak, rich, poor, cheap, expensive, heavy, light, quiet, loud, deaf, blind,
    book, pen, pencil, paper, newspaper, letter, bag, money, medicine, computer, television=TV, radio, phone, camera, clock, key, chair, table, bed, door, window, car, bus, train, bicycle, plane, truck, boat, shirt, dress, shoe, hat, gift, ball, god, peace, job=JOB|WORK, sport`))
};
/** Languages with signs that can be joined into sentences. */
export const SIGNED = Object.keys(SIGNS);

/** The recorded sign for a gloss, as { id, by }, or undefined. */
export const signFor = (code, gloss) => (SIGNS[code] && Object.hasOwn(SIGNS[code], gloss) ? SIGNS[code][gloss] : undefined);

/** English for glosses that do not already say it. */
const MEANINGS = {
  I: "I, me", ME: "me", AND: "and", MY: "my, mine", YOUR: "your, yours", "HE/SHE": "he, she, they", IT: "it", "HIS/HER": "his, her, their", FINISH: "done, already", WILL: "will, future",
  MOTHER: "mother, mom", FATHER: "father, dad", GRANDMOTHER: "grandmother", ANGRY: "angry, mad", STORE: "store, shop", FINE: "fine, okay", GOODBYE: "goodbye",
  THAT: "that one", COST: "cost, price", MUST: "must, have to", SHOULD: "should", COUCH: "couch, sofa", PLANE: "airplane", CANDY: "candy, sweets", EVERY: "every, each",
  "I LOVE YOU": "I love you", CAN: "can, able to", NOT: "not, do not", START: "start, begin", CLOTHES: "clothes", CALL: "call, phone"
};
const ISL_MEANINGS = { I: "I, me, my", YOU: "you, your", SHOP: "shop", TV: "television", JOB: "job, work", MONSOON: "monsoon, rainy season" };

/** What a sign means, in plain English. */
export function meaningOf(code, token) {
  if (token.meaning) return token.meaning;
  if (token.letters) return "spelled";
  return (code === "ISL" ? ISL_MEANINGS : MEANINGS)[token.gloss] ?? (MONTHLIKE.test(token.gloss) ? token.gloss[0] + token.gloss.slice(1).toLowerCase() : token.gloss.toLowerCase());
}
const MONTHLIKE = /DAY$(?<!TODAY|BIRTHDAY|YESTERDAY|^DAY)|^(INDIA|CHRISTMAS)$/;

/** Who recorded the signs in a list of tokens, each named once. */
export function creditsFor(code, tokens) {
  const names = tokens.filter((t) => !t.missing).map((t) => (t.letters ? "letters" : signFor(code, t.gloss)?.by));
  return [...new Set(names)].filter(Boolean).map((name) => SOURCES[name]);
}

/* ---------- Loading ---------- */

const loaded = new Map();
/** Downloads a file once. A failed download can be tried again. */
function load(path) {
  if (!loaded.has(path)) {
    loaded.set(path, fetch(path).then((r) => {
      if (!r.ok) throw new Error(`${path} could not be downloaded.`);
      return r.json();
    }).catch((error) => {
      loaded.delete(path);
      throw error;
    }));
  }
  return loaded.get(path);
}

/** The movement of one sign, by its gloss. */
export function loadSign(code, gloss) {
  const sign = signFor(code, gloss);
  return sign ? load(`assets/signs/${code.toLowerCase()}/${sign.id}.json`) : Promise.reject(new Error(`There is no ${code} sign for ${gloss}.`));
}

/** Everything a sentence needs, in order, ready for SentencePlayer. */
export function loadParts(code, tokens) {
  return Promise.all(tokens.map(async (token) => ({
    sign: token.letters ? spell(token.letters, { ...await load("assets/models/asl-poses.json"), ...await digits(token.letters) }) : await loadSign(code, token.gloss),
    face: token.face
  })));
}

/** Digits inside a spelled word take their handshape from the recorded number signs. */
const digits = async (letters) => Object.fromEntries(await Promise.all(letters.filter((l) => /\d/.test(l)).map(async (l) => [l, handshape(await loadSign("ASL", l))])));
