"""Trains the network of short movements behind the ready-made ASL words.

  pip install torch numpy
  INPUT=one-hand node tools/train-words.js hands.jsonl ASL hands --export
  python tools/train-motion.py hands words.txt out.json
  INPUT=one-hand THRESHOLDS=0.8 MODEL=out.json node tools/train-words.js hands.jsonl ASL - --measure --final

hands.jsonl comes from tools/extract-hands.py and tools/open-hands.py. words.txt
has one label per line. Every other label becomes a sign to ignore, with an output
of its own. The network is buildMotionModel() in lstm-model.js.

It draws new windows for every batch: any speed and moment, a little turned, often
with the end of one sign and the start of the next in the same window, as in a sentence.
The shipped file was made with the default options on the train/ and val/ people. SCHOOL and
TIME were turned into signs to ignore afterwards, because they were read as PLAY and NEED.
"""
import argparse
import base64
import json
import time
from concurrent.futures import ThreadPoolExecutor

import numpy as np
import torch
from torch import nn
from torch.nn import functional as F

# These must match word-input.js: 63 shape, 63 speed and 3 place values, then "hand seen" and "face seen".
WINDOW, VALUES, SPEED, PLACE, HAND, FACE = 30, 131, 63, 126, 129, 130
NOTHING = "(NO SIGN)"
# Other names for the same sign. GOOD looks like THANK YOU made with one hand, so its clips are left out.
SAME = {"FOOD": "EAT", "DON'T": "NOT", "AWAKE": "WAKE", "DADDY": "DAD", "MOMMY": "MOM", "COULD": "CAN", "POTTY": "BATHROOM",
        "GOPOTTY": "BATHROOM", "KITTY": "CAT", "OWIE": "HURT", "HAVETO": "NEED", "MUST": "NEED", "SHOULD": "NEED",
        "GOOD": None, "BREAKFAST": None, "IDLE": None}


def unseen(label):
    """The same signs that tools/train-words.js keeps out of training to measure false alarms."""
    code = 7
    for letter in f"~{label}":
        code = (code * 31 + ord(letter)) & 0xFFFFFFFF
    return code % 4 == 0


def source_of(clip):
    return next((i for i, name in enumerate(("/phones-", "/webcam-")) if name in clip), 2)


class Clips:
    def __init__(self, name, words, parts, rng, others):
        self.rng = rng
        self.values = np.fromfile(f"{name}.f32", np.float32).reshape(-1, VALUES).astype(np.float16)
        rows = []
        with open(f"{name}.jsonl") as lines:
            for clip, label, _, start, length in map(json.loads, lines):
                label = SAME.get(label.lstrip("~"), label.lstrip("~"))
                if label and clip.split("/")[0] in parts:
                    rows.append((clip, label, start, length))
        missing = set(words) - {row[1] for row in rows}
        if missing:
            raise SystemExit(f"No clips for {', '.join(sorted(missing))}")
        rows = [row for row in rows if row[1] in words or not unseen(row[1])]
        self.others = sorted({row[1] for row in rows} - set(words))
        self.labels = [*words, NOTHING]
        index = {label: i for i, label in enumerate([*self.labels, *self.others])}
        self.nothing = len(words)
        self.y = np.array([index[row[1]] for row in rows])
        self.start = np.array([row[2] for row in rows])
        self.length = np.array([row[3] for row in rows])
        self.source = np.array([source_of(row[0]) for row in rows])
        self.of_source = [np.where(self.source == s)[0] for s in range(3)]
        # Rare signs come up more often than their share, and so do the clips of
        # the tracker that the app uses, which are fewer.
        weight = np.where(self.source == 2, 3.0, 1.0)
        total, count = np.bincount(self.y, weight), np.bincount(self.y)
        weight = weight / total[self.y] * np.sqrt(np.maximum(count[self.y], 20))
        wanted = self.y < self.nothing
        weight[wanted] *= (1 - others) / weight[wanted].sum()
        weight[~wanted] *= others / weight[~wanted].sum()
        self.chance = np.cumsum(weight) / weight.sum()

    def batch(self, size):
        rng, ticks = self.rng, np.arange(WINDOW)[None]
        pick = np.minimum(np.searchsorted(self.chance, rng.random(size)), len(self.y) - 1)
        speed = rng.uniform(0.75, 1.3, size)
        length, at, y = self.length[pick] / speed, rng.random(size), self.y[pick].copy()
        # Where in the window the sign starts. A short sign may stick out by a third.
        start = np.where(length <= WINDOW, -0.35 * length + at * (WINDOW - 0.3 * length), WINDOW / 2 - length * (0.25 + 0.5 * at))
        kind = rng.random(size)
        # A sign that has only begun, or is nearly over, is not that sign yet.
        part, shown = kind < 0.07, length * rng.uniform(0.18, 0.33, size)
        start = np.where(part, np.where(at < 0.5, WINDOW - shown, shown - length), start)
        time_in = (ticks - start[:, None]) * speed[:, None]
        last = self.length[pick][:, None] - 1
        row = np.where((time_in >= 0) & (time_in <= last), time_in + self.start[pick][:, None], -1)
        # The signs before and after, from the same kind of recording.
        joined = rng.random(size) < 0.4
        for before in (True, False):
            use = joined & (rng.random(size) < 0.7)
            other = np.array([rng.choice(self.of_source[s]) for s in self.source[pick]])
            gap, end = rng.uniform(1, 10, size)[:, None], self.length[other][:, None] - 1
            there = end + time_in + gap if before else time_in - last - 1 - gap
            free = time_in < 0 if before else time_in > last
            row = np.where(free & (there >= 0) & (there <= end) & use[:, None], there + self.start[other][:, None], row)
        # A hand held still, or no hand at all.
        still, empty = kind > 0.97, kind > 0.995
        row = np.where(still[:, None] & (row >= 0), row.max(1, keepdims=True), row)
        row[empty] = -1
        y[part | still] = self.nothing
        return self.read(row, speed, still), torch.from_numpy(y)

    def read(self, row, speed, still):
        """Network input for the given rows, which may lie between two frames."""
        rng, size = self.rng, len(row)
        low = np.floor(row).astype(int).clip(0)
        high = np.minimum(low + 1, len(self.values) - 1)
        t = (row - low)[..., None].astype(np.float32)
        a, b = self.values[low].astype(np.float32), self.values[high].astype(np.float32)
        near, between = np.where(t < 0.5, a, b), a * (1 - t) + b * t
        hands, faces = (a[..., k:k + 1] * b[..., k:k + 1] > 0 for k in (HAND, FACE))
        x = np.where(hands, between, near)
        x[..., PLACE:HAND] = np.where(faces, between, near)[..., PLACE:HAND]
        x[..., HAND:] = near[..., HAND:]
        x *= (row >= 0)[..., None]
        x[..., SPEED:PLACE] *= speed[:, None, None]
        x[still, :, SPEED:PLACE] = 0
        # The tracker loses the hand for a moment.
        for k in np.where(rng.random(size) < 0.3)[0]:
            first = rng.integers(0, 28)
            x[k, first:first + rng.integers(1, 5)] = 0
        # Another camera angle, hand and distance.
        a, b, c = ((rng.random((size, 3)) - 0.5) * [0.5, 0.7, 0.4]).T
        sa, ca, sb, cb, sc, cc = np.sin(a), np.cos(a), np.sin(b), np.cos(b), np.sin(c), np.cos(c)
        turn = np.stack([cb * cc, sa * sb * cc - ca * sc, ca * sb * cc + sa * sc,
                         cb * sc, sa * sb * sc + ca * cc, ca * sb * sc - sa * cc, -sb, sa * cb, ca * cb], 1).reshape(size, 3, 3)
        stretch = np.stack([rng.uniform(0.9, 1.1, size), np.ones(size), rng.uniform(0.7, 1.3, size)], 1)[:, None]
        turn = (turn * rng.uniform(0.9, 1.1, (size, 1, 1)) * stretch).astype(np.float32)
        points = (x[..., :PLACE].reshape(size, -1, 3) @ turn.transpose(0, 2, 1)).reshape(size, WINDOW, PLACE)
        x[..., :PLACE] = (points + rng.standard_normal(points.shape, np.float32) * 0.015) * x[..., HAND:HAND + 1]
        face = x[..., FACE:] * (rng.random((size, 1, 1)) > 0.12)
        nudge = (rng.random((size, 1, 3)) - 0.5) * [0.35, 0.35, 0.25]
        x[..., PLACE:HAND] = (x[..., PLACE:HAND] * rng.uniform(0.88, 1.12, (size, 1, 1)) + nudge) * face
        x[..., FACE:] = face
        return torch.from_numpy(np.ascontiguousarray(x.transpose(0, 2, 1), np.float32))


class Motion(nn.Module):
    def __init__(self, filters, outputs):
        super().__init__()
        self.convs = nn.ModuleList(nn.Conv1d(VALUES if size == 1 else filters, filters, size, padding=size // 2, bias=False) for size in (1, 5, 7, 9))
        self.norms = nn.ModuleList(nn.BatchNorm1d(filters, eps=1e-3, momentum=0.05) for _ in self.convs)
        self.out = nn.Linear(filters * 2, outputs)

    def forward(self, x):
        for i, (conv, norm) in enumerate(zip(self.convs, self.norms)):
            y = F.relu(norm(conv(x)))
            x = x + F.dropout(y, 0.1, self.training) if i else y
        return self.out(F.dropout(torch.cat([x.mean(2), x.amax(2)], 1), 0.3, self.training))


def write(path, model, clips, options):
    """Weights in the order of getWeights() in TensorFlow.js, as half floats."""
    model.eval()
    with torch.no_grad():
        bias = model.out.bias.clone()
        # An everyday word is more likely than one of the signs to ignore.
        bias[clips.nothing:] += float(np.log(options.ignore))
        weights = [w for conv, norm in zip(model.convs, model.norms) for w in (conv.weight.permute(2, 1, 0), norm.weight, norm.bias)]
        weights += [model.out.weight.T, bias] + [w for norm in model.norms for w in (norm.running_mean, norm.running_var)]
    half = [{"shape": list(w.shape), "data": base64.b64encode(w.detach().contiguous().numpy().astype("<f2").tobytes()).decode()} for w in weights]
    with open(path, "w") as file:
        json.dump({"code": "ASL", "labels": clips.labels, "input": "one-hand", "gain": options.gain, "network": "motion",
                   "filters": options.filters, "others": len(clips.others), "half": True, "weights": half}, file, separators=(",", ":"))


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("clips")
    parser.add_argument("words")
    parser.add_argument("output")
    parser.add_argument("--filters", type=int, default=192)
    parser.add_argument("--epochs", type=int, default=20)
    parser.add_argument("--windows", type=int, default=150000, help="windows in an epoch")
    parser.add_argument("--others", type=float, default=0.35, help="share of windows that show a sign to ignore")
    parser.add_argument("--ignore", type=float, default=0.3, help="how likely signs to ignore are next to the words")
    parser.add_argument("--gain", type=float, default=1.6)
    parser.add_argument("--parts", default="train,val", help="people to learn from")
    options = parser.parse_args()
    rng = np.random.default_rng(1)
    torch.manual_seed(1)
    with open(options.words) as lines:
        words = sorted(line.strip() for line in lines if line.strip())
    clips = Clips(options.clips, words, options.parts.split(","), rng, options.others)
    outputs = len(clips.labels) + len(clips.others)
    model, steady = Motion(options.filters, outputs), Motion(options.filters, outputs)
    steady.load_state_dict(model.state_dict())
    print(f"{len(words)} words, {len(clips.others)} signs to ignore, {len(clips.y)} clips")
    trainer = torch.optim.AdamW(model.parameters(), weight_decay=0.01)
    size = 256
    steps = options.windows // size
    step, steps_in_all = 0, steps * options.epochs
    with ThreadPoolExecutor(1) as ahead:
        coming = ahead.submit(clips.batch, size)
        for epoch in range(options.epochs):
            began, losses, right = time.time(), 0, 0
            for _ in range(steps):
                (x, y), coming = coming.result(), ahead.submit(clips.batch, size)
                for group in trainer.param_groups:
                    group["lr"] = 0.004 * min(1, step / 300) * (0.5 + 0.5 * np.cos(np.pi * step / steps_in_all)) + 1e-5
                scores = model(x)
                loss = F.cross_entropy(scores, y, label_smoothing=0.05)
                trainer.zero_grad()
                loss.backward()
                trainer.step()
                step += 1
                # The saved network is a running average, which reads new people better.
                with torch.no_grad():
                    keep = min(0.998, step / (step + 20))
                    for own, new in zip(steady.state_dict().values(), model.state_dict().values()):
                        own.lerp_(new, 1 - keep) if own.is_floating_point() else own.copy_(new)
                losses += loss.item()
                right += (scores.argmax(1) == y).float().mean().item()
            print(f"epoch {epoch + 1}/{options.epochs} loss {losses / steps:.3f} right {right / steps:.1%} {time.time() - began:.0f} s", flush=True)
            write(options.output, steady, clips, options)
            torch.save({"state": steady.state_dict(), "others": clips.others, "labels": clips.labels}, f"{options.output}.pt")


if __name__ == "__main__":
    main()
