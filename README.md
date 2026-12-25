<div align="center">

![SayLess: a tracked hand spells V, O, I, L, A](assets/readme/banner.svg)

**Real-time sign language to text and speech, in your browser.**

[![Live app](https://img.shields.io/badge/live_app-open-0284c7)](https://sayless-jet.vercel.app)
[![License: MIT](https://img.shields.io/badge/license-MIT-0369a1)](LICENSE)
[![Node.js 22+](https://img.shields.io/badge/node.js-22%2B-075985)](https://nodejs.org)
[![8 language packs](https://img.shields.io/badge/language_packs-8-38bdf8)](#language-packs)

[Quick start](#quick-start) · [Language packs](#language-packs) · [Train a sign](#train-and-share-a-pack) · [How it works](#how-it-works) · [Deploy](#deploy-to-vercel)

</div>

SayLess watches your hands through an ordinary webcam, turns what you sign into a sentence, and reads it aloud. It covers eight sign languages, and you can teach it more signs, or a whole new language, without writing code. Tracking, recording and training all happen on your own device.

![The page scrolling from its opening scene](assets/readme/page.webp)

<details>
<summary><b>Contents</b></summary>

- [Features](#features)
- [Quick start](#quick-start)
- [Using the Studio](#using-the-studio)
- [Learn to sign](#learn-to-sign)
- [Speak in sign](#speak-in-sign)
- [Watch a word spelled](#watch-a-word-spelled)
- [Language packs](#language-packs)
- [The ASL alphabet](#the-asl-alphabet)
- [Alphabets of the other languages](#alphabets-of-the-other-languages)
- [Ready-made words](#ready-made-words)
- [Train and share a pack](#train-and-share-a-pack)
- [How it works](#how-it-works)
- [Privacy](#privacy)
- [Deploy to Vercel](#deploy-to-vercel)
- [Settings](#settings) and [API](#api)
- [Project layout](#project-layout) and [development](#development)
- [Troubleshooting](#troubleshooting)
- [Contributing](#contributing)
- [Credits and license](#credits-and-license)

</details>

## Features

| | |
| --- | --- |
| **Letters and handshapes** | The full ASL, Indian and German alphabets, nearly all of the British one, and part of the French, Japanese and Chinese ones are read as soon as the webcam opens. |
| **Ready-made words** | 107 words in ASL and 53 in ISL work with no recording. |
| **Lessons on the webcam page** | The Studio's **Learn to Sign** tab leads from the first letter to whole sentences and conversations, and the camera checks each sign. |
| **Say your own sentence** | Type anything on the Speak page, watch it signed, then sign it back one sign at a time and in one go. |
| **Tips while you sign** | SayLess says what to change: more light, further back, higher, a bigger movement, or the other hand too. |
| **A Learn page** | Alphabets and words in all eight languages, with pictures, sources and a quiz. |
| **A signer that spells** | Type any word on the main page, and a 3D person fingerspells it and explains each letter. |
| **Your own signs** | Record a moving sign a few times and train a small network on it in the browser. |
| **Either hand, or both** | Sign with your left hand, your right hand or both. Two-handed letters, as in the British and Indian alphabets, are read too. |
| **Text above your hand** | The letter or word being read is written above the hand that signs it, and turns green when it is added. |
| **Whole sentences** | `ME STORE GO YESTERDAY` becomes "I went to the store yesterday." Lower your hands to finish a sentence and start the next. |
| **A window of its own** | The webcam Studio fills a separate window, with a full screen button. |
| **Speech** | The sentence is read aloud in the pack's language, using your browser's voices. |
| **Faces and posture** | Optional tracking notices raised brows for questions and head shakes for negation. |
| **Portable packs** | Export a language with its recordings and trained model as one JSON file. |

![A lesson in the Studio: the signs BATHROOM and WHERE are checked one by one, then in one go](assets/readme/studio-lesson.webp)

<sub>The hand movements here are from people whose recordings were kept out of the training, played through the app in place of a webcam.</sub>

![The Studio reading handshapes from its simulated hand](assets/readme/studio.webp)

<sub>Recorded with the built-in simulated hand, which goes through the same recognition as a webcam. To try it, press <b>Use a simulated hand</b>.</sub>

> [!IMPORTANT]
> Only the [ready-made words](#ready-made-words) below work without recordings, and they miss some signs and sometimes react to signs they do not know. To read any other moving sign in free signing, record it first. Lessons can check more signs, because there the camera knows which one to expect. Some letters of every alphabet are missed, and [French, Japanese and Chinese](#alphabets-of-the-other-languages) are only partly covered. This is not a certified interpreter. Please don't rely on SayLess for medical, legal or emergency communication.

## Quick start

You need [Node.js 22 or newer](https://nodejs.org) and a current Chrome, Edge, Firefox or Safari.

**1. Install**

```bash
git clone https://github.com/Vedantsg23/SayLess.git
cd SayLess/backend
npm install
```

**2. Start**

```bash
npm start
```

Open **http://localhost:3001** and press **Start webcam**. Browsers allow webcams only on `localhost` or HTTPS, so opening `index.html` as a file will not work.

Sentences work without any key. To have Gemini word them more freely, copy `backend/.env.example` to `backend/.env`, add a key from [Google AI Studio](https://aistudio.google.com/apikey) as `GOOGLE_API_KEY`, and restart. `.env` is ignored by git.

## Using the Studio

The main page introduces the project. **Start webcam** opens the Studio, a full-size page in its own window with the camera on one side and every tool on the other. On a phone it opens in the same tab. **Full screen** hides the rest of the browser, and `studio.html` can be bookmarked.

1. Choose a sign language, then allow access to your webcam.
2. Hold a letter until the ring closes, or make a word at a normal pace. It appears above your hand, and then under **Your sentence**.
3. Sign the next word. When you lower your hands for two seconds, the sentence ends and the next sign starts a new one.
4. Press **Space** to end a fingerspelled word. **Backspace** and **Clear All** fix mistakes.
5. Press **Speak** to hear the sentence, tick **Speak each sentence when I lower my hands** to have it done for you, or **Copy Text** to use it elsewhere.

| Mode | What it reads |
| --- | --- |
| **Static** | Held letters and handshapes only |
| **Dynamic LSTM** | Moving signs only |
| **Auto Hybrid** | Both, switching when your hand starts or stops moving |

Raise **Confidence needed** if you see wrong signs, or lower it if signs are missed.

### Learn with the webcam on

Press **Learn to sign** on the start screen, or open the **Learn to Sign** tab. Choose alphabet, words, phrases, sentences or conversations. The figure shows the sign, and its name stands over your picture.

- **One sign at a time.** The right sign counts by itself, its meaning appears, and the next one is asked for.
- **Then in one go.** After the last sign, press **Sign it all in one go** and say the whole sentence without stopping.
- **Never stuck.** **Next word** moves on when the camera does not agree with you.

The tab follows the chosen language.

## Learn to sign

![Two drawn signers show HELLO in American and THANK YOU in Indian Sign Language](assets/readme/learn.webp)

**Learn** at the top of every page opens `learn.html`. The path runs from the alphabet to words, phrases, sentences and whole conversations. Each sign shows its name and meaning while it is made. Slow it down or mirror it, then copy it in front of your webcam. For a sentence, the webcam goes through it one sign or letter at a time, writes down what you have signed, and then asks for all of it in one go. Quizzes ask for the meaning, or for the right order of the signs. In ASL the camera checks the whole alphabet, including J and Z, which you draw in the air. Progress is kept in your browser.

| Pack | What is taught | Shown as |
| --- | --- | --- |
| **ASL** | Alphabet, numbers 0 to 10, 269 words, 76 phrases and sentences, 5 conversations | Pictures, and drawn signers |
| **ISL** | Alphabet, 177 words, 19 phrases and sentences | Pictures, and drawn signers |
| **BSL** | Alphabet, numbers 1 to 19, THANK YOU | Pictures and video |
| **Auslan** | Alphabet | Pictures |
| **JSL** | 46 kana and 17 words | Pictures, animations and text |
| **LSF** | Alphabet and 40 words | Pictures and video |
| **DGS** | Alphabet with Ä, Ö, Ü and SCH | Pictures |
| **CSL** | Alphabet with ZH, CH, SH, NG, Ê and Ü | Text from the official standard |

Every language also has a short lesson on how its sentences work, with its source. The drawn signers follow recorded movements of real people, except for six ASL signs that were drawn from a written description and say so. Signs with no reliable, reusable source are left out, and the page says which. The webcam checks every ASL and ISL sign in the lessons, though not all equally well. [How well the check works](#how-well-the-check-works) has the numbers. In the other languages it checks the [letters](#alphabets-of-the-other-languages) it can read, and you compare yourself with the example for the rest. A few minutes with a Deaf teacher will correct things this page cannot see.

### How well the check works

In a lesson the camera knows which sign to expect, so it can be more forgiving than in free signing. Measured on people the network never saw, one attempt each:

| Signs | Right sign accepted | Another sign accepted |
| --- | --- | --- |
| ASL ready-made words, and others the network met in training | 95% | about 1% |
| The same with a camera at 6 pictures a second | 87% | about 1% |
| Other ASL signs with a recorded example from a camera | 85% | 2% |
| ISL ready-made words | 92% | 3% |
| Other ISL signs | about 65% | 8% |
| 67 ASL signs whose example is a drawing or comes from motion capture | about 28% | not reliable |

**You can take your time.** A sign made slowly counts, and so does a sign with little movement, such as I, when you hold it still for a moment. For that, `likeness.js` compares your hand with the figure point by point. A sign that has to move still needs its movement.

For the last two rows SayLess says that it is not sure and lets you decide. The check looks at your hands and where they are, not at your face, so raised eyebrows are up to you.

To add moving signs, see `tools/lesson-motion.py`, then list them in `signs.js`. Words are arranged in `lessons.js`, and sentences and grammar in `sentences.js`.

## Speak in sign

![The drawn signer asks "Do you want coffee?" and says "I am learning to sign", with each sign named as it is made](assets/readme/speak.webp)

**Speak** opens `speak.html`. Type a sentence, or say it where the browser can write down speech, and the drawn signer signs it in ASL or ISL. Each sign lights up with its meaning, and short notes explain the order: time first, question words last, the headshake for "not", the raised eyebrows for a yes or no question. Names and words with no recorded sign are spelled in ASL. In ISL they are marked as missing.

![The sentence is signed back to the webcam, sign by sign and then in one go](assets/readme/speak-practice.webp)

Then it is your turn. Press **Start webcam** and sign the sentence back. The camera checks each sign or letter, marks it green, and tells you what to change if it does not match. After that, sign it all in one go. **Say it aloud** speaks the finished sentence.

`gloss-writer.js` holds the rules, and they run on your device. They cover simple English sentences. This is practice, not a professional translation, so ask a qualified interpreter when it matters.

## Watch a word spelled

![The 3D signer spells JAZZ and explains each letter](assets/readme/spell.webp)

Under **Watch It Spelled** on the main page, type a name of up to 12 letters. The 3D signer spells it in the American alphabet, draws J and Z in the air, slides double letters aside, and shows how to make each letter. Press a letter to jump to it, or **Slow** to follow along.

Most handshapes, and the movements of J and Z, come from public domain recordings of real hands. A, S and T are modelled by hand. A test checks that SayLess reads every one of them as the right letter. `npm run letter-poses` rebuilds them.

## Language packs

![Handshapes read without training](assets/readme/handshapes.svg)

These are read without training. Open palm works too, and the exact set depends on the language.

| Pack | Hands | Voices | Built-in handshapes |
| --- | --- | --- | --- |
| **ASL** American | One | `en-US` | [All 26 letters](#the-asl-alphabet), I LOVE YOU |
| **ISL** Indian | One and two | `en-IN`, `hi-IN` | [All 26 letters](#alphabets-of-the-other-languages), numbers 3 to 9, NAMASTE |
| **BSL** British | Two | `en-GB` | [25 letters](#alphabets-of-the-other-languages), all but J |
| **Auslan** Australian | Two | `en-AU` | The same 25 letters |
| **JSL** Japanese | One | `ja-JP` | [21 kana](#alphabets-of-the-other-languages) |
| **LSF** French | One | `fr-FR` | [19 letters](#alphabets-of-the-other-languages) |
| **DGS** German | One | `de-DE` | [All 26 letters and SCH](#alphabets-of-the-other-languages) |
| **CSL** Chinese | One or two | `zh-CN` | [18 letters](#alphabets-of-the-other-languages) |

Most packs also read open palm and thumbs up. Where those shapes are a letter or number, such as 5 in ISL, they are read as that. To add another language, press **+ Add Language** under **Manage Languages**.

## The ASL alphabet

All 26 letters are read as soon as the webcam starts. Hold 24 of them still for a moment. **J** and **Z** are drawn in the air: hook your little finger for J, and draw a zigzag with your index finger for Z.

| Read as | Letters | On people the network never saw |
| --- | --- | --- |
| Dependable | A B C F H I K L N O T V W Y | 80% to 100% added correctly |
| Often needs a second try | D E M P Q R S U X | 58% to 76% |
| Weak | G | 43% |
| Drawn | J Z | 157 of 157 film clips, each read once |

The still letters were measured on three sets of hands. Each set was left out of the training for its own test, and the version in the app has since learned from all of them. "Right" means added correctly at the default 80% threshold. Letters that are neither right nor wrong were not added.

| Hands | Right | Wrong letter | Weakest |
| --- | --- | --- | --- |
| 1,874 from users of [ASL Now!](https://asl-now.vercel.app), who are often learners. The table above uses these. | 81% | 5% | G X M E |
| 2,400 photos of two people from ASL-HG, with clear handshapes | 97% | 1% | N |
| 691 photos of one person at unusual angles | 81% | 2% | N T M X |

- **Hold an unsure letter longer.** A letter that matches at least 60% is added after two seconds instead of 0.8. For the ASL Now! hands that raises the right letters from 81% to at most 85%, and the wrong ones from 5% to 7%. G gains most, from 43% to 56%. Raise **Confidence needed** if you get letters you did not sign.
- **G and N:** point your index finger sideways for G. Most missed G hands pointed up. N depends on the person: in tests that left out two of the ASL-HG signers at a time, 75% to 85% were read overall.
- **Look-alikes:** M and T, X and D, and R and U are the usual mix-ups. Face your palm to the camera. For M cover the thumb with three fingers, for X bend the index finger into a clear hook, and for R cross the fingers fully.
- **J and Z** were tested on SigNN films kept out of the training. Quick fingerspelling by fluent signers is often too fast for them. Of 383 clips of ordinary words, 8 wrongly added a J or Z.
- **A letter that keeps failing** can be taught: choose it under **Train Language Pack** and press **Capture held pose**. Your own poses win.

To rebuild the networks, see `tools/train-letters.py`.

## Alphabets of the other languages

Hold each letter still for a moment. For a two-handed letter, bring both hands into view first and then together, so the tracker finds them both.

| Language | Reads | Right | Wrong letter | Measured on people the network never saw |
| --- | --- | --- | --- | --- |
| **ISL** | A to Z, 3 to 9 | 93% | 1% | 700 photos of four people |
| | two-handed letters only | 86% | 4% | 4,601 webcam frames from another collection |
| **DGS** | A to Z and SCH | 89% | 3% | 5,171 photos of four people |
| **BSL**, **Auslan** | A to Z without J | 66% | 6% | 86 photos of five people |
| **LSF** | A B C D E I K L M N O R S U V W Y, and J and Z drawn in the air | not measured | | |
| **JSL** | あいうえお か け さ た な に ぬ ひ ま む め や ら る れ わ | not measured | | |
| **CSL** | A B C D G H I J K L M N O R V W X Y | not measured | | |

"Right" means added correctly at the default 80% threshold. The rest were not added. Only hands that the tracker found were counted.

- **Show both hands apart, then join them.** When two hands appear already touching, the tracker found both in only about 6 of 10 tests, and the hand it sees may then be read as a letter of its own, such as O for B.
- **Ordinary signing rarely adds letters.** In 1,258 clips of Indian words, five numbers were added by mistake.
- **ISL:** X, Y, R and Q are the weakest. The numbers 1, 2 and 0 look like I, V and O, and are read as those letters. The vowels are also read when you touch the fingertips of an open hand. Letters differ between regions of India.
- **BSL and Auslan are an early version.** Few openly licensed photos of them exist. K, P and X are sometimes read as another letter, and L, R and Q are often missed.
- **DGS:** R, U and O were often missed for some people. J and Z are read with the ASL movements, and were not tested on German signers. Ä, Ö and Ü are not read.
- **LSF, JSL and CSL have no openly licensed recordings that we could find.** Their letters use the hands of German and Indian signers for handshapes that the languages share. That works for the letters listed, and leaves out the rest. If you sign one of these languages, please tell us what is wrong.

To rebuild the networks, see `tools/train-alphabets.py`.

## Ready-made words

### ASL: 107 words

| How often it is read | Words |
| --- | --- |
| 9 in 10 or better | APPLE, BABY, BATHROOM, BECAUSE, BETTER\*, BROWN\*, BYE, CAT, CHOCOLATE, COFFEE, DAD, DEAF\*, DOCTOR, FIRST, GIRL, GRANDPA, HAPPY, HELLO, HOME, HOW, HUNGRY, HURRY, HURT, LIVE\*, MANY, MILK, NAME\*, NEED, NEW, NICE, NIGHT, NO, ORANGE\*, OUTSIDE, PHONE, PLEASE, READ, SAD, SHIRT\*, TEACHER, THANK YOU, THIRSTY, TIRED, WAIT, WAKE\*, WANT, WASH, WE, WHO, WORK, YESTERDAY |
| 7 to 9 in 10 | CAN, CAR, COLD, COMPUTER\*, CRY, DIRTY, DRINK, EAT, FIND, FINISH, FORGET\*, FRIEND, HAVE, HELP, LIKE, LOUD\*, LOVE, MAN, ME/MY, MOM, MORE, MORNING, NOTHING\*, NOW, PLAY, PRETTY\*, SEE, SISTER, SIT, SLEEP, STOP, STORE, STORY, TOMORROW, TOOTHBRUSH\*, WATER, WHAT, WHEN, WHERE, YES, YOU\* |
| Half to 7 in 10 | BAD, BOOK, BROTHER, CHILD, FAST, HE/SHE, LEARN\*, NOT, OLD, SICK, SMILE\*, SUN, WHY |
| Less than half | GO |
| Not tested on real recordings | SORRY |

Measured at the default 80% threshold on 1,434 PopSign clips from ten people the network never saw: **87% were read correctly, 3% were read as another word**, and the rest were not read. Each word has at most 16 of these clips, so take the groups as a guide. Words marked \* have almost no clips there, and were measured on 15 to 20 clips from the other two sources below.

- **SORRY is a best guess.** No recording of it with an open licence was found, so it was taught from the movement of PLEASE made with a fist. It has not been tested on real recordings. If it is missed, record it under **Train Language Pack**.
- **YOU, NAME, LEARN, DEAF, LIVE, FORGET, COMPUTER and NOTHING** come from a set by only four people. They were tested on recordings kept out of the training, but by the same people, so expect somewhat less from a new signer.
- **Webcam clips are harder.** On that set, filmed with a webcam and both hands in view, 76% were read correctly and 4% as another word. WHAT, ME/MY, MOM, NICE and TEACHER were read less than half the time there, and NICE was often read as THANK YOU.
- **Either hand works.** With both hands making the sign, 80% were read. With the other hand resting in view, 81%.
- **Whole sentences are harder.** In 445 runs of three signs, 89% of the signs were read, one wrong word was added in every eight runs, and 67% came out exactly right.
- **A slow camera costs signs.** Webcams slow down in dim light. At 7 pictures a second, 33 of 45 signs were read in the Studio. Turn on a light in front of you if the FPS shown is below 15.
- **Slow signs** are read from the last two seconds at double speed. On the Live tab a word still needs its movement: a hand held still is read as a letter.
- **It still guesses at some signs it does not know.** 24% of clips of other signs were read as one of these words, and 39% for signs it never met in training. Keep to the words above, or record your own.
- **Left out because they were mixed up:** GOOD with THANK YOU, SCHOOL with PLAY, and TIME with NEED.

### ISL: 53 words

| Recognized | Words |
| --- | --- |
| **90% or more** | COLD, HOW ARE YOU, MOTHER, PARK, PLANE, SCHOOL, SICK, WINDOW |
| **70% to 90%** | ALRIGHT, BICYCLE, BUS, CITY, DOOR, FAST, FATHER, HOT, HOUSE, LIBRARY, MAN, RESTAURANT, SAD, TEACHER, TEMPLE, YEAR, YESTERDAY |
| **50% to 70%** | BABY, BAD, BANK, BROTHER, FAMILY, HAPPY, HELLO, HE/SHE, HUSBAND, INDIA, ME/MY, MONTH, NEW, THANK YOU, THEY, TIME, TRAIN, WEEK, WIFE, YOUNG |
| **Under 50%** | CAR, DOCTOR, IT, MARKET, OLD, SLOW, WOMAN, YOU |

**ISL is an early version.** Both hands are read. In tests on 1,018 clips, each time with about two people left out of training, 67% of signs were read right and 14% were read as a wrong word. About 27% of signs outside the list were also read as a word. Runs of three words came out fully right 22% to 39% of the time.

Expect a little less than this. The words were chosen with the same tests, and signers were told apart by recording order because the source does not name them. The shipped network was trained on everyone. Its source has only about 20 clips a word, and signs differ between regions of India. The most common mix-ups are CAR with BUS, HE/SHE with THEY, THANK YOU with HAPPY, DOCTOR with SLOW, and ME with YOU.

Your own recordings are used alongside these words, and win when a sign matches both. To improve a ready-made word, record it under **Train Language Pack** and train.

Words left out: GOOD MORNING, GOOD AFTERNOON, GOOD EVENING and GOOD NIGHT in ISL were often confused with each other. So were HOSPITAL, TODAY, FRIEND, SISTER and STUDENT, or they had too few clips. No recordings with a suitable licence were found for WATER, HELP, YES and NO in ISL. I LOVE YOU and NAMASTE work as held poses.

To rebuild the networks, see `tools/extract-hands.py`, `tools/open-hands.py`, `tools/train-motion.py` and `tools/train-words.js`.

## Train and share a pack

![Record clips, train in the browser, share one file](assets/readme/training.svg)

1. In the Studio, choose a language and press **Start webcam**. For a language that is not listed, use **Manage Languages**, then **+ Add Language**.
2. Open **Train Language Pack** and pick a word, or type a new one.
3. Press **Record motion** and make the sign after the countdown. Each clip lasts one second. Record **10 to 15 clips** of each sign, varying your position and speed a little.
4. Repeat for every word you want. For a still handshape, press **Capture held pose** instead. It needs no training.
5. Press **Train LSTM Model** and keep the tab open. The model is saved in your browser.
6. Go back to **Live Recognition** and sign.
7. In **Manage Languages**, press **Export JSON** to save the pack as one JSON file. Anyone can load it with **Import JSON**, model included.

An exported pack contains hand positions, not video. If face and posture tracking was on, it also holds a few face and shoulder measurements.

Tips: face the light, keep your shoulders in view, and add clips from more people if others will use the pack.

## How it works

![Webcam, MediaPipe, features, classifier, gloss, voice](assets/readme/pipeline.svg)

1. **Track.** MediaPipe finds 21 points on each hand in every webcam frame.
2. **Normalize.** Points are measured from the wrist and scaled to the hand, so distance from the camera does not matter. Speed is added, and frames are resampled to a steady 30 a second.
3. **Classify.** A still hand goes to the handshape classifier: a small network for ASL letters, rules for the other languages, and nearest neighbours for poses you record. J and Z are read from the path of the hand. A moving hand goes to the word networks, which look at the last 30 frames.
4. **Decide.** Five predictions are averaged, and a sign must pass the confidence threshold. Letters must be held for 800 ms, or two seconds when the match is up to 20 points below the threshold, and the same word is added again only after its sign has ended.
5. **Speak.** The signs are rewritten as a sentence and read aloud. Without a key, grammar rules in the browser put English words in order, and add tense, articles and question marks. Other languages list the words.

![A waving hand fills the 30 frame window and is read as HELLO](assets/readme/motion.svg)

```mermaid
flowchart LR
  cam[Webcam] --> mp[MediaPipe]
  mp --> f[Position and speed]
  f -->|still hand| s[Rules and KNN]
  f -->|moving hand| l[Ready-made and trained LSTM]
  s --> g[Gloss]
  l --> g
  g -->|offline| r[Grammar rules]
  g -->|with a key| ai[Express proxy and Gemini]
  r --> v[Text and speech]
  ai --> v
```

The network is an LSTM of 64 units, an LSTM of 32, a dense layer of 32 and a softmax, trained with Adam at 0.001. It also learns a "no sign" class, so a resting hand is not forced into a word. The ready-made ASL words use a different one, which looks for short movements with three layers of 192 filters. It also learned about 330 other signs, so that it can ignore them. It follows whichever hand moves most, turns a left hand into a right one, and also sees where that hand is next to the face, because MOM and DAD differ only in that.

## Privacy

| Data | Where it goes |
| --- | --- |
| Webcam video | Stays in your browser. It is never uploaded or saved. |
| Recordings and trained models | Your browser's storage, until you export or delete them. |
| Recognized words | Sent to Google through your server only if a Gemini key is set. |
| Speech | Handled by your browser. Some browsers use online voices. |

The page downloads its libraries, tracking models and fonts from public CDNs. Lesson pictures and clips come from Wikimedia Commons, and the talk on the Learn page loads from YouTube only when you press play.

## Deploy to Vercel

The repository is ready to import at [vercel.com/new](https://vercel.com/new) with no settings to change. The page is served as static files, and `api/index.js` runs the sentence service. For natural sentences, add `GOOGLE_API_KEY` under the project's environment variables and redeploy.

## Settings

All are optional, and go in `backend/.env` or your host's environment variables.

| Name | Default | Meaning |
| --- | --- | --- |
| `GOOGLE_API_KEY` | empty | Turns on natural sentences |
| `GEMINI_MODEL` | `gemini-3.5-flash-lite` | Model used to rewrite gloss |
| `PORT` | `3001` | Local port |
| `ALLOWED_ORIGINS` | `localhost:3000` | Other sites allowed to call the API |
| `RATE_LIMIT` | `30` | Requests a minute from one address |
| `TRUST_PROXY` | `0` (`1` on Vercel) | Reverse proxies in front of the server |

## API

`POST /api/translate-gloss` turns gloss into a sentence. The prompt stays on the server.

```bash
curl -X POST http://localhost:3001/api/translate-gloss \
  -H "Content-Type: application/json" \
  -d '{"gloss":"ME STORE GO YESTERDAY","cue":"neutral","sourceSignLang":"ASL","targetLocale":"en-US"}'
```

```json
{ "sentence": "I went to the store yesterday." }
```

`cue` is `neutral`, `question` or `negation`. Gloss can be up to 300 characters. Without a key the route answers `503`, and the app uses its offline rules. `GET /api/health` reports whether a key is set.

## Project layout

```text
SayLess/
├── index.html, style.css     The main page
├── studio.html, studio.css   The full-size webcam page
├── learn.html, learn.css     The lessons page
├── learn.js, lessons.js      Practice and quiz, and what is taught
├── sentences.js              Phrases, conversations and grammar
├── signs.js                  The recorded signs, their meaning and credits
├── speak.html, speak.js      Type a sentence and watch it signed
├── practice.js, checker.js   Asks for a sign, checks it and says what to change
├── likeness.js               Compares your hand with the figure, for held and slow signs
├── mirror.js, progress.js    The practice webcam, and which signs are learned
├── studio-lessons.js         The Learn to Sign tab of the Studio
├── gloss-writer.js           English to sign order
├── lesson-player.js          The drawn signer in the lessons
├── 404.html                  Shown for addresses that do not exist
├── landing.js, signer.js     Scroll scenes and the 3D signer
├── spelling.js               Spells a word with the 3D signer
├── studio-window.js          Opens the Studio in its own window
├── app.js                    What runs the Studio
├── vision.js, overlay.js     Webcam tracking and drawing
├── features.js               Hand points to model inputs
├── static-classifier.js      Handshape rules and your own poses
├── letter-model.js           The trained one-handed alphabets
├── two-hand-model.js         The Indian and British alphabets, made with both hands
├── letter-motion.js          J and Z, drawn in the air
├── word-input.js             The hands and their place next to the face
├── lstm-model.js             Moving signs: training and prediction
├── decoder.js                Smoothing, holds and pauses
├── gloss-translator.js       Signs to sentences, online or offline
├── sentence-rules.js         English grammar rules for the offline sentences
├── language-packs.js         The eight packs
├── storage.js                Saving, import and export
├── hand-model.js             The 3D hand behind the demos and artwork
├── sim-source.js             The simulated signer
├── assets/                   Pictures, README art, sign movements and ready-made models
├── api/                      The sentence service on Vercel
├── backend/                  The sentence service, run locally
├── tools/                    Model training and README art
└── tests/                    Unit tests
```

## Development

There is no build step. Edit a file and reload.

```bash
npm test                    # recognizer tests, from the root folder
cd backend && npm test      # API tests, after npm install
```

`npm run letter-poses` rebuilds the 3D signer's alphabet, and `npm run readme-art` redraws the animated diagrams in this README.

## Troubleshooting

| Problem | Try this |
| --- | --- |
| The webcam does not start | Press **Start webcam** again. Use `localhost` or HTTPS, allow the camera in your browser, and close other apps that use it. |
| Hands are lost or jumpy | Face the light, and keep your whole hand and shoulders in view. |
| Signs are missed | Look at the FPS shown in the Studio. Below 15, turn on a light in front of you and close other programs. Keep your face and both hands in the picture. |
| J and Z are missed | Check the FPS shown in the Studio. Below 10, turn on hardware acceleration in your browser settings or close other tabs. |
| The wrong sign appears | Raise **Confidence needed**, or record more clips of both signs and train again. |
| A word is never recognized | Check that it is ready-made or trained. Record 10 to 15 clips, with some variety. |
| No voice, or the wrong one | Install a voice for that language in your system settings. |
| Sentences stay literal | Set `GOOGLE_API_KEY` and restart. The offline rules cover simple English sentences, and other languages only list the words. |

## Contributing

Corrections from Deaf signers and native users of any sign language are especially welcome. [Open an issue](https://github.com/Vedantsg23/SayLess/issues), or send an exported pack that you are happy to share publicly.

## Credits and license

Hand tracking by [MediaPipe](https://ai.google.dev/edge/mediapipe), training by [TensorFlow.js](https://www.tensorflow.org/js), 3D by [three.js](https://threejs.org). The page's layout and motion take inspiration from Hyperiux's Emma Parker template, with its own code, artwork and copy.

The ready-made words were trained on hand positions taken from four datasets, all licensed under [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). No video from them is included.

- **ASL:** [PopSign ASL v2.1](https://signdata.cc.gatech.edu), by Thad Starner, Rohit Sridhar, Matthew So, Gururaj Deshpande and colleagues at the Georgia Institute of Technology and the Deaf Professional Arts Network.
- **ASL:** [ASL Signs](https://www.kaggle.com/competitions/asl-signs), the hand positions of PopSign ASL v1.0 by the same group, in the [copy sorted by person](https://www.kaggle.com/datasets/bracu23101281/gislr-stratified).
- **ASL:** [SignMatic ASL Keypoint Dataset](https://www.kaggle.com/datasets/joesarkis/signmatic-asl-keypoint-dataset-50-words-and-idle) by Joe Elie Sarkis and Ali Mohamad Yaghi.
- **ISL:** [INCLUDE](https://zenodo.org/records/4010759), by Sridhar et al., AI4Bharat, ACM Multimedia 2020. This network also started from an earlier ASL one.

The ASL alphabet was trained on hand positions from these sources. No pictures or video are included.

- [FSboard](https://www.kaggle.com/datasets/googleai/fsboard) by Google, fingerspelling by Deaf signers, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Letters were located in the phrases automatically.
- [ASL-HG](https://doi.org/10.17632/j4y5w2c8w9.1) by Md. Famidul Islam Pranto, Md. Rifatul Islam, Md. Ali Akbor, Nabonita Ghosh, Md. Rahatun Alam, Sudipto Chaki and Md Masudul Islam, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), in the [copy sorted by person](https://huggingface.co/datasets/juanjodurillo/asl-hg). Hand positions were taken from 12,925 of its photos.
- [ASL Now!](https://huggingface.co/datasets/sid220/asl-now-fingerspelling), MIT.
- [American Sign Language Letters](https://universe.roboflow.com/david-lee-d0rhs/american-sign-language-letters) by David Lee, public domain, and [ASL Alphabet Test](https://www.kaggle.com/datasets/danrasband/asl-alphabet-test) by Dan Rasband, CC0.
- [SigNN Video Data](https://www.kaggle.com/datasets/signnteam/asl-sign-language-alphabet-videos-j-z) for J and Z, CC0, with PopSign ASL as examples of other movements.

The other alphabets were trained on hand positions from these sources. No pictures or video are included.

- **ISL**, and the letters that BSL shares with it: [ISL - Dataset of Alphabets and Numbers](https://www.kaggle.com/datasets/biswajit002/isl-dataset-of-alphabets-and-numbers) by Phinix-BI, MIT; [Indian Sign Language Dataset](https://www.kaggle.com/datasets/soumyakushwaha/indian-sign-language-dataset) by Soumya Kushwaha and [Indian Sign Language alphabet dataset](https://www.kaggle.com/datasets/priyavshah/indian-sign-language-alphabet-dataset-az) by Priyavshah, CC0; [NITJ-ISLC-CB](https://zenodo.org/records/21713512) by Nimratveer Bahia, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). INCLUDE supplied examples of hands that show no letter.
- **BSL:** [BSL-Fingerspelling-Dataset](https://www.kaggle.com/datasets/alifsathar/bsl-fingerspelling-dataset) by Alif Sathar, Apache 2.0.
- **DGS, LSF, JSL and CSL:** [Complete Manual Alphabet for German Sign Language](https://www.kaggle.com/datasets/schauerstoff/complete-manual-alphabet-for-german-sign-language) by schauerstoff, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), and [German Sign Language Alphabet](https://www.kaggle.com/datasets/moritzkronberger/german-sign-language) by Moritz Kronberger, CC0. These four model files are shared under CC BY-SA 4.0.
- **Used only to test ISL:** [Multimodal Indian Sign Language Dataset](https://www.kaggle.com/datasets/sarthakhambir/multimodal-indian-sign-language-dataset) by Sarthak Hambir and [Indian Sign Language Hand Landmarks](https://www.kaggle.com/datasets/eraakash/indian-sign-language-hand-landmarks-dataset) by eraakash, both CC BY-SA 4.0.

Lesson pictures and clips are credited beside each sign and stay under their own licenses. The drawn signers follow hand and arm positions from these sources. Again, no video is included.

- [PopSign ASL v1.0 and v2.1](https://signdata.cc.gatech.edu), CC BY 4.0, as above.
- [SignMatic ASL Keypoint Dataset](https://github.com/joeElieSarkis/signmatic-asl-realtime-recognition) by Joe Elie Sarkis and Ali Mohamad Yaghi, CC BY 4.0.
- [Sign Language Mocap Archive](https://doi.org/10.5281/zenodo.24378054) by Studio Galt, CC0. Its signer is hearing.
- [INCLUDE](https://zenodo.org/records/4010759), CC BY 4.0, as above.

The Indian alphabet pictures come from the [Multimodal Indian Sign Language Dataset](https://www.kaggle.com/datasets/sarthakhambir/multimodal-indian-sign-language-dataset) by Sarthak Hambir, [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/), resized.

The code is under the [MIT](LICENSE) license, and the model files under the licenses named above.
