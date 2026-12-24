"""Adds signers from other open recordings to the hands that tools/train-words.js reads.

  pip install numpy
  python tools/open-hands.py phones gislr-stratified.zip hands.jsonl
  python tools/open-hands.py webcam SignMatic_folder hands.jsonl
  python tools/open-hands.py sorry hands.jsonl hands.jsonl

Each command adds lines to the last file, in the form tools/extract-hands.py writes.

phones  250 signs by 21 people: the ASL Signs landmarks of PopSign ASL v1.0,
        CC BY 4.0, as packed in kaggle.com/datasets/bracu23101281/gislr-stratified
webcam  50 signs by four people with both hands in view: SignMatic ASL Keypoint
        Dataset by Joe Elie Sarkis and Ali Mohamad Yaghi, CC BY 4.0,
        kaggle.com/datasets/joesarkis/signmatic-asl-keypoint-dataset-50-words-and-idle
sorry   No open recording of SORRY was found. It is the movement of PLEASE made with
        a fist, so it is put together from the path of PLEASE and the hand of BATH.
"""
import csv
import io
import json
import random
import sys
import zipfile
from collections import Counter
from pathlib import Path

import numpy as np

SAME = {"MINEMY": "ME", "HESHEIT": "HE/SHE", "WEUS": "WE", "CALLONPHONE": "PHONE", "THANKYOU": "THANK YOU",
        "I": "ME", "MY": "ME", "FATHER": "DAD", "MOTHER": "MOM", "THANKS": "THANK YOU", "ILOVEYOU": "I LOVE YOU"}
SIDES = ("Left", "Right")
# People kept out of the training.
PHONES_HELD = {"2044": "test", "61333": "test", "29302": "val"}
CLIPS_PER_PERSON = 12
FEWEST_FRAMES = 10
LONGEST_GAP = 8


def rounded(values):
    return [round(float(v), 4) for v in values]


def signing_side(frames):
    return max(SIDES, key=lambda side: sum(hand[0] == side for _, hands in frames for hand in hands))


def close_gaps(frames):
    """Fills short gaps in the signing hand, which this tracker loses more often than the app's."""
    side = signing_side(frames)
    found = [next((hand for hand in hands if hand[0] == side), None) for _, hands in frames]
    last = None
    for i, hand in enumerate(found):
        if hand is None:
            continue
        if last is not None and 1 < i - last <= LONGEST_GAP:
            for k in range(last + 1, i):
                t = (k - last) / (i - last)
                frames[k][1].append([side, 0.9, rounded(a + (b - a) * t for a, b in zip(found[last][2], hand[2]))])
        last = i


def phones(source, out):
    pack = zipfile.ZipFile(source)
    rows = [row for name in ("train.csv", "test.csv") for row in csv.DictReader(io.TextIOWrapper(pack.open(name)))]
    taken = Counter()
    for row in rows:
        person, sign = row["participant_id"], row["sign"]
        if taken[person, sign] >= CLIPS_PER_PERSON:
            continue
        stored = np.load(io.BytesIO(pack.read(row["npz_relpath"])))
        points = stored[stored.files[0]].astype(np.float32)
        face = points[:, 33:501]
        hands = {"Left": points[:, 501:522], "Right": points[:, 522:543]}
        seen = {side: np.isfinite(hand[:, 0, 0]) for side, hand in hands.items()}
        if max(s.sum() for s in seen.values()) < FEWEST_FRAMES:
            continue
        frames, faces = [], []
        for i in range(min(len(points), 240)):
            frames.append([round(i * 1000 / 30, 1), [[side, 0.95, rounded(np.nan_to_num(hands[side][i]).ravel())] for side in SIDES if seen[side][i]]])
            # The app's face box is a little wider than the ears of the face mesh.
            left, right, top, chin = (face[i, k] for k in (234, 454, 10, 152))
            box = ((left[0] + right[0]) / 2, (top[1] + chin[1]) / 2, abs(right[0] - left[0]) * 1.06)
            faces.append(rounded(box) if np.isfinite(box).all() else None)
        close_gaps(frames)
        taken[person, sign] += 1
        label = SAME.get(sign.upper(), sign.upper())
        write(out, f"{PHONES_HELD.get(person, 'train')}/phones-{sign}/{row['sequence_id']}", label, f"phones-{person}", 0.75, frames, faces)


def webcam(source, out):
    aspect = 4 / 3
    for path in sorted(Path(source).glob("**/data/*.npz")):
        sign = path.stem.upper()
        clips = np.load(path)["real"]
        # People signed one after another, and the file does not say who. The last
        # quarter comes from later sessions and is kept for testing.
        count = 65 if sign in ("I", "MY") else 200 if sign == "YOU" else 130
        chosen = {int(i): "train" for i in np.linspace(0, len(clips) * 0.7, count)}
        chosen.update({int(i): "test" for i in np.linspace(len(clips) * 0.76, len(clips) - 1, 20)})
        for i, part in chosen.items():
            frames, faces = [], []
            for k, v in enumerate(clips[i]):
                hands = {"Left": v[132:195], "Right": v[195:258]}
                # The speed is not given. About 17 frames a second matches the other recordings.
                frames.append([round(k * 1000 / 17, 1), [[side, 0.95, rounded(hand)] for side, hand in hands.items() if hand.any()]])
                body = v[:132].reshape(33, 4)
                nose, ear, other, mouth, corner = (body[j, :2] for j in (0, 7, 8, 9, 10))
                width = np.hypot((ear[0] - other[0]) * aspect, ear[1] - other[1]) / aspect * 1.05
                middle = (nose[1] + ear[1] + other[1] + (mouth[1] + corner[1]) / 2) / 4
                faces.append(rounded(((ear[0] + other[0]) / 2, middle, width)) if body.any() else None)
            write(out, f"{part}/webcam-{sign}/{i}", SAME.get(sign, sign), "webcam", aspect, frames, faces)


def sorry(source, out):
    pick = random.Random(5)
    clips = {"PLEASE": {}, "BATH": {}}
    with open(source) as lines:
        for line in lines:
            label = line[:200].split('"label": "')[1].split('"')[0]
            if label in clips:
                clip = json.loads(line)
                clips[label].setdefault(clip["id"].split("/")[0], []).append(clip)

    def fists(clip):
        """The hand of one clip, wrist at zero, as a right hand."""
        side, aspect = signing_side(clip["frames"]), clip["aspect"]
        flip = 1 if side == "Right" else -1
        shapes = [np.reshape(hand[2], (21, 3)) for _, hands in clip["frames"] for hand in hands if hand[0] == side]
        shapes = [(s - s[0]) * [aspect * flip, 1, aspect] for s in shapes]
        return shapes[len(shapes) // 5:len(shapes) - len(shapes) // 5]

    for part, own in clips["PLEASE"].items():
        hands_of = [shapes for shapes in map(fists, clips["BATH"][part]) if len(shapes) > 6]
        for number, clip in enumerate(own):
            shapes = pick.choice(hands_of)
            side, aspect = signing_side(clip["frames"]), clip["aspect"]
            flip = 1 if side == "Right" else -1
            size, at, step = None, pick.randrange(len(shapes)), 1
            for _, hands in clip["frames"]:
                hand = next((h for h in hands if h[0] == side), None)
                if not hand:
                    continue
                points = np.reshape(hand[2], (21, 3))
                palm = np.linalg.norm((points[9] - points[0]) * [aspect, 1, aspect])
                size = palm if size is None else size * 0.8 + palm * 0.2
                shape = shapes[at]
                scale = size / (np.linalg.norm(shape[9]) or 1)
                hand[2] = rounded((points[0] + shape * scale * [flip / aspect, 1, 1 / aspect]).ravel())
                # Back and forth through the clip, so the hand trembles as a real one does.
                if not 0 <= at + step < len(shapes):
                    step = -step
                at += step
            write(out, f"{part}/made-sorry/{number}", "SORRY", clip["signer"], aspect, clip["frames"], clip["faces"])


def write(out, clip, label, signer, aspect, frames, faces):
    out.write(json.dumps({"id": clip, "label": label, "signer": signer, "aspect": aspect, "frames": frames, "faces": faces}) + "\n")


if __name__ == "__main__":
    command, source, output = sys.argv[1:4]
    with open(output, "a") as target:
        {"phones": phones, "webcam": webcam, "sorry": sorry}[command](source, target)
