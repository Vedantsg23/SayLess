// sentence-rules.js
// Turns English gloss into an English sentence with no server: word order,
// tense, articles, questions and negatives. It knows the ready-made words and
// treats any other word as a name or a thing.

const list = (text) => new Set(text.split(","));

const TIMES = {
  NOW: ["now", "present"], TODAY: ["today", null], TOMORROW: ["tomorrow", "future"], YESTERDAY: ["yesterday", "past"],
  LATER: ["later", "future"], TONIGHT: ["tonight", "future"], MORNING: ["in the morning", null], NIGHT: ["at night", null],
  AGAIN: ["again", null], OUTSIDE: ["outside", null], FIRST: ["first", null]
};
const SUBJECTS = {
  ME: "I", I: "I", "ME/MY": "I", MY: "I", YOU: "you", HE: "he", SHE: "she", "HE/SHE": "they", THEY: "they", WE: "we", US: "we"
};
const OBJECTS = { I: "me", he: "him", she: "her", they: "them", we: "us", you: "you" };
const OWNERS = { I: "my", he: "his", she: "her", they: "their", we: "our", you: "your" };
const OWNER_SIGNS = { MY: "my", "ME/MY": "my", ME: "my", YOUR: "your", OUR: "our", HIS: "his", HER: "her", THEIR: "their" };
const QUESTIONS = { WHAT: "what", WHERE: "where", WHEN: "when", WHO: "who", WHY: "why", HOW: "how" };
const GREETINGS = { HELLO: "Hello", HI: "Hi", NAMASTE: "Namaste", BYE: "Goodbye", GOODBYE: "Goodbye", YES: "Yes", SORRY: "Sorry" };
const PHRASES = [
  ["GOOD MORNING", "Good morning"], ["GOOD NIGHT", "Good night"], ["THANK YOU", "Thank you"], ["I LOVE YOU", "I love you"],
  ["NICE MEET YOU", "Nice to meet you"], ["NICE SEE YOU", "Nice to see you"], ["HOW ARE YOU", "How are you"]
];

// Verb: past, and how it joins the word after it.
const VERBS = {
  WANT: ["wanted"], NEED: ["needed"], LIKE: ["liked"], LOVE: ["loved"], HAVE: ["had"], GO: ["went"], EAT: ["ate"], DRINK: ["drank"],
  FINISH: ["finished"], HELP: ["helped"], SEE: ["saw"], LOOK: ["looked", "at"], WORK: ["worked", "at"], PLAY: ["played", "with"],
  SLEEP: ["slept", "at"], READ: ["read"], BUY: ["bought"], MAKE: ["made"], STOP: ["stopped"], WAIT: ["waited", "for"], GIVE: ["gave"],
  THINK: ["thought", "about"], TALK: ["talked", "to"], FIND: ["found"], KNOW: ["knew"], COME: ["came", "to"], LEARN: ["learned"],
  FEEL: ["felt"], LIVE: ["lived", "in"], MEET: ["met"], CALL: ["called"], HATE: ["hated"], HEAR: ["heard"], LISTEN: ["listened", "to"],
  SAY: ["said"], WRITE: ["wrote"], FORGET: ["forgot"], OPEN: ["opened"], CLOSE: ["closed"], WASH: ["washed"], SIT: ["sat", "on"],
  WALK: ["walked", "to"], DANCE: ["danced", "with"], JUMP: ["jumped", "on"], FALL: ["fell", "on"], CRY: ["cried"], SMILE: ["smiled", "at"],
  STAY: ["stayed", "with"], TASTE: ["tasted"], RIDE: ["rode"], WAKE: ["woke"], HURRY: ["hurried", "to"]
};
const MODALS = list("CAN,WILL,SHOULD,MUST");
const TAKES_VERB = list("WANT,NEED,LIKE,LOVE,HAVE");
const NEGATIVES = list("NOT,DON'T,CAN'T,WON'T");
// These describe a state, so "now" does not turn them into "-ing".
const STATES = list("WANT,NEED,LIKE,LOVE,HAVE,SEE,KNOW,THINK,FINISH,HATE,HEAR,FORGET");
const PEOPLE = list("MOM,DAD,FRIEND,BABY,BROTHER,SISTER,DOCTOR,BOY,GIRL,MAN,WOMAN,TEACHER,CHILD,AUNT,UNCLE,GRANDMA,GRANDPA,PERSON,PEOPLE,POLICE,MOTHER,FATHER,HUSBAND,WIFE");
const RELATIVES = list("MOM,DAD,FRIEND,BABY,BROTHER,SISTER,DOCTOR,DOG,CAT,CAR,BOOK,PHONE,SCHOOL,HOME,NAME,HOUSE,TEACHER,CHILD,AUNT,UNCLE,GRANDMA,GRANDPA,ROOM,BED,SHIRT,SHOE,TOY,TOOTHBRUSH,COMPUTER,STORY,MOTHER,FATHER,HUSBAND,WIFE,FAMILY");
const FAMILY = list("MOM,DAD,GRANDMA,GRANDPA,AUNT,UNCLE,BROTHER,SISTER,MOTHER,FATHER,HUSBAND,WIFE");
const MANY = list("PEOPLE,POLICE");
const ANIMALS = list("DOG,CAT,BIRD,FISH");
const MACHINES = list("COMPUTER,PHONE,CAR,BUS");
const AMOUNTS = list("ALL,MANY");
const PLACES = list("STORE,SCHOOL,BATHROOM,DOCTOR,HOUSE,BANK,MARKET,LIBRARY,PARK,RESTAURANT,TEMPLE,CITY");
const UNCOUNTED = list("WATER,COFFEE,MILK,FOOD,MONEY,HELP,TIME,WORK,TEA,MORE,CHOCOLATE,PIZZA,LUNCH,RAIN,SNOW");
const THINGS = list("BOOK,CAR,BUS,PHONE,DOG,CAT,NAME,HOME,APPLE,BED,BIRD,CHAIR,COMPUTER,FISH,GIFT,ROOM,SHIRT,SHOE,SHOWER,BATH,STORY,SUN,TABLE,TOY,TREE,TOOTHBRUSH");
const ADJECTIVES = list("GOOD,BAD,HAPPY,SAD,SICK,HUNGRY,THIRSTY,TIRED,HOT,COLD,NICE,FINE,PRETTY,HURT,BIG,SMALL,READY,DEAF,OLD,NEW,CLEAN,DIRTY,WET,FAST,SLOW,LOUD,QUIET,HARD,CUTE,BETTER,MAD,SORRY,SAME,RED,BLUE,GREEN,YELLOW,ORANGE,BLACK,WHITE,BROWN,YOUNG,ALRIGHT");

const capital = (text) => text.charAt(0).toUpperCase() + text.slice(1);
const article = (word) => (/^[aeiou]/i.test(word) ? "an" : "a");
const singular = (subject) => !["I", "you", "we", "they"].includes(subject) && !/ (people|police)$|^(all|many) /.test(subject);
const be = (subject, past) => (past ? (subject === "I" || singular(subject) ? "was" : "were") : subject === "I" ? "am" : singular(subject) ? "is" : "are");

function present(verb, subject) {
  const word = verb.toLowerCase();
  if (!singular(subject)) return word;
  if (verb === "HAVE") return "has";
  if (/[^aeiou]y$/.test(word)) return `${word.slice(0, -1)}ies`;
  return word + (/(s|sh|ch|x|o)$/.test(word) ? "es" : "s");
}

const plural = (name) => ({ child: "children", man: "men", woman: "women", person: "people", fish: "fish" }[name]
  ?? (/[^aeiou]y$/.test(name) ? `${name.slice(0, -1)}ies` : name + (/(s|sh|ch|x)$/.test(name) ? "es" : "s")));

/** A noun with the article English wants. `after` is the verb it follows. */
function thing(word, { owner, adjective, amount, after, subject = false } = {}) {
  const name = word.toLowerCase();
  if (amount) return `${amount.toLowerCase()} ${amount === "ALL" && owner ? `${owner} ` : ""}${adjective ? `${adjective.toLowerCase()} ` : ""}${UNCOUNTED.has(word) || MANY.has(word) ? name : plural(name)}`;
  if (word === "NOTHING") return name;
  const said = adjective ? `${adjective.toLowerCase()} ${name}` : name;
  if (word === "HOME" && !owner) return subject ? "home" : ["GO", "COME"].includes(after) ? "home" : "a home";
  if (owner) return `${owner} ${said}`;
  if (FAMILY.has(word)) return `my ${said}`;
  if (MANY.has(word)) return word === "POLICE" || subject ? `the ${said}` : said;
  if (UNCOUNTED.has(word)) return subject ? `the ${said}` : ["LIKE", "LOVE", "HATE"].includes(after) ? said : `some ${said}`;
  if (["GO", "COME"].includes(after) && word === "SCHOOL") return said;
  if (!isKnown(word)) return capital(name);
  if (PLACES.has(word) || subject || word === "SUN") return `the ${said}`;
  return `${article(said)} ${said}`;
}

/** Joins a noun to a verb: "go to the store", "wait for my mom". */
function attach(verb, noun, phrase) {
  if (verb === "GO") return noun === "HOME" ? "home" : `to ${phrase}`;
  const [, link] = VERBS[verb];
  if ((verb === "BUY" || verb === "MAKE") && PEOPLE.has(noun)) return `for ${phrase}`;
  if (noun === "HOME" && link) return `${link} home`;
  if (link === "with" && !PEOPLE.has(noun) && noun !== "DOG" && noun !== "CAT") return `at ${phrase}`;
  return link ? `${link} ${phrase}` : phrase;
}

/** Sorts the words of one sentence into the parts of an English one. */
function parse(words) {
  const p = { subject: null, subjectNoun: false, modal: null, verbs: [], nouns: [], adjectives: [], times: [], tense: null, not: false, please: false, finished: false, more: false, question: null };
  const nounAt = (i) => i < words.length && !VERBS[words[i]] && !TIMES[words[i]] && !SUBJECTS[words[i]] && !QUESTIONS[words[i]]
    && !ADJECTIVES.has(words[i]) && !MODALS.has(words[i]) && !NEGATIVES.has(words[i]) && !["PLEASE", "FINISH", "MORE", "AND", "NO"].includes(words[i]);
  let owner = null;
  let amount = null;
  // "ME BOOK READ" is about me reading, not about my book.
  const doesIt = (i) => words.slice(i + 2).some((w) => VERBS[w]) && !PEOPLE.has(words[i + 1]) && !["DOG", "CAT"].includes(words[i + 1])
    && !(MACHINES.has(words[i + 1]) && ["WORK", "STOP"].includes(words[i + 2]));
  // MOM HELP ME: the person before the verb does it, to the one named after it.
  const firstVerb = words.findIndex((w) => VERBS[w]);
  const doer = firstVerb > 0 && !words.slice(0, firstVerb).some((w) => SUBJECTS[w] && !OWNER_SIGNS[w])
    && words.slice(0, firstVerb).some((w) => PEOPLE.has(w) || ANIMALS.has(w)) && !words.slice(0, firstVerb).some((w, i) => OWNER_SIGNS[w] && !RELATIVES.has(words[i + 1]));
  words.forEach((word, i) => {
    const verbAround = p.verbs.length || words.slice(i + 1).some((w) => VERBS[w] && w !== "FINISH");
    if (OWNER_SIGNS[word] && nounAt(i + 1) && RELATIVES.has(words[i + 1]) && !(SUBJECTS[word] && (doesIt(i) || p.verbs.length))) owner = OWNER_SIGNS[word];
    else if (OWNER_SIGNS[word] && !SUBJECTS[word]) owner = OWNER_SIGNS[word];
    else if (SUBJECTS[word]) {
      if (doer && i > firstVerb) p.nouns.push({ text: OBJECTS[SUBJECTS[word]], word, verb: p.verbs.length - 1 });
      else if (!p.subject) p.subject = SUBJECTS[word];
      else if (SUBJECTS[word] !== p.subject) p.nouns.push({ text: OBJECTS[SUBJECTS[word]], word, verb: p.verbs.length - 1 });
    } else if (TIMES[word]) {
      p.times.push(TIMES[word][0]);
      p.tense = TIMES[word][1] ?? p.tense;
    } else if (QUESTIONS[word]) p.question = QUESTIONS[word];
    else if (MODALS.has(word)) p.modal = word.toLowerCase();
    else if (NEGATIVES.has(word) || word === "NO") {
      p.not = true;
      if (word === "CAN'T") p.modal = "can";
      if (word === "WON'T") p.modal = "will";
    }
    else if (word === "PLEASE") p.please = true;
    else if (word === "MORE") p.more = true;
    else if (word === "AND") p.and = true;
    else if (AMOUNTS.has(word) && (nounAt(i + 1) || (ADJECTIVES.has(words[i + 1]) && nounAt(i + 2)))) amount = word;
    // FINISH next to another verb marks something as done.
    else if (word === "FINISH" && words.some((w) => VERBS[w] && w !== "FINISH")) p.finished = true;
    else if (VERBS[word] ) p.verbs.push(word);
    else if (ADJECTIVES.has(word)) {
      const next = nounAt(i + 1) && (verbAround || amount);
      p.adjectives.push({ word, next });
    } else {
      const before = p.adjectives.at(-1)?.next ? p.adjectives.pop().word : null;
      p.nouns.push({ word, owner, amount, adjective: before, verb: p.verbs.length - 1 });
      owner = null;
      amount = null;
    }
  });
  if (owner) p.subject ??= Object.keys(OWNERS).find((s) => OWNERS[s] === owner);
  // With no pronoun, a person or an owned thing before the verb does the action.
  if (!p.subject) {
    const verbAt = words.findIndex((w) => VERBS[w]);
    const k = p.nouns.findIndex((n) => !n.text && (p.verbs.length ? PEOPLE.has(n.word) || ANIMALS.has(n.word) || (MACHINES.has(n.word) && ["WORK", "STOP"].includes(p.verbs[0])) || n.owner || !isKnown(n.word) : true)
      && (verbAt < 0 || words.indexOf(n.word) < verbAt || p.question));
    if (k >= 0 && !(p.verbs.length === 0 && p.adjectives.length === 0 && !p.question && !p.times.length)) {
      const [n] = p.nouns.splice(k, 1);
      p.subject = thing(n.word, { ...n, subject: true });
      p.subjectNoun = true;
    }
  }
  return p;
}

const isKnown = (word) => PEOPLE.has(word) || PLACES.has(word) || UNCOUNTED.has(word) || THINGS.has(word);

/** Everything after the first verb: "to the store to buy some food". */
function rest(p) {
  const { verbs } = p;
  const moves = verbs.findIndex((v) => v === "GO" || v === "COME");
  // Signers often name the thing first. A place then goes with the moving verb.
  const home = (n) => (n.verb >= 0 ? n.verb : moves >= 0 && (PLACES.has(n.word) || n.word === "HOME") ? moves : verbs.length - 1);
  let more = p.more;
  const parts = verbs.map((verb, i) => {
    const phrases = p.nouns.filter((n) => home(n) === i).map((n) => {
      const extra = more && UNCOUNTED.has(n.word);
      if (extra) more = false;
      const phrase = extra ? `more ${n.word.toLowerCase()}` : n.text ?? thing(n.word, { ...n, after: verb });
      const visits = ["GO", "WALK", "HURRY", "COME", "SEE", "FIND", "LIKE", "LOVE", "WANT", "NEED", "HAVE", "LOOK", "CALL", "TALK", "WAIT", "HELP"];
      return PLACES.has(n.word) && !visits.includes(verb) ? `at ${phrase}` : attach(verb, n.word, phrase);
    });
    // What the action is done to comes before where it happens.
    const where = (text) => /^(at|to|for) /.test(text);
    phrases.sort((a, b) => where(a) - where(b));
    const said = phrases.map((t, k) => (k && verb !== "GIVE" && !/^(at|to|with|for|about) /.test(t) ? `and ${t}` : t)).join(" ");
    return `${i ? `to ${verb.toLowerCase()}` : ""} ${said}`;
  });
  if (more) parts.push("more");
  parts.push(...p.adjectives.map((a) => a.word === "SAME" ? "the same" : a.word.toLowerCase()));
  return parts.join(" ").replace(/\s+/g, " ").trim();
}

function ing(verb) {
  const word = verb.toLowerCase();
  if (["stop", "sit", "forget"].includes(word)) return `${word}${word.at(-1)}ing`;
  return `${/[^e]e$/.test(word) ? word.slice(0, -1) : word}ing`;
}

function clause(words, cue) {
  if (!words.length) return "";
  // "I think" is followed by a sentence of its own.
  const thought = words.indexOf("THINK");
  if (thought >= 0 && words.length > thought + 2 && SUBJECTS[words[thought + 1]]) {
    const start = clause(words.slice(0, thought + 1), cue);
    const idea = clause(words.slice(thought + 1), "neutral");
    return `${start.slice(0, -1)} ${/^I\b/.test(idea) ? idea : idea.charAt(0).toLowerCase() + idea.slice(1)}`.replace(/.$/, start.at(-1));
  }
  if (words.join(" ") === "HOW MANY") return "How many?";
  // HOW MANY BOOK YOU HAVE
  const counted = words.indexOf("MANY") + 1;
  if (counted > 1 && words[counted - 2] === "HOW" && words[counted]) {
    const others = [...words.slice(0, counted - 2), ...words.slice(counted + 1)];
    const [name, asked] = [thing(words[counted], { amount: "MANY" }), others.length ? clause(others, "question") : "?"];
    const follows = /^I\b/.test(asked) ? asked : asked.charAt(0).toLowerCase() + asked.slice(1);
    return `How ${name}${asked === "?" ? "" : " "}${follows}`;
  }
  // TIME GO
  if (words[0] === "TIME" && VERBS[words[1]]) return `Time to ${clause(words.slice(1), "neutral").replace(/^./, (c) => c.toLowerCase())}`;
  // Two sentences joined by a reason.
  const reason = words.indexOf("BECAUSE");
  if (reason >= 0) {
    const [before, after] = [words.slice(0, reason), words.slice(reason + 1)];
    // ME CRY BECAUSE SAD: the same person is meant.
    const same = after.length && after.every((w) => ADJECTIVES.has(w)) ? before.filter((w) => SUBJECTS[w]).slice(0, 1) : [];
    const [first, second] = [clause(before, cue), clause([...same, ...after], "neutral")];
    if (!second) return first || "Because.";
    const why = /^(I|I'm)\b/.test(second) ? second : second.charAt(0).toLowerCase() + second.slice(1);
    return first ? `${first.slice(0, -1)} because ${why.slice(0, -1)}${first.at(-1)}` : `Because ${why}`;
  }
  // YOU NAME WHAT
  if (words.length <= 4 && words.includes("NAME") && words.includes("WHAT")) {
    const whose = words.find((w) => SUBJECTS[w] || OWNER_SIGNS[w]);
    if (whose) return `What is ${OWNER_SIGNS[whose] ?? OWNERS[SUBJECTS[whose]]} name?`;
  }
  // CAN YOU HELP ME: the helper word comes first in a question.
  if (MODALS.has(words[0]) && SUBJECTS[words[1]] && cue !== "question") return clause(words, "question");
  // MY NAME VED, MY FRIEND NAME AMY
  const name = words.indexOf("NAME");
  if (name >= 0 && !words.some((w) => QUESTIONS[w] || VERBS[w])) {
    const before = words.slice(0, name).filter((w) => OWNER_SIGNS[w] || isKnown(w));
    const owner = OWNER_SIGNS[before[0]] ?? OWNERS[SUBJECTS[before[0]]] ?? "my";
    const relative = before.find((w) => isKnown(w));
    const said = words.slice(name + 1).map((w) => capital(w.toLowerCase())).join(" ");
    return `${capital(owner)} ${relative ? `${relative.toLowerCase()}'s ` : ""}name is${said ? ` ${said}.` : "..."}`;
  }
  const p = parse(words);
  const asking = Boolean(p.question) || cue === "question";
  const negative = p.not || cue === "negation";
  const past = p.tense === "past" || p.finished;
  const [verb] = p.verbs;
  const time = p.times.length ? ` ${p.times.join(" ")}` : "";
  const please = p.please ? (verb || p.nouns.length ? ", please" : "") : "";
  const finish = (text) => `${capital(text.replace(/\s+/g, " ").trim())}${time}${please}${asking ? "?" : "."}`;

  if (!verb) {
    const bare = p.nouns.map((n) => n.text ?? thing(n.word, n)).join(" and ");
    const quality = p.adjectives.map((a) => (a.word === "SAME" ? "the same" : a.word.toLowerCase())).join(" and ");
    if (p.modal && !quality && !bare) {
      const modal = negative ? { can: "can't", will: "won't" }[p.modal] ?? `${p.modal}n't` : p.modal;
      return finish(asking ? `${modal} ${p.subject ?? "I"}` : `${p.subject ?? "I"} ${modal}`);
    }
    const no = negative ? " not" : "";
    const future = p.tense === "future";
    if (p.question) {
      const who = p.subject ?? (bare || "that");
      const tail = [p.subject ? bare : "", quality].filter(Boolean).join(" ");
      if (p.question === "how" && quality && !p.subject) return finish(`how ${quality}`);
      if (!p.subject && !bare && !quality) return finish(p.question);
      return finish(future ? `${p.question} will ${who} be ${tail}` : `${p.question} ${be(who, past)} ${who}${no} ${tail}`);
    }
    // A noun after a pronoun with nothing else: "I" + "doctor".
    if (p.subject) {
      const tail = [quality, bare].filter(Boolean).join(" ");
      if (!tail && !time) return finish(p.subject);
      const [n] = p.nouns;
      if (!p.subjectNoun && !quality && n && !n.text && !PEOPLE.has(n.word) && isKnown(n.word)) {
        return finish(`${negative ? "not " : ""}${OWNERS[p.subject]} ${n.word.toLowerCase()}`);
      }
      if (asking) return finish(future ? `will ${p.subject}${no} be ${tail}` : `${be(p.subject, past)} ${p.subject}${no} ${tail}`);
      const verbBe = future ? `will${no} be` : `${be(p.subject, past)}${no}`;
      return finish(`${p.subject} ${verbBe} ${tail}`);
    }
    const more = p.more ? "more " : "";
    const said = p.more && p.nouns.length ? p.nouns.map((n) => n.word.toLowerCase()).join(" and ") : bare;
    if (words.length === 1 && said) return finish(words[0].toLowerCase());
    const text = [negative ? "not" : "", more, quality, said].filter(Boolean).join(" ").trim();
    if (!text) return p.please ? `Please${asking ? "?" : "."}` : negative ? "No." : `${capital(time.trim())}${asking ? "?" : "."}`;
    return finish(text);
  }

  // Requests: HELP ME PLEASE, STOP, WAIT.
  const orders = !p.subject || (p.subject === "I" && words[0] === verb && ["HELP", "GIVE", "WAIT", "TALK", "LOOK", "STOP", "FIND"].includes(verb));
  if (orders && !p.question && !p.tense && !p.finished && !p.modal) {
    const target = p.subject === "I" ? { ...p, nouns: [{ text: "me", word: "ME" }, ...p.nouns] } : p;
    const bare = verb.toLowerCase();
    if (verb === "GIVE" && target !== p) {
      const gift = p.nouns.map((n) => thing(n.word, { ...n, after: verb })).join(" and ");
      return finish(`${negative ? "don't " : ""}give me ${gift}`);
    }
    if (asking && words.length === 1) return finish(bare);
    if (asking) return finish(`do you ${bare} ${rest(target)}`);
    return finish(`${negative ? "don't " : ""}${bare} ${rest(target)}`);
  }

  const subject = p.subject ?? "I";
  const base = verb.toLowerCase();
  const tail = rest(p);
  const does = singular(subject) ? "does" : "do";
  const helper = p.modal ?? (p.tense === "future" ? "will" : past ? "did" : does);
  const joined = p.modal || p.tense === "future";

  if (p.question === "who" && !p.subject) return finish(`who ${past ? VERBS[verb][0] : joined ? `${helper} ${base}` : present(verb, "he")} ${tail}`);
  if (asking) return finish(`${p.question ?? ""} ${helper}${negative ? "n't" : ""} ${subject} ${base} ${tail}`.replace("willn't", "won't").replace("cann't", "can't"));
  if (negative) return finish(`${subject} ${{ will: "won't", can: "can't" }[helper] ?? `${helper}n't`} ${base} ${tail}`);
  if (joined) return finish(`${subject} ${helper} ${base} ${tail}`);
  if (p.times.includes("now") && !past && !STATES.has(verb)) return finish(`${subject} ${be(subject)} ${ing(verb)} ${tail}`);
  return finish(`${subject} ${past ? VERBS[verb][0] : present(verb, subject)} ${tail}`);
}

/**
 * One English sentence for one signed sentence.
 * `cue` is "question", "negation" or "neutral", from the signer's face.
 */
export function buildSentence(gloss, cue = "neutral") {
  let words = gloss.trim().split(/\s+/);
  const openers = [];
  for (let found = true; found && words.length;) {
    found = false;
    const text = words.join(" ");
    for (const [sign, said] of PHRASES) {
      if (text === sign || text.startsWith(`${sign} `)) {
        words = words.slice(sign.split(" ").length);
        openers.push(said);
        found = true;
        break;
      }
    }
    if (!found && Object.hasOwn(GREETINGS, words[0])) {
      openers.push(GREETINGS[words.shift()]);
      found = true;
    } else if (!found && words[0] === "NO" && words.length > 1 && (SUBJECTS[words[1]] || words[1] === "THANK")) {
      words.shift();
      openers.push("No");
      found = true;
    }
  }
  // THANK YOU often closes a sentence as well.
  let closer = "";
  if (words.length > 2 && words.slice(-2).join(" ") === "THANK YOU") {
    words = words.slice(0, -2);
    closer = " Thank you.";
  }
  if (openers.at(-1) === "Thank you" && words.join(" ") === "HELP") return "Thank you for your help.";
  const main = words.join(" ") === "NO" ? "No." : clause(words, cue);
  const opening = openers.map((o, i) => (i ? o.charAt(0).toLowerCase() + o.slice(1) : o)).join(", ").replace(/, i love/g, ", I love");
  if (!opening) return main + closer;
  if (!main) return `${opening}${cue === "question" || openers.at(-1) === "How are you" ? "?" : "."}${closer}`;
  const follows = /^(I|I'm)\b/.test(main) ? main : main.charAt(0).toLowerCase() + main.slice(1);
  return `${opening}, ${openers.at(-1) === "Thank you" ? main : follows}${closer}`.replace(/^((?:.*, )?Thank you), /i, "$1. ");
}
