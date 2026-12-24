// sentences.js
// The phrases, sentences and conversations taught on the Learn page, in sign
// order, and how sentences are built in each language. The rules come from the
// sources named in GRAMMAR. The example sentences are ours, written with those rules.

/**
 * One sentence. `signs` is in sign order: THANK_YOU is one sign, fs:ANNA is spelled
 * letter by letter. `face` covers the whole sentence unless a sign carries its own,
 * as in COFFEE/up. Faces: up (brows raised), down (brows lowered), shake (headshake).
 */
const say = (label, signs, how = "", face = null) => ({
  label, kind: "sentence", how,
  tokens: signs.split(" ").map((word) => {
    const [name, own] = word.split(/\/(?=up$|down$|shake$|none$)/);
    const shown = own === "none" ? null : own ?? face;
    if (name.startsWith("fs:")) return { gloss: name.slice(3), letters: [...name.slice(3)], ...(shown && { face: shown }) };
    return { gloss: name.replaceAll("_", " "), ...(shown && { face: shown }) };
  })
});

/** A short exchange. Lines that start with A and B take turns. */
const talk = (label, meaning, lines) => ({ label, meaning, kind: "talk", lines: lines.map(([who, ...line]) => ({ who, ...say(...line) })) });

const rule = (label, how, example) => ({ label, how, kind: "text", ...(example && { example }) });

const ASK = "Raise your eyebrows and lean in until the last sign.";
const ASK_WHAT = "Lower your eyebrows. The question word comes last.";

export const ASL_SENTENCES = [
  { id: "phrases", level: 3, title: "First phrases", note: "Two or three signs that already say a whole thing.", signs: [
    say("Good morning.", "GOOD MORNING"),
    say("Good night.", "GOOD NIGHT"),
    say("How are you?", "HOW YOU", "Point at the person for YOU. Lower your eyebrows while you ask.", "down"),
    say("I am fine, thank you.", "I FINE THANK_YOU", "There is no sign for \"am\". Point to yourself, then say how you are."),
    say("Nice to meet you.", "NICE MEET YOU", "Look at the person the whole time."),
    say("I love you.", "I LOVE YOU"),
    say("I am sorry.", "I SORRY", "Let your face show it."),
    say("See you later.", "SEE YOU LATER"),
    say("See you tomorrow.", "SEE YOU TOMORROW")
  ] },
  { id: "yourself", level: 3, title: "About yourself", note: "Names and places are spelled letter by letter. Swap in your own.", signs: [
    say("My name is Anna.", "MY NAME fs:ANNA", "A flat hand on your chest means MY. A pointing finger means I."),
    say("What is your name?", "YOUR NAME WHAT", ASK_WHAT, "down"),
    say("I live in Delhi.", "I LIVE fs:DELHI", "Hold your hand steady while you spell. Do not bounce it."),
    say("I am learning to sign.", "I LEARN SIGN"),
    say("Are you deaf?", "YOU DEAF", ASK, "up"),
    say("I have two sisters.", "I HAVE 2 SISTER", "The number already says there is more than one, so SISTER stays the same."),
    say("I work at a school.", "I WORK SCHOOL", "No sign for \"at\" is needed.")
  ] },
  { id: "help", level: 3, title: "Getting help", signs: [
    say("Where is the bathroom?", "BATHROOM WHERE", ASK_WHAT, "down"),
    say("I do not understand.", "I UNDERSTAND/shake NOT/shake", "Shake your head from UNDERSTAND to the end."),
    say("Please sign that again.", "SIGN AGAIN PLEASE"),
    say("Please sign slowly.", "SIGN SLOW PLEASE"),
    say("Can you help me?", "YOU CAN HELP ME", ASK, "up"),
    say("I need a doctor.", "I NEED DOCTOR"),
    say("Please wait.", "WAIT PLEASE"),
    say("Please write it down.", "WRITE PLEASE")
  ] },
  { id: "table", level: 3, title: "Food and drink", signs: [
    say("I am hungry.", "I HUNGRY"),
    say("I want water, please.", "I WANT WATER PLEASE"),
    say("Do you want coffee?", "YOU WANT COFFEE", ASK, "up"),
    say("What do you want to eat?", "YOU WANT EAT WHAT", ASK_WHAT, "down"),
    say("The food is good.", "FOOD GOOD", "Name the thing, then describe it."),
    say("More milk, please.", "MORE MILK PLEASE"),
    say("I have eaten.", "I EAT FINISH", "FINISH after the action says it is done.")
  ] },
  { id: "small-things", level: 3, title: "Small things that matter", signs: [
    rule("Look at the face", "Watch the other person's face, not their hands. You will still see the hands, and half the grammar is on the face."),
    rule("Eyebrows up", "Raise your eyebrows and tilt your head forward for a question with a yes or no answer. Without that, the same signs are a statement.", "YOU HUNGRY"),
    rule("Eyebrows down", "Lower your eyebrows for who, what, where, when, why and how."),
    rule("Shake your head", "A headshake while you sign turns the sentence negative. You can add NOT, but the headshake does the work."),
    rule("Point at people", "Point to yourself for I, at the person for YOU, and to the side for someone who is not there. Point back to the same place each time you mean them."),
    rule("I and MY", "A pointing finger means the person. A flat hand means it belongs to them."),
    rule("Hold the last sign", "Keep the last sign of a question still for a moment. It tells the other person it is their turn."),
    rule("Leave out small words", "There are no signs for a, an, the, am, is or are."),
    rule("Say \"very\" with size", "Make the sign bigger, slower or sharper, and let your face show how much."),
    rule("Spell clearly", "Keep your hand in one place beside your shoulder, palm forward. A steady rhythm is easier to read than speed.")
  ] },

  { id: "order", level: 4, title: "Who does what", note: "The plain order is the same as in English: who, action, thing.", signs: [
    say("I like dogs.", "I LIKE DOG", "One sign stands for one dog or many."),
    say("My mother loves coffee.", "MY MOTHER LOVE COFFEE", "The verb has no -s ending. It never changes."),
    say("They are reading a book.", "HE/SHE READ BOOK", "One point covers he, she and they. ASL does not mark gender here."),
    say("We are going home.", "WE GO HOME"),
    say("My friend is helping me.", "MY FRIEND HELP ME")
  ] },
  { id: "time-first", level: 4, title: "Time comes first", note: "Say when, and everything after it happens then. The verb does not change.", signs: [
    say("I worked yesterday.", "YESTERDAY I WORK"),
    say("We are going to school tomorrow.", "TOMORROW WE GO SCHOOL"),
    say("I am eating now.", "NOW I EAT"),
    say("I drink milk in the morning.", "MORNING I DRINK MILK"),
    say("I am going to cook tonight.", "TONIGHT I COOK")
  ] },
  { id: "yes-no", level: 4, title: "Yes or no questions", note: "Keep the order of a statement. Your eyebrows make it a question.", signs: [
    say("Are you hungry?", "YOU HUNGRY", ASK, "up"),
    say("Do you have a car?", "YOU HAVE CAR", ASK, "up"),
    say("Have you finished work?", "YOU WORK FINISH", ASK, "up"),
    say("Do you want to play?", "YOU WANT PLAY", ASK, "up"),
    say("Is your brother sick?", "YOUR BROTHER SICK", ASK, "up")
  ] },
  { id: "wh", level: 4, title: "Question words", note: "The question word goes at the end, with your eyebrows down.", signs: [
    say("Where do you live?", "YOU LIVE WHERE", ASK_WHAT, "down"),
    say("What do you want?", "YOU WANT WHAT", ASK_WHAT, "down"),
    say("Who is your teacher?", "YOUR TEACHER WHO", ASK_WHAT, "down"),
    say("Why are you sad?", "YOU SAD WHY", ASK_WHAT, "down"),
    say("When are you going home?", "YOU GO HOME WHEN", ASK_WHAT, "down"),
    say("Which do you like?", "YOU LIKE WHICH", ASK_WHAT, "down")
  ] },
  { id: "no", level: 4, title: "Saying no", note: "Shake your head. NOT often comes at the end.", signs: [
    say("I do not like milk.", "I LIKE/shake MILK/shake NOT/shake"),
    say("I am not tired.", "I TIRED/shake NOT/shake"),
    say("I do not have time.", "I HAVE/shake TIME/shake NOT/shake"),
    say("They are not working today.", "TODAY HE/SHE WORK/shake NOT/shake", "Time still comes first."),
    say("No, thank you.", "NO/shake THANK_YOU")
  ] },
  { id: "describe", level: 4, title: "Describing things", note: "Name the thing first, then say what it is like.", signs: [
    say("My red car", "MY CAR RED"),
    say("The coffee is hot.", "COFFEE HOT"),
    say("I have a small dog.", "I HAVE DOG SMALL"),
    say("My home is big.", "MY HOME BIG"),
    say("Your sister is beautiful.", "YOUR SISTER BEAUTIFUL")
  ] },
  { id: "topic", level: 4, title: "Topic first", note: "Put what you are talking about first, with your eyebrows up. Pause, then say the rest.", signs: [
    say("Coffee? I love it.", "COFFEE/up I LOVE"),
    say("Pizza is something I do not like.", "PIZZA/up I LIKE/shake NOT/shake", "Your eyebrows drop after the topic, and the headshake begins."),
    say("I have already read that book.", "BOOK/up I READ FINISH"),
    say("My brother is a doctor.", "MY/up BROTHER/up DOCTOR"),
    say("Do you like dogs?", "DOG/up YOU/up LIKE/up")
  ] },
  { id: "done", level: 4, title: "Done and still to come", note: "FINISH shows that something is over. WILL shows that it is ahead.", signs: [
    say("I ate.", "I EAT FINISH"),
    say("I will help you.", "I WILL HELP YOU"),
    say("I will call you later.", "LATER I WILL CALL YOU"),
    say("Are you done?", "YOU FINISH", ASK, "up")
  ] },
  { id: "join", level: 4, title: "Joining ideas", signs: [
    say("I am tired, but happy.", "I TIRED BUT HAPPY"),
    say("If it rains, I will go home.", "IF/up RAIN/up I GO HOME", "Eyebrows up for the \"if\" part, then down again for what follows."),
    say("I am sad because my dog is sick.", "I SAD WHY/up MY DOG SICK", "Signers often ask their own question and answer it. Raise your eyebrows on WHY."),
    say("Do you want coffee or milk?", "COFFEE MILK YOU WANT WHICH", "Name both, then ask which.", "down"),
    say("I want to go, but I am busy.", "I WANT GO BUT I BUSY")
  ] },

  { id: "conversations", level: 5, title: "Conversations", note: "Two people take turns. Watch once, then sign one side yourself.", signs: [
    talk("Meeting someone", "Names, and how long you have been learning", [
      ["A", "Hello! What is your name?", "HELLO/none YOUR NAME WHAT", "", "down"],
      ["B", "My name is Sam. What is yours?", "MY/none NAME/none fs:SAM/none YOUR NAME", "", "down"],
      ["A", "My name is Anna. Nice to meet you.", "MY NAME fs:ANNA NICE MEET YOU"],
      ["B", "Nice to meet you. Are you deaf?", "NICE/none MEET/none YOU/none YOU DEAF", "", "up"],
      ["A", "No, I am learning to sign.", "NO/shake I LEARN SIGN"]
    ]),
    talk("At a café", "Ordering a drink", [
      ["A", "What do you want to drink?", "YOU WANT DRINK WHAT", "", "down"],
      ["B", "I want coffee, please.", "I WANT COFFEE PLEASE"],
      ["A", "Do you want milk?", "YOU WANT MILK", "", "up"],
      ["B", "No, thank you.", "NO/shake THANK_YOU"]
    ]),
    talk("Asking for help", "Finding the bathroom", [
      ["A", "Hello, can you help me?", "HELLO/none YOU CAN HELP ME", "", "up"],
      ["B", "Yes. What do you need?", "YES/none YOU NEED WHAT", "", "down"],
      ["A", "Where is the bathroom?", "BATHROOM WHERE", "", "down"],
      ["B", "I will show you.", "I WILL SHOW YOU"],
      ["A", "Thank you!", "THANK_YOU"]
    ]),
    talk("Making plans", "Meeting for food tomorrow", [
      ["A", "Are you busy tomorrow?", "TOMORROW YOU BUSY", "", "up"],
      ["B", "No. Why?", "NO/shake WHY/down"],
      ["A", "Do you want to eat pizza with me?", "YOU WANT EAT PIZZA WITH ME", "", "up"],
      ["B", "Yes! When?", "YES WHEN/down"],
      ["A", "At six. See you tomorrow!", "TIME 6 SEE YOU TOMORROW"]
    ]),
    talk("Feeling unwell", "Telling someone you are sick", [
      ["A", "How are you?", "HOW YOU", "", "down"],
      ["B", "I am sick. I did not sleep.", "I SICK I SLEEP/shake NOT/shake"],
      ["A", "Do you need a doctor?", "YOU NEED DOCTOR", "", "up"],
      ["B", "Yes, please help me.", "YES PLEASE HELP ME"]
    ])
  ] }
];

export const ISL_SENTENCES = [
  { id: "phrases", level: 3, title: "First phrases", note: "The recordings hold greetings, people, things and describing words. Question words and most verbs are not here yet.", signs: [
    say("I am happy.", "ME HAPPY", "There is no sign for \"am\"."),
    say("You are beautiful.", "YOU BEAUTIFUL"),
    say("Good morning, teacher.", "GOOD_MORNING TEACHER"),
    say("Hello, how are you?", "HELLO HOW_ARE_YOU"),
    say("Thank you, friend.", "THANK_YOU FRIEND"),
    say("Good night, mother.", "GOOD_NIGHT MOTHER")
  ] },
  { id: "statements", level: 4, title: "Who, then what", note: "What you say about someone comes at the end.", signs: [
    say("I am a teacher.", "ME TEACHER"),
    say("She is a doctor.", "SHE DOCTOR"),
    say("He is my friend.", "HE ME FRIEND", "Belonging is shown by pointing to the person it belongs to."),
    say("My father is sick.", "ME FATHER SICK"),
    say("The house is big.", "HOUSE BIG"),
    say("The school is new.", "SCHOOL NEW")
  ] },
  { id: "time-first", level: 4, title: "Time comes first", signs: [
    say("Today is Monday.", "TODAY MONDAY"),
    say("Tomorrow is Sunday.", "TOMORROW SUNDAY"),
    say("It is hot today.", "TODAY HOT"),
    say("It was cold yesterday.", "YESTERDAY COLD", "YESTERDAY already puts it in the past.")
  ] },
  { id: "yes-no", level: 4, title: "Yes or no questions", note: "Keep the order. Raise your eyebrows and hold the last sign.", signs: [
    say("Are you a student?", "YOU STUDENT", "", "up"),
    say("Are you happy?", "YOU HAPPY", "", "up"),
    say("Is she a teacher?", "SHE TEACHER", "", "up")
  ] }
];

const wiki = (label, url) => ({ label, url });

/** What is known about building sentences, for each language, with its source. */
export const GRAMMAR = {
  ASL: { source: wiki("American Sign Language grammar, Wikipedia", "https://en.wikipedia.org/wiki/American_Sign_Language_grammar") },
  ISL: {
    source: wiki("Indo-Pakistani Sign Language, Wikipedia", "https://en.wikipedia.org/wiki/Indo-Pakistani_Sign_Language"),
    rules: [
      rule("The main point comes last", "What you say about someone or something, the verb or the description, goes at the end of the sentence."),
      rule("Time comes first", "Say when it happens at the start. The verb itself does not change for past or future."),
      rule("Question words go last", "BANK WHERE asks where the bank is. SICK WHO asks who is sick."),
      rule("Say it is done at the end", "A sign for \"completed\" after the verb shows that something is over: YESTERDAY FATHER DIE COMPLETED."),
      rule("Keep it short", "One-sign sentences are common. What is already clear is left out.")
    ]
  },
  BSL: {
    source: wiki("British Sign Language, Wikipedia", "https://en.wikipedia.org/wiki/British_Sign_Language#Grammar"),
    rules: [
      rule("Topic, then comment", "Say what you are talking about first. Then say something about it."),
      rule("Thing, who, action", "Outside that pattern the usual order is object, subject, verb. English starts with the subject instead."),
      rule("Noun first", "The thing comes before the words that describe it."),
      rule("Question words go last", "\"What is your name?\" becomes YOUR NAME WHAT.")
    ]
  },
  AUSLAN: {
    source: wiki("Learn Auslan, by the Deaf author Asphyxia", "https://helloasphyxia.wordpress.com/2016/02/29/learn-auslan-asking-questions/"),
    rules: [
      rule("Topic first", "\"I love swimming\" becomes SWIMMING I LOVE."),
      rule("Yes or no questions", "Lean forward, raise your eyebrows and open your eyes wide. \"Are you a teacher?\" is TEACHER YOU."),
      rule("Information questions", "Lean back, lower your eyebrows and narrow your eyes. \"Where do you live?\" is YOU LIVE WHERE."),
      rule("Ask and answer yourself", "In a long story, ask a question and answer it at once. It breaks the story into parts that are easier to follow."),
      rule("Past and future", "The verb never changes. Say YESTERDAY or TOMORROW, or put FINISH or WILL after the verb: SHOP ME GO FINISH."),
      rule("Answer with the verb", "Signers often answer HAVE, FINISH or WANT instead of yes.")
    ]
  },
  JSL: {
    source: wiki("Non-manuals in sign language, Asia-Pacific University Consortium for Sign Linguistics", "https://www.cslds.org/apsl-consortium/sign-linguistics-jp/16-non-manuals-in-sign-language-ii-jp/"),
    rules: [
      rule("Not signed Japanese", "Japanese Sign Language has its own grammar. Putting signs in the order of spoken Japanese gives a different system."),
      rule("Yes or no questions", "The signs and their order stay the same as in a statement. Raise your eyebrows, open your eyes and lower your chin."),
      rule("Question words", "Shake your head in small movements, with your eyebrows either raised or drawn together. The face is required."),
      rule("If", "Raise your eyebrows through the whole \"if\" part, then nod where it ends."),
      rule("Saying no", "Many negative signs go with a headshake."),
      rule("Set the scene", "Put the time or place first with raised eyebrows, then pause: \"two years ago\", then \"I left school\".")
    ]
  },
  LSF: {
    source: wiki("L'ordre des signes, Aix-Marseille Université", "https://lsamu.hypotheses.org/files/2016/07/Lordre-des-signes.-Christel-Bultet.-2016.pdf"),
    rules: [
      rule("Not French word order", "French puts the verb in the middle. French Sign Language tends to put it at the end."),
      rule("Thing, who, action", "Studies found object, subject, verb used most when it is clear who does what, and subject, object, verb when it could be either."),
      rule("Show who does it", "Gaze, pointing and the direction of the movement show who acts on whom."),
      rule("Use the space", "Give each person or place a spot in front of you, then point or move to it.")
    ]
  },
  DGS: {
    source: wiki("Deutsche Gebärdensprache, Wikipedia", "https://de.wikipedia.org/wiki/Deutsche_Geb%C3%A4rdensprache"),
    rules: [
      rule("The verb goes last", "\"Du suchst eine Arbeit\" becomes DU ARBEIT SUCHEN: subject, object, verb."),
      rule("Topic first", "Move what you are talking about to the front and raise your eyebrows on it."),
      rule("Yes or no questions", "The order stays the same. Raise your eyebrows and tilt your head slightly forward for the whole sentence."),
      rule("Repeat the person", "In a yes or no question, a pronoun such as DU is usually signed again at the end."),
      rule("Question words", "They stand at the start or at the end. Draw your eyebrows together for the whole question."),
      rule("Saying no", "Shake your head on the verb.")
    ]
  },
  CSL: {
    source: wiki("Expressing negation in Chinese Sign Language, Yang and Fischer", "https://doi.org/10.1075/SLL.5.2.05YAN"),
    rules: [
      rule("Not signed Chinese", "Signing in the order of spoken Chinese is not the same as natural Chinese Sign Language, which has its own grammar."),
      rule("A handshape for no", "Some negative signs share one handshape: a fist with the little finger raised.")
    ]
  }
};
