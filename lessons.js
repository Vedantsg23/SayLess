// lessons.js
// What the Learn page teaches. Every sign points at a picture, clip or written
// description from a named source. Nothing here is guessed: a sign with no reliable,
// reusable source is left out, and the language's `missing` line says so.

import { ASL_SENTENCES, GRAMMAR, ISL_SENTENCES } from "./sentences.js";
import { meaningOf } from "./signs.js";

const COMMONS = "https://commons.wikimedia.org/wiki/";
const fileName = (name) => encodeURIComponent(name.replaceAll(" ", "_"));

/** The way from the first letter to a conversation. */
export const LEVELS = [
  { id: 1, stage: "Beginner", title: "Alphabet" },
  { id: 2, stage: "Beginner", title: "Words" },
  { id: 3, stage: "Intermediate", title: "Phrases" },
  { id: 4, stage: "Intermediate", title: "Sentences" },
  { id: 5, stage: "Advanced", title: "Conversations" }
];

/** Pictures are resized by Wikimedia. Moving files are only served whole, and `src` marks our own copy. */
export const mediaUrl = (sign, width = 500) => sign.src ??
  `${COMMONS}Special:FilePath/${fileName(sign.file)}${sign.kind === "image" ? `?width=${width}` : ""}`;
export const sourcePage = (sign) => sign.page ?? `${COMMONS}File:${fileName(sign.file)}`;

export const LICENSES = {
  "Public domain": "https://creativecommons.org/publicdomain/mark/1.0/",
  CC0: "https://creativecommons.org/publicdomain/zero/1.0/",
  "CC BY 3.0": "https://creativecommons.org/licenses/by/3.0/",
  "CC BY 4.0": "https://creativecommons.org/licenses/by/4.0/",
  "CC BY-SA 3.0": "https://creativecommons.org/licenses/by-sa/3.0/",
  "CC BY-SA 4.0": "https://creativecommons.org/licenses/by-sa/4.0/"
};

const LATIN = [..."ABCDEFGHIJKLMNOPQRSTUVWXYZ"];

/** One picture for each letter. `how` adds a line of help where there is one. */
const pictures = (letters, file, credit, how = {}) =>
  letters.map((label) => ({ label, kind: "image", file: file(label), ...credit, ...(how[label] && { how: how[label] }) }));

const clips = (list, kind, file, credit) =>
  list.map(([name, meaning, label = name]) => ({ label, meaning, kind, file: file(name), ...credit }));

/** Signs drawn from recorded movements. Each entry is a gloss, or a gloss with a line of help. */
const motions = (code, list) => list.map((entry) => {
  const [label, how] = [entry].flat();
  const meaning = meaningOf(code, { gloss: label });
  return { label, kind: "motion", motion: label, ...(meaning.toUpperCase() !== label && { meaning }), ...(how && { how }) };
});
const words = (code) => (id, title, list, note) => ({ id, level: 2, title, ...(note && { note }), signs: motions(code, list) });
const ONE_HANDED = "Some signers held a phone, so a few two-handed signs are shown with one hand.";

/** The rules of a language as its sentence lesson. */
const grammar = (code) => ({
  id: "grammar", level: 4, title: "How sentences work", note: "Read these first. Sign languages do not follow the word order of the spoken language around them.", source: GRAMMAR[code].source, signs: GRAMMAR[code].rules
});

/**
 * Some pictures have their letter printed in a corner. The quiz covers it.
 * Values are the left, top, width and height of the patch, in percent.
 */
const PRINTED = { JSL: [0, 0, 26, 42], LSF: [0, 0, 36, 24], DGS: [0, 84, 60, 16] };

const written = (list) => list.map(([label, how]) => ({ label, how, kind: "text" }));

/* ---------- American ---------- */

export const ASL_LETTERS = {
  A: "Make a fist with your thumb resting against its side.",
  B: "Hold four fingers straight up and together, with your thumb folded across the palm.",
  C: "Curve your fingers and thumb into the shape of a C.",
  D: "Point your index finger up. The other fingertips meet the thumb in a circle.",
  E: "Curl your fingers down so the tips rest on your folded thumb.",
  F: "Touch your thumb to your index finger and spread the other three upward.",
  G: "Point your index finger sideways with your thumb held level beside it.",
  H: "Point your index and middle fingers sideways, held together.",
  I: "Make a fist and raise your little finger.",
  J: "Start from I, then draw a J in the air with your little finger.",
  K: "Raise your index and middle fingers apart, with your thumb between them.",
  L: "Raise your index finger and stick your thumb out to make an L.",
  M: "Tuck your thumb under your first three fingers.",
  N: "Tuck your thumb under your first two fingers.",
  O: "Bring all your fingertips to your thumb to make an O.",
  P: "Make a K, then tip your hand so it points down.",
  Q: "Make a G, then tip your hand so it points down.",
  R: "Cross your middle finger over your index finger.",
  S: "Make a fist with your thumb across the front of your fingers.",
  T: "Make a fist with your thumb tucked between your index and middle fingers.",
  U: "Raise your index and middle fingers, held together.",
  V: "Raise your index and middle fingers, spread apart.",
  W: "Raise your first three fingers, spread apart.",
  X: "Make a fist and raise your index finger in a hook.",
  Y: "Stretch out your thumb and little finger, and fold the rest.",
  Z: "Point your index finger and draw a Z in the air."
};

/* ---------- Japanese ---------- */

const YUBIMOJI = { by: "Nesnad", license: "CC BY-SA 3.0" };
const YUBIMOJI_BY = /^(CHI|TSU|T[AE]|N[AIUEO]|H[AIEO]|FU)$/;
const kana = ([label, meaning, name, how, credit = { ...YUBIMOJI, ...(YUBIMOJI_BY.test(name) && { license: "CC BY 3.0" }) }]) =>
  ({ label, meaning, how, kind: "image", file: /\.\w+$/.test(name) ? name : `${name}-jsl-yubimoji.png`, ...credit });
const WPCLIPART = { by: "wpclipart.com", license: "Public domain" };

const KANA = [
  ["あ", "a", "A", "A fist with your thumb out to the side."],
  ["い", "i", "I", "A fist with your little finger raised."],
  ["う", "u", "U", "Your index and middle fingers raised."],
  ["え", "e", "E", "A clawed hand, with your fingers and thumb curled in."],
  ["お", "o", "O", "A rounded hand, with your thumb touching your fingers."],
  ["か", "ka", "Ka", "Index and middle fingers extended, with your thumb on the middle finger's joint."],
  ["き", "ki", "Ki", "Fox ears: index and little fingers up, thumb touching the other two fingertips."],
  ["く", "ku", "Ku", "All five fingers extended and pointing sideways."],
  ["け", "ke", "Ke-", "Four fingers raised, with your thumb pulled in."],
  ["こ", "ko", "Ko", "A flat hand bent at the knuckles, as if hanging from a table top."],
  ["さ", "sa", "Sa", "A fist."],
  ["し", "shi", "Shi", "Thumb, index and middle fingers extended, pointing sideways."],
  ["す", "su", "Su", "Thumb, index and middle fingers extended, pointing down."],
  ["せ", "se", "Se", "A fist with your middle finger raised, palm facing the other person."],
  ["そ", "so", "So", "Your index finger pointing forward, down and slightly to the side."],
  ["た", "ta", "TA", "A fist with your thumb up."],
  ["ち", "chi", "CHI", "Thumb touching the tips of your flat fingers, with your little finger raised."],
  ["つ", "tsu", "TSU", "Thumb touching your fingertips, with your ring and little fingers raised."],
  ["て", "te", "TE", "An open flat hand."],
  ["と", "to", "To", "Index and middle fingers raised, palm facing you."],
  ["な", "na", "NA", "Index and middle fingers pointing down."],
  ["に", "ni", "NI", "Index and middle fingers pointing sideways."],
  ["ぬ", "nu", "NU", "A fist with your index finger hooked."],
  ["ね", "ne", "NE", "An open hand pointing down, like roots."],
  ["の", "no", "NO", "Trace ノ in the air with your index finger."],
  ["は", "ha", "HA", "Index and middle fingers pointing forward."],
  ["ひ", "hi", "HI", "Your index finger raised."],
  ["ふ", "fu", "FU", "An L shape, with your index finger and thumb, pointing down."],
  ["へ", "he", "HE", "Thumb and little finger extended, pointing down."],
  ["ほ", "ho", "HO", "A slightly bent flat hand facing you."],
  ["ま", "ma", "MA", "Three fingers pointing down, thumb touching your little finger, palm facing you."],
  ["み", "mi", "MI", "Three fingers pointing sideways, palm facing you."],
  ["む", "mu", "MU", "Index finger pointing sideways and thumb pointing up."],
  ["め", "me", "ME", "Index finger and thumb meeting at a point, with the other fingers raised."],
  ["も", "mo", "MO", "Hold your index finger and thumb apart, then bring them together."],
  ["や", "ya", "Ya", "Thumb and little finger extended.", { by: "Nesnad", license: "CC BY-SA 4.0" }],
  ["ゆ", "yu", "Yu", "Three fingers raised, palm facing you."],
  ["よ", "yo", "YO", "Four fingers pointing sideways.", { by: "agoramachina", license: "CC BY-SA 4.0" }],
  ["ら", "ra", "Sign language R.svg", "Index and middle fingers crossed.", WPCLIPART],
  ["り", "ri", "Ri yubimoji.gif", "Trace リ in the air with your index and middle fingers.", { by: "Kwamikagami, Amada44", license: "Public domain" }],
  ["る", "ru", "Sign language 3.jpg", "Thumb, index and middle fingers extended.", { by: "Snailsmakemehappy", license: "CC BY-SA 4.0" }],
  ["れ", "re", "Sign language L.svg", "Thumb and index finger making an L.", WPCLIPART],
  ["ろ", "ro", "LSF LettreX.jpg", "Index and middle fingers raised and hooked.", { by: "Beao", license: "CC BY-SA 3.0" }],
  ["わ", "wa", "Sign language W.svg", "Three fingers raised, thumb touching your little finger.", WPCLIPART]
];

const JSL_CLIP = { by: "ヨコハマべいすまん", license: "CC BY-SA 3.0" };
const jslClips = (list) => list.map(([label, meaning, name]) => ({ label, meaning, kind: "clip", file: `${name}.gif`, ...JSL_CLIP }));

/* ---------- Chinese ---------- */

// Our own translation of the Ministry of Education's 2019 standard, for a right-handed signer.
const CSL_LETTERS = [
  ["A", "Thumb up, with the other four fingers folded into your palm. The back of your hand faces right."],
  ["B", "Bend your thumb into your palm and hold four fingers straight up together. Palm forward, turned slightly left."],
  ["C", "Curve your thumb up and four fingers down to face it, making a C. The open side of your thumb faces you."],
  ["D", "Make a fist, with your thumb on the middle section of your middle finger. The thumb side faces up and back."],
  ["E", "Join your thumb and index finger in a circle. Stretch the other three sideways to the left, slightly apart. The back of your hand faces out."],
  ["F", "Stretch your index and middle fingers sideways to the left, slightly apart. Your thumb holds the ring finger down. The back of your hand faces out."],
  ["G", "Point your index finger sideways to the left and fold the rest, with your thumb on your middle finger. The back of your hand faces out."],
  ["H", "Raise your index and middle fingers together. Your thumb holds the ring finger down. Palm forward, turned slightly left."],
  ["I", "Raise your index finger and fold the rest, with your thumb on your middle finger. Palm forward, turned slightly left."],
  ["J", "Hook your index finger and fold the rest, with your thumb on your middle finger. The thumb side faces you."],
  ["K", "Raise your index finger and hold your middle finger out level, with your thumb touching its middle section. Fold the other two. The thumb side faces you."],
  ["L", "Open your thumb and index finger, with the index finger pointing up. Fold the rest. Palm forward, turned slightly left."],
  ["M", "Put your thumb on your bent little finger, then bend the other three fingers together over the thumb. Fingertips point forward and down."],
  ["N", "Put your thumb on your bent ring finger, then bend your index and middle fingers together over the thumb. Fingertips point forward and down."],
  ["O", "Curve your thumb up and your fingers down until the tips meet in an O. The thumb side faces you."],
  ["P", "Join your thumb and index finger in a circle. Hold the other three straight, together and pointing down."],
  ["Q", "Pinch your thumb below your index and middle fingers, pointing forward and slightly left. Fold the other two."],
  ["R", "Open your thumb and index finger, with the index finger pointing left and the thumb up. Fold the rest. The back of your hand faces out."],
  ["S", "Keep your thumb close to your palm and bend four fingers together, slightly curved, to a right angle with the palm. Palm forward, turned slightly left."],
  ["T", "Touch the tips of your thumb, middle and ring fingers together. Raise your index and little fingers. Palm forward, turned slightly left."],
  ["U", "Keep your thumb close to your palm and hold four fingers straight up together. Palm forward, turned slightly left."],
  ["V", "Raise your index and middle fingers in a V. Your thumb holds the ring finger down. Palm forward, turned slightly left."],
  ["W", "Raise your first three fingers apart in a W. Your thumb holds the little finger down. Palm forward, turned slightly left."],
  ["X", "Raise your index and middle fingers, with the middle finger crossed onto the index finger. Fold the rest. Palm forward, turned slightly left."],
  ["Y", "Stretch out your thumb and little finger, tips up, and fold the rest. Palm forward, turned slightly left."],
  ["Z", "Stretch your index and little fingers sideways to the left. Your thumb holds the middle and ring fingers down. The back of your hand faces out."]
];
const CSL_PAIRS = [
  ["ZH", "Stretch your index, middle and little fingers sideways to the left, with the first two together. Your thumb holds the ring finger down. The back of your hand faces out."],
  ["CH", "Hold your thumb below and four fingers together above, pointing left, in a flattened oval. The thumb side faces you."],
  ["SH", "Keep your thumb close to your palm. Bend your index and middle fingers together, slightly curved, to a right angle with the palm. Fold the other two."],
  ["NG", "Stretch your little finger sideways to the left. Your thumb rests on the other three folded fingers. The back of your hand faces out."],
  ["Ê", "Make E, then shake your hand up and down twice."],
  ["Ü", "Make U, then wave your four fingers back and forth twice."]
];

/* ---------- British ---------- */

const bslLetters = (label) => `BSL letter ${label}.svg`;
const BSL_LETTER_CREDIT = { by: "Coloringbuddymike", license: "CC BY-SA 3.0" };
const FARLEY = { by: "Nathanael Farley", license: "CC BY 4.0" };
const BSL_NUMBERS = [
  ["1", "BSL 1 with lip pattern one"],
  ["2", "BSL V@DistalSternumhigh-PalmBack with lip pattern of 'two'"],
  ["3", "BSL 6@DistalSternumhigh-PalmBack with lip pattern of 'three'"],
  ["4", "BSL 4@DistalSternumhigh-PalmBack with lip pattern of 'four'"],
  ["5", "BSL 5@DistalSternumhigh-PalmBack with lip pattern of 'five'"],
  ["6", "BSL Su\"@DistalSternumhigh-PalmBack with lip pattern of 'six'", "CC BY-SA 4.0"],
  ["7", "BSL 1u\"@DistalSternumhigh-PalmBackTipAcross with lip pattern of 'seven'"],
  ["8", "BSL Vu\"@DistalSternumhigh-PalmBackTipAcross with lip pattern of 'eight'"],
  ["9", "BSL 6u\"@DistalSternumhigh-PalmBackTipAcross with lip pattern of 'nine'"],
  ["10", "BSL 1\"u@DistalSternumhigh-PalmBack with lip pattern of 'ten'"],
  ["11", "BSL Su@DistalSternumhigh Twist with lip pattern 'eleven'"],
  ["12", "BSL SmallC@DistalSternumhigh-TipForward Wiggle with lip pattern 'twelve'"],
  ["13", "BSL V~o~@DistalSternumhigh-TipForward Wiggle with lip pattern 'thirteen'"],
  ["14", "BSL 6~o~@DistalSternumhigh-TipForward Wiggle with lip pattern 'fourteen'"],
  ["15", "BSL Claw5@DistalSternumhigh-TipForward with lip pattern 'fifteen'", "CC BY-SA 4.0"],
  ["16", "BSL Su\"@DistalSternumhigh-PalmBack Upanddown with lip pattern 'sixteen' 01"],
  ["17", "BSL 1u\"@DistalSternumhigh-PalmBackTipAcross Upanddown with lip pattern 'seventeen'"],
  ["18", "BSL Vu\"@DistalSternumhigh-PalmBack Upanddown with lip pattern 'eighteen'"],
  ["19", "BSL 6u\"@DistalSternumhigh-PalmBack Upanddown with lip pattern 'nineteen'"]
].map(([label, name, license]) => ({ label, kind: "video", file: `${name}.webm`, ...FARLEY, ...(license && { license }) }));

/* ---------- French ---------- */

const JAUVERT = { by: "Laura Jauvert, edited by Edouard Lopez", license: "CC BY 3.0" };
const french = (list) => clips(list, "video", (name) => `LL-Q33302 (fsl)-Laura Jauvert-${name}.webm`, JAUVERT);

/* ---------- German ---------- */

const HUBER = { by: "Richard Huber", license: "CC BY-SA 4.0" };
const germanLetters = [...LATIN, "Ä", "Ö", "Ü", "SCH"].map((label) => ({
  label, kind: "image", file: `Fingeralphabet ${label === "SCH" ? "Sch" : label}.jpg`, ...HUBER,
  ...(label === "A" && { by: "Deutsche Gehörlosenhilfe Bayern e.V." }),
  ...("JS".includes(label) && { license: "CC BY 4.0" })
}));

/* ---------- American and Indian words ---------- */

const asl = words("ASL");
const ASL_WORDS = [
  asl("greetings", "Greetings", ["HELLO", "GOODBYE", "PLEASE", "THANK YOU", "SORRY", "YES", "NO", "NICE", "MEET", "FINE", "I LOVE YOU"], ONE_HANDED),
  asl("me-and-you", "You and me", [["I", "Point to yourself."], ["YOU", "Point at the person."], ["HE/SHE", "Point to where the person is, or to a place you choose for them."], "WE", ["MY", "A flat hand on your chest."], ["YOUR", "A flat palm towards the person."], ["HIS/HER", "A flat palm towards the place you chose for them."], "NAME", "DEAF", "SIGN", "LEARN"]),
  asl("questions", "Questions", ["WHO", "WHAT", "WHERE", "WHEN", "WHY", "HOW", "WHICH"], "Lower your eyebrows while you ask these."),
  asl("family", "Family", [["MOTHER", "Signs for women are made near the chin."], ["FATHER", "Signs for men are made near the forehead."], "BROTHER", "SISTER", "BABY", "CHILD", "CHILDREN", "GRANDMOTHER", "GRANDFATHER", "AUNT", "UNCLE", "COUSIN"]),
  asl("people", "People", ["PERSON", "PEOPLE", "EVERYONE", "MAN", "WOMAN", "BOY", "GIRL", "FRIEND", "BOYFRIEND", "TEACHER", "DOCTOR", "NURSE", "POLICE"]),
  asl("feelings", "Feelings", ["HAPPY", "SAD", "ANGRY", "SCARED", "TIRED", "SICK", "HURT", "HUNGRY", "THIRSTY", "BUSY", "CONFUSED"], "Let your face show the feeling. It is part of the sign."),
  asl("first-verbs", "First actions", ["WANT", "NEED", "LIKE", "LOVE", "HATE", "HAVE", "GO", "COME", "HELP", "KNOW", "UNDERSTAND", "FORGET", "THINK"]),
  asl("daily", "Every day", ["EAT", "DRINK", "SLEEP", "WAKE UP", "WORK", "PLAY", "READ", "WRITE", "COOK", "CLEAN", "WASH", "BUY", "DRIVE", "LIVE", "CALL"]),
  asl("talking", "Talking", ["TALK", "SAY", "ASK", "ANSWER", "SHOW", "LISTEN", "HEAR", "SEE", "LOOK", "WATCH", "COMMUNICATE"]),
  asl("doing", "More actions", ["GIVE", "TAKE", "BRING", "MAKE", "FIND", "FIX", "BREAK", "OPEN", "CLOSE", "START", "STOP", "FINISH", "WAIT", "HURRY", "CHOOSE"]),
  asl("moving", "Moving and fun", ["SIT", "STAND", "WALK", "RUN", "RIDE", "SWIM", "DANCE", "SING", "DRAW", "HUG", "SMILE", "CRY", "CELEBRATE"]),
  asl("time", "Time", ["NOW", "TODAY", "TOMORROW", "YESTERDAY", "MORNING", "NIGHT", "TONIGHT", "DAY", "TIME", "BEFORE", "AFTER", "LATER", "EARLY", "FUTURE"]),
  asl("food", "Food and drink", ["FOOD", "WATER", "MILK", "COFFEE", "JUICE", "BREAD", "CHEESE", "CHICKEN", "PIZZA", "APPLE", "BANANA", "COOKIE", "CHOCOLATE", "CANDY", "BREAKFAST", "LUNCH", "DINNER", "DELICIOUS"]),
  asl("places", "Places", ["HOME", "SCHOOL", "CLASS", "COLLEGE", "STORE", "BATHROOM", "KITCHEN", "ROOM", "OUTSIDE", "STREET", "CITY", "COUNTRY", "CHURCH", "PARTY"]),
  asl("travel", "Getting around", ["CAR", "BUS", "TRAIN", "PLANE", "BICYCLE", "BOAT"]),
  asl("things", "Things", ["BOOK", "PHONE", "COMPUTER", "CAMERA", "BOX", "BALL", "BED", "CHAIR", "TABLE", "COUCH", "DOOR", "WINDOW", "CLOTHES", "SHIRT", "SHOE", "HAT", "STORY", "ART"]),
  asl("describing", "Describing", ["GOOD", "BAD", "BETTER", "BEST", "BIG", "SMALL", "TALL", "SHORT", "NEW", "OLD", "HOT", "COLD", "FAST", "SLOW", "EASY", "HARD", "BEAUTIFUL", "CLEAN", "DIRTY", "QUIET", "LOUD", "HEAVY", "SAME", "DIFFERENT"]),
  asl("colours", "Colours", ["RED", "ORANGE", "YELLOW", "GREEN", "BLUE", "BLACK", "WHITE"]),
  asl("animals", "Animals", ["ANIMAL", "DOG", "CAT", "BIRD", "FISH", "COW", "HORSE", "PIG", "DUCK"]),
  asl("weather", "Weather and days", ["SUN", "RAIN", "SNOW", "BIRTHDAY", "CHRISTMAS"]),
  asl("small-words", "Words that join", ["CAN", "WILL", "MUST", "SHOULD", "NOT", "AND", "BUT", "OR", "BECAUSE", "IF", "WITH", "BOTH", "MORE", "MANY", "SOME", "ALL", "EVERY", "THIS", "THAT", "FIRST", "LAST", "AGAIN"], "With these you can build your own sentences.")
];

const isl = words("ISL");
const ISL_WORDS = [
  isl("greetings", "Greetings", ["HELLO", "HOW ARE YOU", "THANK YOU", "GOOD MORNING", "GOOD AFTERNOON", "GOOD EVENING", "GOOD NIGHT"]),
  isl("me-and-you", "You and me", ["ME", "YOU", "HE", "SHE", "WE", "THEY"]),
  isl("family", "Family", ["MOTHER", "FATHER", "BROTHER", "SISTER", "SON", "DAUGHTER", "HUSBAND", "WIFE", "GRANDFATHER", "GRANDMOTHER", "FAMILY"]),
  isl("people", "People", ["MAN", "WOMAN", "BOY", "GIRL", "CHILD", "BABY", "FRIEND", "NEIGHBOUR"]),
  isl("jobs", "Jobs", ["TEACHER", "STUDENT", "DOCTOR", "PATIENT", "POLICE", "LAWYER", "MANAGER", "WAITER", "ARTIST", "ACTOR", "SOLDIER"]),
  isl("days", "Days", ["MONDAY", "TUESDAY", "WEDNESDAY", "THURSDAY", "FRIDAY", "SATURDAY", "SUNDAY"]),
  isl("time", "Time", ["TODAY", "TOMORROW", "YESTERDAY", "MORNING", "AFTERNOON", "EVENING", "NIGHT", "TIME", "HOUR", "MINUTE", "WEEK", "MONTH", "YEAR", "SUMMER", "WINTER", "MONSOON"]),
  isl("places", "Places", ["INDIA", "CITY", "HOUSE", "SCHOOL", "UNIVERSITY", "LIBRARY", "OFFICE", "HOSPITAL", "MARKET", "SHOP", "BANK", "PARK", "RESTAURANT", "TEMPLE", "STREET", "TRAIN STATION", "BATHROOM", "BEDROOM", "KITCHEN"]),
  isl("feelings", "Feeling and health", ["HAPPY", "SAD", "SICK", "HEALTHY", "STRONG", "WEAK", "DEAF", "BLIND"]),
  isl("describing", "Describing", ["GOOD", "BAD", "NICE", "BEAUTIFUL", "UGLY", "BIG", "SMALL", "TALL", "SHORT", "LONG", "NEW", "OLD", "YOUNG", "FAST", "SLOW", "HOT", "COLD", "WARM", "WET", "DRY", "CLEAN", "DIRTY", "HEAVY", "LIGHT", "QUIET", "LOUD", "RICH", "POOR", "CHEAP", "EXPENSIVE"]),
  isl("things", "Things", ["BOOK", "PEN", "PENCIL", "PAPER", "NEWSPAPER", "LETTER", "BAG", "MONEY", "MEDICINE", "KEY", "CLOCK", "GIFT", "CHAIR", "TABLE", "BED", "DOOR", "WINDOW"]),
  isl("machines", "Machines and travel", ["PHONE", "COMPUTER", "TV", "RADIO", "CAMERA", "CAR", "BUS", "TRAIN", "PLANE", "BICYCLE", "TRUCK", "BOAT"]),
  isl("clothes", "Clothes and more", ["SHIRT", "DRESS", "SHOE", "HAT", "BALL", "SPORT", "JOB", "PEACE", "GOD"]),
  isl("colours", "Colours", ["RED", "ORANGE", "YELLOW", "GREEN", "BLUE", "PINK", "BROWN", "BLACK", "WHITE"]),
  isl("animals", "Animals", ["ANIMAL", "DOG", "CAT", "COW", "HORSE", "BIRD", "FISH"])
];
const HAMBIR = { by: "Sarthak Hambir", license: "CC BY-SA 4.0", source: "Multimodal Indian Sign Language Dataset", page: "https://www.kaggle.com/datasets/sarthakhambir/multimodal-indian-sign-language-dataset" };

export const LESSONS = {
  ASL: {
    textSource: GRAMMAR.ASL.source,
    units: [
      { id: "alphabet", level: 1, title: "Alphabet", signs: pictures(LATIN, (l) => `Sign language ${l}.svg`, WPCLIPART, ASL_LETTERS) },
      { id: "numbers", level: 1, title: "Numbers", note: "Hold 1 to 5 with your palm towards you. From 6 on, turn it to face the other person.", signs: motions("ASL", Array.from({ length: 11 }, (_, i) => String(i))) },
      ...ASL_WORDS,
      ...ASL_SENTENCES
    ],
    watch: { id: "OFlZdH2xEe8", title: "Sign language is my superpower", by: "Austin Vaday at TEDxUCLA", note: "A spoken talk about growing up deaf and finding ASL at 12. It is background on the language, not a signing lesson." },
    more: { label: "Look up more words on HandSpeak", url: "https://www.handspeak.com/" }
  },
  ISL: {
    textSource: GRAMMAR.ISL.source,
    units: [
      { id: "alphabet", level: 1, title: "Alphabet", note: "C, I, L, O, U and V use one hand. The rest use both.", signs: LATIN.map((label) => ({ label, kind: "image", src: `assets/letters/isl/${label}.webp`, ...HAMBIR })) },
      ...ISL_WORDS,
      ...ISL_SENTENCES.filter((unit) => unit.level < 4),
      grammar("ISL"),
      ...ISL_SENTENCES.filter((unit) => unit.level > 3)
    ],
    missing: "Question words and most verbs are not here yet, because no reusable recordings were found. That is why the Indian sentences stay simple.",
    more: { label: "Look up more signs at the Indian Sign Language Research and Training Centre", url: "https://islrtc.nic.in/" }
  },
  BSL: {
    units: [
      { id: "alphabet", level: 1, title: "Alphabet", note: "British letters use both hands.", signs: pictures(LATIN, bslLetters, BSL_LETTER_CREDIT) },
      { id: "numbers", level: 1, title: "Numbers", note: "Numbers differ around the UK. This is one regional set, with its lip patterns.", signs: BSL_NUMBERS },
      { id: "words", level: 2, title: "First word", signs: [{ label: "THANK YOU", kind: "image", file: "Bsl-thank-you.svg", by: "Sladen", license: "Public domain" }] },
      grammar("BSL")
    ],
    missing: "More British words are not here yet. Only THANK YOU had a reusable source.",
    more: { label: "Look up words in the BSL SignBank dictionary", url: "https://bslsignbank.ucl.ac.uk/" }
  },
  AUSLAN: {
    units: [
      { id: "alphabet", level: 1, title: "Alphabet", note: "Auslan shares its two-handed alphabet with British Sign Language, so these are the same pictures.", signs: pictures(LATIN, bslLetters, BSL_LETTER_CREDIT) },
      grammar("AUSLAN")
    ],
    missing: "Auslan words are not here yet. No reusable clips were found.",
    more: { label: "Look up words in the Auslan Signbank dictionary", url: "https://auslan.org.au/" }
  },
  JSL: {
    units: [
      { id: "alphabet", level: 1, title: "Kana", printed: PRINTED.JSL, note: "Moving a kana sideways makes it voiced, so か becomes が.", signs: [
        ...KANA.map(kana),
        { label: "を", meaning: "wo", how: "Make お and move it in towards your body.", kind: "text" },
        { label: "ん", meaning: "n", how: "Trace ン in the air: your index finger sweeps down, then up to the side.", kind: "text" }
      ] },
      { id: "people", level: 2, title: "People", signs: jslClips([["私", "I, me", "JSLwatashi060411"], ["あなた", "you", "JSLanata001"], ["男", "man", "JSLotoko"], ["女", "woman", "JSLonnna"], ["父", "father", "JSLchichi06041101"]]) },
      { id: "words", level: 2, title: "Everyday words", signs: jslClips([["わかる", "understand", "JSLwakaru"], ["見る", "see", "JSLmiru001"], ["手話", "sign language", "JSLsyuwa002"], ["料理", "cooking", "JSLryouri001"], ["掃除", "cleaning", "JSLsouji"], ["山", "mountain", "JSLyama"]]) },
      { id: "colours", level: 2, title: "Colours", signs: jslClips([["赤", "red", "JSLaka001"], ["黄色", "yellow", "JSLkiiro001"], ["白", "white", "JSLshiro001"], ["黒", "black", "JSLkuro001"]]) },
      { id: "animals", level: 2, title: "Animals", signs: jslClips([["狐", "fox", "JSLkitsune001"], ["猿", "monkey", "JSLsaru001"]]) },
      grammar("JSL")
    ],
    textSource: { label: "Japanese manual syllabary, Wikipedia", url: "https://en.wikipedia.org/wiki/Japanese_manual_syllabary" }
  },
  LSF: {
    units: [
      { id: "alphabet", level: 1, title: "Alphabet", printed: PRINTED.LSF, signs: pictures(LATIN, (l) => `LSF Lettre${l}.jpg`, { by: "Beao", license: "CC BY-SA 3.0" }) },
      { id: "greetings", level: 2, title: "Greetings", signs: french([["Bonjour", "hello"], ["Bonsoir", "good evening"], ["Merci", "thank you"], ["S'il vous plait", "please", "S'il vous plaît"], ["Oui", "yes"], ["Non", "no"], ["Pardon", "sorry"], ["Ça va", "how are you, I'm fine"], ["Au revoir", "goodbye"]]) },
      { id: "questions", level: 2, title: "Questions", signs: french([["Quoi ?", "what?"], ["Quand ?", "when?"], ["Comment", "how?"], ["Pourquoi", "why?"], ["Comprendre", "understand"]]) },
      { id: "people", level: 2, title: "People", signs: french([["Moi", "me"], ["Nous", "we"], ["Famille", "family"], ["Enfant", "child"], ["Soeur", "sister", "Sœur"], ["Fils", "son"], ["Sourd", "deaf"], ["Entendant", "hearing"]]) },
      { id: "colours", level: 2, title: "Colours", signs: french([["Rouge", "red"], ["Bleu", "blue"], ["Vert", "green"], ["Rose", "pink"], ["Orange", "orange"], ["Noir", "black"], ["Blanc", "white"]]) },
      { id: "everyday", level: 2, title: "Everyday", signs: french([["Eau", "water"], ["Pain", "bread"], ["Pomme", "apple"], ["Fromage", "cheese"], ["Chocolat", "chocolate"], ["Chien", "dog"], ["Chat", "cat"], ["École", "school"], ["Travailler", "work"], ["Aujourd'hui", "today"], ["Demain", "tomorrow"]]) },
      grammar("LSF")
    ]
  },
  DGS: {
    units: [
      { id: "alphabet", level: 1, title: "Alphabet", printed: PRINTED.DGS, note: "German adds Ä, Ö, Ü and a single sign for SCH.", signs: germanLetters },
      grammar("DGS")
    ],
    missing: "German words are not here yet. No reusable clips were found.",
    more: { label: "Look up words in the DGS-Korpus dictionary", url: "https://dw-dgs.de/" }
  },
  CSL: {
    units: [
      { id: "alphabet", level: 1, title: "Alphabet", note: "Described for your right hand. Mirror it if you sign with your left.", signs: written(CSL_LETTERS) },
      { id: "pairs", level: 1, title: "Pairs and accents", signs: written(CSL_PAIRS) },
      grammar("CSL")
    ],
    textSource: { label: "the Chinese manual alphabet standard, GF 0021-2019", url: "http://www.moe.gov.cn/jyb_xwfb/moe_2082/siju/yywzxxgls/ztzl_yywzgfbz/201404/W020191101556565933988.pdf" },
    missing: "Chinese signs are in words, not pictures, and words are not here yet. No reusable media was found.",
    more: { label: "See every handshape drawn in the official standard", url: "http://www.moe.gov.cn/jyb_xwfb/moe_2082/siju/yywzxxgls/ztzl_yywzgfbz/201404/W020191101556565933988.pdf" }
  }
};
