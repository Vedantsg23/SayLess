// gloss-writer.js
// Turns an English sentence into sign order, with no server. It is the other
// direction of sentence-rules.js: time first, small words left out, question
// words last, and the face that goes with the sentence.
//
// This is a teaching aid with a small set of rules, not a full translator.
// Fluent signers have many more ways to say the same thing.

import { signFor } from "./signs.js";

export const MAX_TEXT = 200;

const list = (text) => new Set(text.split(" "));
const table = (text) => new Map(text.trim().split(/\s*,\s*/).map((pair) => pair.split("=")));

const CONTRACTIONS = [
  [/\bwon't\b/g, "will not"], [/\bcan't\b|\bcannot\b/g, "can not"], [/\blet's\b/g, "we"], [/\b(\w+)n't\b/g, "$1 not"],
  [/\bi'm\b/g, "i am"], [/\b(\w+)'re\b/g, "$1 are"], [/\b(\w+)'ll\b/g, "$1 will"], [/\b(\w+)'ve\b/g, "$1 have"], [/\b(\w+)'d\b/g, "$1 would"],
  [/\b(he|she|it|that|this|there|what|where|who|when|why|how|name)'s\b/g, "$1 is"], [/\bgonna\b/g, "going to"], [/\bwanna\b/g, "want to"],
  [/\bgotta\b/g, "have to"], [/\b(\w+)'s\b/g, "$1"]
];

/** Several English words that make one sign or a fixed order. Longest first. Tokens with a colon carry their part of speech. */
const PHRASES = [
  ["what is up", "HELLO"], ["nice to meet you", "NICE MEET YOU"], ["thank you very much", "THANK YOU:x"], ["thank you", "THANK YOU:x"], ["thanks", "THANK YOU:x"],
  ["how old are you", "OLD YOU", "wh"], ["what time is it", "TIME", "wh"], ["good morning", "GOOD:x MORNING:x"], ["good night", "GOOD:x NIGHT:x"],
  ["good afternoon", "GOOD:x AFTERNOON:x"], ["good evening", "GOOD:x EVENING:x"],
  ["right now", "NOW:time"], ["at the moment", "NOW:time"], ["last night", "YESTERDAY:time NIGHT:time"], ["this morning", "TODAY:time MORNING:time"],
  ["in the morning", "MORNING:time"], ["at night", "NIGHT:time"], ["every day", "EVERYDAY:time"],
  ["how much", "COST:wh"], ["how are you", "HOW YOU", "wh"], ["how many", "HOW MANY:wh"], ["used to", "BEFORE:time"], ["excuse me", "EXCUSE:x"], ["a lot of", "MANY:adj"], ["lots of", "MANY:adj"], ["a lot", "MANY:adj"],
  ["looking for", "FIND:verb"], ["look for", "FIND:verb"], ["look at", "LOOK:verb"], ["listen to", "LISTEN:verb"], ["wait for", "WAIT:verb"], ["talk to", "TALK:verb"],
  ["wake up", "WAKE UP:verb"], ["get up", "WAKE UP:verb"], ["sit down", "SIT:verb"], ["stand up", "STAND:verb"],
  ["would like to", "WANT:verb"], ["would like", "WANT:verb"], ["want to", "WANT:verb"], ["need to", "NEED:verb"], ["have to", "MUST:modal"], ["has to", "MUST:modal"], ["had to", "MUST:modal"], ["got to", "MUST:modal"],
  ["like to", "LIKE:verb"], ["going to", "WILL:maybe"], ["i love you", "I LOVE YOU"], ["ice cream", "ICE CREAM:noun"], ["sign language", "SIGN LANGUAGE:noun"], ["my name is", "MY NAME"]
].map(([say, signs, cue]) => ({ words: say.split(" "), signs, cue })).sort((a, b) => b.words.length - a.words.length);

const DROPPED = list("a an the is am are was were be been being do does did to of at in on for from by into about as it's very really so just too then there also than");
const PAST_HELPERS = list("did was were");
const WH = list("WHAT WHERE WHEN WHO WHY HOW WHICH");
const MODALS = list("CAN WILL SHOULD MUST WOULD COULD");
const NEGATIVES = list("NOT NEVER");
const TIMES = list("TODAY TOMORROW YESTERDAY NOW TONIGHT LATER MONDAY TUESDAY WEDNESDAY THURSDAY FRIDAY SATURDAY SUNDAY EVERYDAY");
const JOINS = list("BUT BECAUSE IF OR SO");
const PRONOUNS = list("I ME YOU HE/SHE HE SHE WE THEY IT");
const OWNERS = list("MY YOUR HIS/HER HIS HER OUR THEIR");
const VERBS = list("WANT NEED LIKE LOVE HAVE GO EAT DRINK HELP SEE LOOK WORK PLAY SLEEP READ BUY MAKE STOP WAIT GIVE THINK TALK FIND KNOW COME LEARN FEEL LIVE MEET CALL UNDERSTAND FORGET ASK ANSWER COOK CLEAN WASH DRIVE RIDE WRITE DRAW DANCE SING SWIM SIT STAND WALK RUN SHOW LISTEN HEAR OPEN CLOSE HURRY HATE WATCH SAY BRING TAKE CELEBRATE CHANGE CHOOSE FINISH TEACH START STUDY TRY USE REMEMBER HOPE FIX FALL WAKE HUG CRY SMILE THROW");
const STATES = list("WANT NEED LIKE LOVE HAVE KNOW UNDERSTAND THINK HATE FEEL LIVE");
const ADJECTIVES = list("GOOD BAD HAPPY SAD SICK HUNGRY THIRSTY TIRED HOT COLD NICE FINE PRETTY BEAUTIFUL HURT BIG SMALL NEW OLD FAST SLOW READY DEAF ANGRY SCARED CLEAN DIRTY TALL SHORT QUIET LOUD HEAVY BETTER EASY HARD BUSY DIFFERENT SAME RED ORANGE YELLOW GREEN BLUE BLACK WHITE BROWN PINK FUNNY DELICIOUS CONFUSED EARLY LATE CAREFUL RICH POOR STRONG WEAK LONG YOUNG WARM WET DRY HEALTHY CHEAP EXPENSIVE BLIND UGLY");

/** Indian recordings keep HE and SHE apart. */
const ISL_AS = table("him=HE, he=HE, she=SHE, his=HIS, hers=HER, i=ME, me=ME");
/** English words filed under another sign name. */
const SAME_AS = table(`
  me=ME, him=HE/SHE, he=HE/SHE, she=HE/SHE, her=HIS/HER, it=IT, us=WE, they=THEY, them=THEY, his=HIS/HER, hers=HIS/HER, mine=MY, yours=YOUR, theirs=THEIR,
  hi=HELLO, hey=HELLO, bye=GOODBYE, mom=MOTHER, mum=MOTHER, mummy=MOTHER, mommy=MOTHER, dad=FATHER, daddy=FATHER, grandma=GRANDMOTHER, grandpa=GRANDFATHER, kid=CHILD, kids=CHILDREN,
  house=HOME, shop=STORE, market=STORE, toilet=BATHROOM, restroom=BATHROOM, washroom=BATHROOM, film=MOVIE, tv=TV, television=TV, phone=PHONE, cell=PHONE, job=WORK, employment=WORK,
  little=SMALL, tiny=SMALL, large=BIG, huge=BIG, mad=ANGRY, upset=SAD, glad=HAPPY, ill=SICK, unwell=SICK, afraid=SCARED, lovely=BEAUTIFUL, pretty=BEAUTIFUL, tasty=DELICIOUS, difficult=HARD, okay=FINE, ok=FINE, alright=FINE,
  quick=FAST, quickly=FAST, slowly=SLOW, begin=START, finished=FINISH, done=FINISH, already=FINISH, must=MUST, may=CAN, might=MAYBE, could=CAN, would=WOULD, purchase=BUY, get=TAKE, speak=TALK, chat=TALK, tell=SAY, start=START,
  comprehend=UNDERSTAND, apologise=SORRY, apologize=SORRY, apology=SORRY, airplane=PLANE, aeroplane=PLANE, lady=WOMAN, guy=MAN, male=MAN, female=WOMAN, lots=MANY, cop=POLICE, everybody=EVERYONE, soon=LATER, nope=NO, yeah=YES, yep=YES, bike=BICYCLE, study=LEARN, dish=FOOD, meal=FOOD, price=COST, money=MONEY
`);

const IRREGULAR = table(`
  going=go, went=go, gone=go, used=use, doing=do, did=do, goes=go, ate=eat, eaten=eat, drank=drink, drunk=drink, saw=see, seen=see, had=have, has=have, slept=sleep, bought=buy, made=make, gave=give, given=give,
  thought=think, found=find, knew=know, known=know, came=come, felt=feel, met=meet, understood=understand, forgot=forget, forgotten=forget, wrote=write, written=write, drew=draw, sang=sing, sung=sing,
  swam=swim, sat=sit, stood=stand, ran=run, heard=hear, said=say, brought=bring, took=take, taken=take, chose=choose, chosen=choose, taught=teach, told=tell, spoke=speak, got=get, drove=drive, rode=ride, woke=wake, fell=fall, left=leave, began=begin,
  children=children, people=people, men=man, women=woman, wives=wife, was=was, his=his, this=this, yes=yes, bus=bus, us=us, news=news, does=does, always=always, is=is, christmas=christmas, class=class, dress=dress
`);
const PAST_FORMS = list("went ate drank saw had slept bought made gave thought found knew came felt met understood forgot wrote drew sang swam sat stood ran heard said brought took chose taught told spoke got drove rode woke fell left began");

/** The words an inflected one could come from, best first: "stopped" gives stopped, stop. */
export function baseForms(word) {
  const forms = [word];
  if (IRREGULAR.has(word)) return [IRREGULAR.get(word), word];
  const cut = (ending, ...adds) => {
    if (word.endsWith(ending) && word.length > ending.length + 2) for (const add of adds) forms.push(word.slice(0, -ending.length) + add);
  };
  cut("ies", "y");
  cut("ied", "y");
  cut("es", "", "e");
  cut("s", "");
  cut("ed", "", "e");
  cut("ing", "", "e");
  // running, stopped
  for (const ending of ["ing", "ed"]) {
    const stem = word.slice(0, -ending.length);
    if (word.endsWith(ending) && /([^aeiou])\1$/.test(stem)) forms.push(stem.slice(0, -1));
  }
  return forms;
}

const isPast = (word) => PAST_FORMS.has(word) || (/[^e]ed$/.test(word) && word.length > 4);

/** Finds the sign for an English word, or spells it. */
function lookUp(raw, code) {
  const word = raw.toLowerCase();
  if (/^\d+$/.test(word)) return { gloss: word, part: "number" };
  for (const form of baseForms(word)) {
    const own = form.toUpperCase();
    const gloss = (code === "ISL" && ISL_AS.get(form)) || (form !== "her" && signFor(code, own) ? own : SAME_AS.get(form) ?? own);
    if (signFor(code, gloss) || PRONOUNS.has(gloss) || OWNERS.has(gloss) || WH.has(gloss) || MODALS.has(gloss) || NEGATIVES.has(gloss) || TIMES.has(gloss) || VERBS.has(gloss) || ADJECTIVES.has(gloss)) return { gloss };
  }
  return { gloss: SAME_AS.get(word) ?? raw.toUpperCase(), part: "noun" };
}

function partOf(gloss) {
  if (WH.has(gloss)) return "wh";
  if (NEGATIVES.has(gloss)) return "not";
  if (MODALS.has(gloss)) return "modal";
  if (TIMES.has(gloss)) return "time";
  if (PRONOUNS.has(gloss)) return "pronoun";
  if (OWNERS.has(gloss)) return "owner";
  if (JOINS.has(gloss) || gloss === "AND") return "join";
  if (ADJECTIVES.has(gloss)) return "adj";
  if (VERBS.has(gloss)) return "verb";
  return "noun";
}

/** Two or more capitals in a row, such as New York, are a name when one of them has no sign. */
function isName(shown, i, code) {
  const capital = (k) => k > 0 && /^\p{Lu}\p{Ll}/u.test(shown[k] ?? "");
  const unknown = (k) => capital(k) && lookUp(shown[k], code).part === "noun" && !signFor(code, lookUp(shown[k], code).gloss);
  return capital(i) && ((capital(i + 1) && (unknown(i) || unknown(i + 1))) || (capital(i - 1) && (unknown(i) || unknown(i - 1))));
}

/** Splits a sentence into tagged words and collects the ones that have no sign. */
function readWords(sentence, code) {
  let text = ` ${sentence.replace(/[’‘]/g, "'")} `;
  const lower = () => text.toLowerCase();
  for (const [pattern, to] of CONTRACTIONS) {
    // Keeps the capitals of names while matching without them.
    text = text.replace(new RegExp(pattern.source, "gi"), (all, ...groups) => to.replace("$1", typeof groups[0] === "string" ? groups[0] : ""));
  }
  const raw = lower().match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? [];
  const shown = text.match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? [];
  const commas = new Set([...text.matchAll(/,/g)].map((m) => (text.slice(0, m.index).match(/[\p{L}\p{N}]+(?:-[\p{L}\p{N}]+)*/gu) ?? []).length - 1));
  const words = [];
  const dropped = [];
  let past = false;
  let cue = null;
  for (let i = 0; i < raw.length;) {
    const phrase = PHRASES.find((p) => p.words.every((w, k) => raw[i + k] === w));
    if (phrase) {
      const followed = lookUp(raw[i + phrase.words.length] ?? "", code).gloss;
      if (!phrase.signs.endsWith(":maybe") || VERBS.has(followed)) {
        const english = shown.slice(i, i + phrase.words.length).join(" ");
        // Indian Sign Language has one recording for GOOD MORNING.
        const whole = phrase.words.join(" ").toUpperCase();
        for (const part of signFor(code, whole) ? [{ gloss: whole, part: "fixed" }] : tokensOf(phrase.signs)) words.push({ ...part, english });
        cue = phrase.cue ?? cue;
        if (phrase.words[0] === "had") past = true;
        i += phrase.words.length;
        continue;
      }
    }
    const word = raw[i];
    if (PAST_HELPERS.has(word)) past = past || word === "did" ? "did" : "was";
    if (/^\p{Lu}/u.test(shown[i]) && isName(shown, i, code)) words.push({ gloss: shown[i].toUpperCase(), part: "name", english: shown[i] });
    else if (DROPPED.has(word) || (word === "it" && /^(is|was|will|rains|raining|snows|snowing)$/.test(raw[i + 1]))) dropped.push(word);
    else {
      const found = lookUp(shown[i], code);
      const part = found.part ?? partOf(found.gloss);
      if (part === "verb" && isPast(word)) past = "verb";
      // "her" owns the next word, or is the person at the end.
      if (word === "her" && (i === raw.length - 1 || DROPPED.has(raw[i + 1]) || TIMES.has(raw[i + 1].toUpperCase()))) words.push({ gloss: code === "ISL" ? "SHE" : "HE/SHE", part: "pronoun", english: shown[i] });
      else words.push({ gloss: found.gloss, part, english: shown[i] });
    }
    // The comma after "if it rains" ends the condition.
    if (commas.has(i) && words.length) words.at(-1).comma = true;
    i++;
  }
  return { words, dropped, past, cue, first: raw[0] };
}

/** "GOOD:x MORNING:x" as tagged words. A name with a space keeps it when the tag closes it: "THANK YOU:x". */
function tokensOf(signs) {
  if (!signs.includes(":")) return signs.split(" ").map((gloss) => ({ gloss, part: "fixed" }));
  return [...signs.matchAll(/([^:]+):(\w+)\s*/g)].map(([, gloss, part]) => ({ gloss: gloss.trim(), part: part === "x" ? "fixed" : part === "maybe" ? "modal" : part }));
}

const RULES = {
  time: "Time comes first, so everything after it is understood to happen then.",
  small: (words) => `Left out: ${words.join(", ")}. The order and your face do their work.`,
  wh: "The question word goes last. Lower your eyebrows while you ask.",
  yesno: "Raise your eyebrows and lean in. That is what makes it a question.",
  not: "Shake your head from the verb to the end.",
  finish: "FINISH shows that it already happened. The verb itself never changes.",
  adjective: "Name the thing first, then describe it.",
  subject: "Say who first, then what they can do.",
  verb: "The action goes at the end.",
  they: "Point, then sweep your finger to the side for more than one person."
};

function arrange(words, { past, question, code }, notes) {
  if (words.every((w) => w.part === "fixed")) return words;
  const take = (part) => words.filter((w) => w.part === part);
  const times = take("time");
  const wh = take("wh");
  const not = take("not");
  let main = words.filter((w) => !["time", "wh", "not"].includes(w.part));

  if (times.length && words.indexOf(times[0]) > 0) notes.add(RULES.time);
  // "Can you help" becomes YOU CAN HELP.
  if (main[0]?.part === "modal" && main.length > 1) {
    const end = main[1].part === "owner" ? 3 : 2;
    if (["pronoun", "owner", "noun"].includes(main[1].part)) {
      main = [...main.slice(1, end), main[0], ...main.slice(end)];
      notes.add(RULES.subject);
    }
  }
  // CAR BIG, not BIG CAR.
  for (let i = 0; i < main.length - 1; i++) {
    if (main[i].part === "adj" && main[i + 1].part === "noun" && !["SAME", "MANY"].includes(main[i].gloss)) {
      [main[i], main[i + 1]] = [main[i + 1], main[i]];
      notes.add(RULES.adjective);
      i++;
    }
  }
  const verb = main.find((w) => w.part === "verb");
  if (code === "ISL" && verb) {
    const verbs = main.filter((w) => w.part === "verb" || w.part === "modal");
    const last = main.at(-1);
    main = [...main.filter((w) => !verbs.includes(w)), ...verbs.filter((w) => w.part === "verb").reverse(), ...verbs.filter((w) => w.part === "modal")];
    if (main.at(-1) !== last) notes.add(RULES.verb);
  }
  if (past && past !== "was" && verb && !times.length && !not.length && !wh.length && !STATES.has(verb.gloss) && !main.some((w) => w.gloss === "FINISH")) {
    main.push({ gloss: "FINISH", part: "aspect", english: "" });
    notes.add(RULES.finish);
  }
  if (not.length) {
    const from = Math.max(0, main.findIndex((w) => ["verb", "adj", "modal"].includes(w.part)));
    main = main.map((w, i) => (i >= from ? { ...w, shake: true } : w));
    main.push({ ...not[0], shake: true });
    notes.add(RULES.not);
  }
  if (wh.length) notes.add(RULES.wh);
  else if (question) notes.add(RULES.yesno);
  if (main.some((w) => w.gloss === "THEY")) notes.add(RULES.they);
  return [...times, ...main, ...wh];
}

const STARTS_QUESTION = /^(what|where|when|who|why|how|which|is|are|am|was|were|do|does|did|can|could|will|would|should|have|has)$/;

/** One English sentence in sign order. */
export function writeSentence(sentence, code = "ASL") {
  const { words, dropped, past, cue, first } = readWords(sentence, code);
  const isWh = cue === "wh" || words.some((w) => w.part === "wh");
  const asked = /\?\s*$/.test(sentence) || (STARTS_QUESTION.test(first ?? "") && !/[.!]\s*$/.test(sentence));
  // "I am happy when you come" is not a question.
  const wh = isWh && (asked || cue === "wh");
  if (!asked) for (const w of words) if (w.part === "wh") w.part = "join";
  const notes = new Set();
  if (cue === "wh") notes.add("Lower your eyebrows while you ask.");

  // Each part around BUT, BECAUSE, IF and OR is ordered on its own.
  const clauses = [[]];
  for (const word of words) {
    if (word.part === "join" && word.gloss !== "AND") clauses.push([word], []);
    else clauses.at(-1).push(word);
    if (word.comma && clauses.at(-2)?.[0]?.gloss === "IF") clauses.push([]);
  }
  let conditional = false;
  const tokens = clauses.flatMap((clause) => {
    if (clause[0]?.gloss === "IF") conditional = true;
    const ordered = clause.length === 1 ? clause : arrange(clause, { past, question: asked && !wh, code }, notes);
    const raised = conditional && clause[0]?.gloss !== "IF";
    if (raised && clause.length) conditional = false;
    return ordered.map((w) => ({ ...w, raised: raised || w.gloss === "IF" }));
  }).flatMap((token) => split(token, code)).map(({ gloss, english, part, shake, raised }) => {
    const face = shake ? "shake" : wh ? "down" : asked || raised ? "up" : null;
    return { gloss, english, ...(face && { face }), ...show(gloss, code, part === "name") };
  });
  if (dropped.length) notes.add(RULES.small([...new Set(dropped)]));
  return { english: sentence.trim(), tokens, kind: wh ? "wh" : asked ? "yesno" : tokens.some((t) => t.face === "shake") ? "not" : "plain", notes: [...notes] };
}

/** HOW MUCH has no sign of its own here, but HOW and MUCH may. */
const split = (token, code) => (!token.gloss.includes(" ") || signFor(code, token.gloss) ? [token] : token.gloss.split(" ").map((gloss) => ({ ...token, gloss })));

/** How a gloss is shown: a recorded sign, letters to spell, or nothing. */
export function show(gloss, code, spelled = false) {
  const sign = !spelled && signFor(code, gloss);
  if (sign) return { sign };
  const letters = gloss.normalize("NFD").toUpperCase().replace(/[^A-Z0-9]/g, "");
  if (code === "ASL" && letters) return { letters: [...letters] };
  return { missing: true };
}

/** Everything that was typed, sentence by sentence. */
export function writeGloss(text, code = "ASL") {
  const sentences = text.slice(0, MAX_TEXT).match(/[^.!?\n]+[.!?]*/g) ?? [];
  return sentences.map((s) => writeSentence(s, code)).filter((s) => s.tokens.length);
}
