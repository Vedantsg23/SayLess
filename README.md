![SayLess: a tracked hand spells V, O, I, L, A](assets/readme/banner.svg)

SayLess reads sign language through your webcam and turns it into text and speech. It starts with eight sign languages, and you can teach it more signs, or a whole new language, in the browser.

**[Open the live app](https://sayless-jet.vercel.app)** · [Run it yourself](#run-it-yourself) · [Train and share a pack](#train-and-share-a-pack)

![The page scrolling from its opening scene](assets/readme/page.webp)

## What it does

- **Letters from the first minute.** Held handshapes and fingerspelling are read as soon as the webcam opens.
- **Words you teach it.** Record a moving sign a few times, train, and a small LSTM learns it on your device.
- **Eight language packs.** ASL, ISL, BSL, Auslan, JSL, LSF, DGS and CSL, each with its own signs, recordings and model.
- **Sentences, not word lists.** `ME STORE GO YESTERDAY` becomes "I went to the store yesterday."
- **A voice.** Your browser reads the sentence aloud in the pack's language.
- **Faces too.** Optional face and posture tracking spots questions and negation.

![The studio reading handshapes from its simulated hand](assets/readme/studio.webp)

<sub>Recorded with the built-in simulated hand, which goes through the same recognition as a webcam.</sub>

> [!IMPORTANT]
> The packs contain **no pre-trained words**. Letters and handshapes work straight away, but words such as HELLO need your own recordings first. The built-in shapes cover part of each alphabet, and they are simple rules, not a certified interpreter. Please don't rely on SayLess for medical, legal or emergency communication.

## How it works

![Webcam, MediaPipe, features, classifier, gloss, voice](assets/readme/pipeline.svg)

1. MediaPipe finds 21 points on each hand in every webcam frame.
2. Points are measured from the wrist and scaled to the hand, so distance from the camera does not matter. Speed is added, and frames are resampled to a steady 30 a second.
3. A still hand goes to the handshape classifier (rules plus nearest neighbours). A moving hand goes to the LSTM, which looks at the last 30 frames. **Auto Hybrid** switches between them.
4. Five predictions are averaged, and a sign must pass the confidence threshold and be held for 800 ms. A 1.5 second pause prevents repeats.
5. The gloss is tidied and, if you add a Gemini key, rewritten as a natural sentence. Without one, simple offline rules are used.

The webcam picture never leaves your browser. If a Gemini key is set, only the recognized words are sent to Google.

## Run it yourself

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

To get natural sentences, copy `backend/.env.example` to `backend/.env`, add a key from [Google AI Studio](https://aistudio.google.com/apikey) as `GOOGLE_API_KEY`, and restart. `.env` is ignored by git.

## Train and share a pack

1. In the Studio, choose a language and press **Start webcam**. For a language that is not listed, use **Manage Languages**, then **+ Add Language**.
2. Open **Train Language Pack** and pick a word, or type a new one.
3. Press **Record motion** and make the sign after the countdown. Each clip lasts one second. Record **10 to 15 clips** of each sign, varying your position and speed a little.
4. Repeat for every word you want. For a still handshape, press **Capture held pose** instead. It needs no training.
5. Press **Train LSTM Model** and keep the tab open. The model is saved in your browser.
6. Go back to **Live Recognition** and sign.
7. In **Manage Languages**, press **Export JSON** to save the pack as one JSON file. Anyone can load it with **Import JSON**, model included.

An exported pack contains hand positions, not video. If face and posture tracking was on, it also holds a few face and shoulder measurements.

Tips: face the light, keep your shoulders in view, and add clips from more people if others will use the pack.

## Deploy to Vercel

The repository is ready to import at [vercel.com/new](https://vercel.com/new) with no settings to change. The page is served as static files, and `api/index.js` runs the sentence service. For natural sentences, add `GOOGLE_API_KEY` under the project's environment variables and redeploy.

## Project layout

| Path | What is inside |
| --- | --- |
| `index.html`, `style.css`, `landing.js`, `signer.js` | The page, its scroll scenes and the 3D signer |
| `app.js`, `vision.js`, `overlay.js` | The studio, webcam tracking and drawing |
| `features.js`, `static-classifier.js`, `lstm-model.js`, `decoder.js` | From hand points to signs |
| `language-packs.js`, `storage.js` | The eight packs, saving, import and export |
| `gloss-translator.js` | From signs to a sentence |
| `backend/`, `api/` | The sentence service, locally and on Vercel |
| `tests/`, `backend/app.test.js` | Tests |

Run the tests with `npm test` in the root folder and again in `backend`.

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

## Contributing

Corrections from Deaf signers and native users of any sign language are especially welcome. Open an issue, or send an exported pack.

## Credits and license

Hand tracking by [MediaPipe](https://ai.google.dev/edge/mediapipe), training by [TensorFlow.js](https://www.tensorflow.org/js), 3D by [three.js](https://threejs.org). The page's layout and motion take inspiration from Hyperiux's Emma Parker template, with its own code, artwork and copy.

[MIT](LICENSE)
