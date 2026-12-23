"""Trains the ASL alphabet that letter-model.js and letter-motion.js read.

  pip install torch numpy
  python tools/train-letters.py held.jsonl spelled.jsonl drawn.jsonl assets/models/asl-letters.json
  python tools/train-letters.py ... out.json --without aslnow   # measure on people it never saw

Every input holds hand points from the model named in vision.js, one JSON object
a line. Points are [x, y, z] in units of the image height. "side" is the signer's
hand, or null when the source does not say.

  held.jsonl     {"source", "label", "side", "points"}   a held letter, "" for no letter
  spelled.jsonl  {"group", "text", "side", "frames"}     a fingerspelled phrase
  drawn.jsonl    {"group", "label", "side", "frames"}    a film of J or Z, or "~WORD" for other signs

"frames" is a list of [milliseconds, points]. The shipped file used:
  held     ASL Now! (MIT), American Sign Language Letters by David Lee (public
           domain), ASL Alphabet Test by Dan Rasband (CC0), 708 photos of
           "American Sign Language dataset for semantic communications" (CC BY 4.0,
           "semcom") and hand-model.js poses
  spelled  FSboard by Google (CC BY 4.0), phrases that are mostly letters
  drawn    SigNN Video Data (CC0) and PopSign ASL v2.1 (CC BY 4.0)
Groups whose number modulo 4 is 3 are kept out of the motion training to measure it.
"""
import argparse
import base64
import json
from concurrent.futures import ProcessPoolExecutor

import numpy as np
import torch
from torch import nn

LETTERS = "ABCDEFGHIJKLMNOPQRSTUVWXYZ"
NONE = 26
MOVING = ["J", "Z"]
# These three must match letter-model.js and letter-motion.js.
PAIRS = [(4, i) for i in (5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20)] + [
    (8, 12), (12, 16), (16, 20), (8, 5), (12, 9), (16, 13), (20, 17),
    (8, 0), (12, 0), (16, 0), (20, 0), (6, 10), (7, 11)]
FINGERS = [(0, 1, 2, 3, 4), (0, 5, 6, 7, 8), (0, 9, 10, 11, 12), (0, 13, 14, 15, 16), (0, 17, 18, 19, 20)]
TIPS = [4, 3, 8, 7, 6, 12, 11, 10, 16, 15, 20, 19]
NEIGHBOURS = [(5, 9), (9, 13), (13, 17)]
KNUCKLES = [6, 7, 10, 11, 14, 15, 18]
STEPS = 16
MAX_GAP_MS = 350

# How much each source counts. Spelling by Deaf signers weighs most.
WEIGHTS = {"spelled": 2.5, "dan": 0.7, "semcom": 0.7, "poses": 0.25, "none": 0.05}


def lines(path):
    with open(path) as file:
        return [json.loads(line) for line in file if line.strip()]


def mirror(points, side):
    """Left hands become right hands, so one network serves both."""
    if side == "Left":
        points = points.copy()
        points[..., 0] *= -1
    return points


# ---------- Held letters ----------

def unit(v):
    return v / (v.norm(dim=-1, keepdim=True) + 1e-6)


def palm_features(p):
    """The hand seen from its own palm: tips, bends, crossings and the thumb."""
    size = (p[:, 9] - p[:, 0]).norm(dim=1)[:, None, None] + 1e-6
    up, width = unit(p[:, 9] - p[:, 0]), p[:, 5] - p[:, 17]
    across = unit(width - (width * up).sum(1, keepdim=True) * up)
    axes = torch.stack([across, up, torch.cross(up, across, dim=1)], 2)
    seen = (p - p[:, 9:10]) @ axes / size
    values = []
    for finger, chain in enumerate(FINGERS):
        bones = [unit(p[:, b] - p[:, a]) for a, b in zip(chain[:-1], chain[1:])]
        values += [(bones[i] * bones[i + 1]).sum(1) for i in range(3)]
        if finger:
            values.append((bones[1] * bones[3]).sum(1))
    values += [seen[:, a + k, 0] - seen[:, b + k, 0] for a, b in NEIGHBOURS for k in (1, 2, 3)]
    values += [seen[:, 4, axis] - seen[:, k, axis] for k in KNUCKLES for axis in range(3)]
    return torch.cat([seen[:, TIPS].flatten(1), torch.stack(values, 1)], 1)


def shape_features(p):
    from_palm = palm_features(p)
    p = p - p[:, :1]
    p = p / p.norm(dim=2).max(1).values[:, None, None]
    palm = p[:, 9].norm(dim=1)[:, None] + 1e-6
    apart = torch.stack([(p[:, a] - p[:, b]).norm(dim=1) for a, b in PAIRS], 1) / palm
    return torch.cat([p[:, 1:].flatten(1), apart, from_palm], 1)


def vary(p, turn=22, tilt=24, noise=0.012):
    """Other camera angles, hand proportions and tracking noise."""
    n = len(p)
    palm = (p[:, 9] - p[:, 0]).norm(dim=1)[:, None, None]
    q = p - p[:, 9:10]
    q = q * torch.cat([torch.ones(n, 1, 2), torch.empty(n, 1, 1).uniform_(0.6, 1.4)], 2)
    a, b, c = ((torch.randn(n) * d / 2).clamp(-d * 1.3, d * 1.3) * np.pi / 180 for d in (turn, tilt, tilt))
    zero, one = torch.zeros(n), torch.ones(n)
    rz = torch.stack([a.cos(), -a.sin(), zero, a.sin(), a.cos(), zero, zero, zero, one], 1).view(-1, 3, 3)
    ry = torch.stack([b.cos(), zero, b.sin(), zero, one, zero, -b.sin(), zero, b.cos()], 1).view(-1, 3, 3)
    rx = torch.stack([one, zero, zero, zero, c.cos(), -c.sin(), zero, c.sin(), c.cos()], 1).view(-1, 3, 3)
    q = q @ (rz @ ry @ rx).transpose(1, 2) * torch.empty(n, 1, 3).uniform_(0.93, 1.07)
    q = q * torch.cat([torch.empty(n, 1, 1).uniform_(0.8, 1.25), torch.ones(n, 1, 2)], 2)
    return q + torch.randn_like(q) * palm * noise * torch.rand(n, 1, 1) * 2


def network(inputs, hidden, outputs, dropout):
    layers = []
    for size in hidden:
        layers += [nn.Linear(inputs, size), nn.ReLU(), nn.Dropout(dropout)]
        inputs = size
    return nn.Sequential(*layers, nn.Linear(inputs, outputs))


class Classifier:
    """A network with the scaling of its inputs."""

    def __init__(self, features, hidden, outputs, dropout, margin):
        self.mean, self.scale = features.mean(0), features.std(0) + margin
        self.net = network(features.shape[1], hidden, outputs, dropout)

    def __call__(self, features):
        return self.net((features - self.mean) / self.scale)

    def probabilities(self, features):
        self.net.eval()
        with torch.no_grad():
            return torch.cat([torch.softmax(self(f), 1) for f in features.split(50000)]).numpy()

    def export(self):
        pack = lambda t: base64.b64encode(t.detach().numpy().astype("<f4").tobytes()).decode()
        return {"mean": pack(self.mean), "scale": pack(self.scale), "layers": [
            {"inputs": l.in_features, "outputs": l.out_features, "weights": pack(l.weight.flatten()), "bias": pack(l.bias)}
            for l in self.net if isinstance(l, nn.Linear)]}


def fit(points, labels, weights, epochs, classes=27, hidden=(320, 128)):
    points, labels, weights = torch.tensor(points), torch.tensor(labels), torch.tensor(weights, dtype=torch.float32)
    model = Classifier(shape_features(points), hidden, classes, 0.25, 1e-3)
    optimizer = torch.optim.AdamW(model.net.parameters(), lr=3e-3, weight_decay=1e-2)
    batches = len(labels) // 512 + 1
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 3e-3, total_steps=epochs * (batches + 1))
    model.net.train()
    for _ in range(epochs):
        for pick in torch.randperm(len(labels)).chunk(batches):
            loss = nn.functional.cross_entropy(model(shape_features(vary(points[pick]))), labels[pick], reduction="none")
            loss = (loss * weights[pick]).mean()
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            schedule.step()
    return model


def open_hooks(points, labels, random):
    """Adds copies of X with the index finger partly opened, as many people sign it."""
    hooks = points[labels == LETTERS.index("X")]
    if not len(hooks):
        return points, labels
    opened = hooks.copy()
    amount = random.uniform(0.2, 0.5, (len(hooks), 1))
    along = hooks[:, 6] - hooks[:, 5]
    along /= np.linalg.norm(along, axis=1, keepdims=True) + 1e-6
    for k in (7, 8):
        bone = hooks[:, k] - hooks[:, k - 1]
        length = np.linalg.norm(bone, axis=1, keepdims=True)
        bone = bone * (1 - amount) + along * length * amount
        opened[:, k] = opened[:, k - 1] + bone * length / (np.linalg.norm(bone, axis=1, keepdims=True) + 1e-6)
    return np.concatenate([points, opened.astype(points.dtype)]), np.r_[labels, np.full(len(hooks), LETTERS.index("X"))]


def balance(groups, random):
    """Joins (points, labels, weight) groups, evening out sources and rare letters."""
    groups = [(*open_hooks(points, labels, random), weight) for points, labels, weight in groups]
    weights = []
    for _, labels, weight in groups:
        w = 1 / np.sqrt(np.bincount(labels, minlength=27)[labels])
        weights.append(weight * w / w.sum())
    weights = np.concatenate(weights)
    return np.concatenate([g[0] for g in groups]), np.concatenate([g[1] for g in groups]), weights / weights.mean()


def read_held(path):
    groups = {}
    for row in lines(path):
        label = LETTERS.index(row["label"]) if row["label"] else NONE
        name = row["source"]
        groups.setdefault(name, []).append((mirror(np.array(row["points"], np.float32), row["side"]), label, row["side"]))
    # Some sources do not say which hand it is. The shape itself tells left from right.
    known = np.stack([p for rows in groups.values() for p, _, side in rows if side])
    flipped = mirror(known, "Left")
    which = fit(np.concatenate([known, flipped]), np.repeat([0, 1], len(known)), np.ones(len(known) * 2), 12, classes=2)
    out = {}
    for name, rows in groups.items():
        points = np.stack([r[0] for r in rows])
        if rows[0][2] is None:
            left = which.probabilities(shape_features(torch.tensor(points)))[:, 1] > 0.5
            points[left] = mirror(points[left], "Left")
        out[name] = (points, np.array([r[1] for r in rows]), WEIGHTS.get(name, 1.0))
    return out


# ---------- Finding letters inside spelled phrases ----------

def align(job):
    """Viterbi path through gap, letter, gap, letter... Returns states and the mean score."""
    log_p, tokens = job
    states = 2 * len(tokens) + 1
    emit = np.full((len(log_p), states), -3.2)
    for k, token in enumerate(tokens):
        emit[:, 2 * k + 1] = log_p[:, token] if token >= 0 else -2.6
    skip = np.zeros(states)
    skip[0::2] = -1e9
    for k in range(1, len(tokens)):
        if tokens[k] == tokens[k - 1]:
            skip[2 * k + 1] = -1e9
    score = np.full(states, -1e9)
    score[:2] = emit[0, :2]
    back = np.zeros((len(log_p), states), np.int8)
    for t in range(1, len(log_p)):
        ways = np.stack([score, np.r_[-1e9, score[:-1]] - 0.2, np.r_[-1e9, -1e9, score[:-2]] + skip - 0.2])
        back[t] = ways.argmax(0)
        score = ways.max(0) + emit[t]
    state = states - 1 if score[-1] > score[-2] else states - 2
    total = score[state]
    path = np.zeros(len(log_p), int)
    for t in range(len(log_p) - 1, -1, -1):
        path[t] = state
        state -= back[t, state]
    return path, total / len(log_p)


def runs(path):
    edges = np.flatnonzero(np.r_[True, path[1:] != path[:-1], True])
    return [(i, j, path[i]) for i, j in zip(edges[:-1], edges[1:])]


def read_spelled(path):
    out = []
    for row in lines(path):
        points = mirror(np.array([f[1] for f in row["frames"]], np.float32), row["side"])
        tokens = [LETTERS.index(c) if c in LETTERS else -1 for c in row["text"].upper() if c != " "]
        out.append({"group": row["group"], "tokens": tokens, "times": np.array([f[0] for f in row["frames"]]), "points": points})
    return out


def locate(model, phrases, pool):
    p = model.probabilities(shape_features(torch.tensor(np.concatenate([x["points"] for x in phrases]))))
    at = 0
    for x in phrases:
        x["shape"] = p[at:at + len(x["points"])]
        at += len(x["points"])
    jobs = [(np.log(x["shape"][:, :26] + 1e-4), x["tokens"]) for x in phrases]
    for x, (path, score) in zip(phrases, pool.map(align, jobs, chunksize=32)):
        x["path"], x["score"] = path, score


def harvest(phrases, keep, cap, gaps, random):
    """The clearest two frames of each letter found, and some frames in between."""
    floor = np.quantile([x["score"] for x in phrases], 1 - keep)
    found = [[] for _ in range(27)]
    for x in phrases:
        if x["score"] < floor:
            continue
        for i, j, state in runs(x["path"]):
            if state % 2 == 0:
                if gaps and 0 < state < 2 * len(x["tokens"]) and j - i >= 3:
                    found[NONE].append(x["points"][(i + j) // 2])
                continue
            token = x["tokens"][state // 2]
            if token >= 0:
                best = np.argsort(-x["shape"][i:j, token])[:max(1, min(2, (j - i + 1) // 2))]
                found[token] += [x["points"][i + b] for b in best]
    points, labels = [], []
    for label, rows in enumerate(found):
        limit = gaps if label == NONE else cap
        rows = [rows[i] for i in random.permutation(len(rows))[:limit]]
        points += rows
        labels += [label] * len(rows)
    return np.stack(points), np.array(labels), WEIGHTS["spelled"]


# ---------- Drawn letters ----------

def stroke_features(clip, start, end):
    times, points, shape = clip["times"], clip["points"], clip["shape"]
    first = np.searchsorted(times, start, "right") - 1
    last = np.searchsorted(times, end, "left")
    if first < 0 or last >= len(times) or np.diff(times[first:last + 1]).max(initial=0) > MAX_GAP_MS:
        return None
    at = np.linspace(start, end, STEPS)
    j = np.clip(np.searchsorted(times, at, "right") - 1, 0, len(times) - 2)
    w = np.clip((at - times[j]) / (times[j + 1] - times[j]), 0, 1)[:, None, None]
    q = points[j] * (1 - w) + points[j + 1] * w
    s = shape[j] * (1 - w[:, :, 0]) + shape[j + 1] * w[:, :, 0]
    palm = np.median(np.linalg.norm(q[:, 9] - q[:, 0], axis=1)) + 1e-6
    up, across = q[:, 9] - q[:, 0], q[:, 5] - q[:, 17]
    up = up / (np.linalg.norm(up, axis=1, keepdims=True) + 1e-6)
    across = across / (np.linalg.norm(across, axis=1, keepdims=True) + 1e-6)
    path = [(q[:, i, :2] - q[0, 5, :2]) / palm for i in (5, 8, 20)]
    steps = np.concatenate([*path, up[:, :2], across[:, [0, 2]]], 1).ravel()
    return np.concatenate([steps, s[:5].mean(0), s[5:11].mean(0), s[11:].mean(0), [np.log(end - start) - 6.5]]).astype(np.float32)


def overlap(a, b):
    return max(0, min(a[1], b[1]) - max(a[0], b[0])) / (max(a[1], b[1]) - min(a[0], b[0]))


def windows(job):
    """Windows on the strokes of a clip, and windows on everything else in it."""
    clip, seed, hits, misses = job
    random = np.random.default_rng(seed)
    out = []
    for start, end, label in clip["strokes"]:
        length = end - start
        for _ in range(hits):
            window = (start + random.uniform(-0.2, 0.12) * length, end + random.uniform(-0.1, 0.25) * length)
            features = stroke_features(clip, *window) if overlap(window, (start, end)) >= 0.68 else None
            if features is not None:
                # The same path drawn faster or slower.
                features[-1] += random.uniform(-0.35, 0.85)
                out.append((features, label))
    times = clip["times"]
    for _ in range(misses):
        length = np.exp(random.uniform(np.log(260), np.log(3300)))
        if times[-1] - times[0] < length:
            continue
        end = random.uniform(times[0] + length, times[-1])
        window = (end - length, end)
        near = lambda s: overlap(window, s) > 0.4 or (window[1] > s[1] - 0.1 * (s[1] - s[0]) and window[0] < s[0] + 0.15 * (s[1] - s[0]))
        features = None if any(near(s[:2]) for s in clip["strokes"]) else stroke_features(clip, *window)
        if features is not None:
            out.append((features, 0))
    return out


def moving_part(clip, tip):
    path, times = clip["points"][:, tip, :2], clip["times"]
    palm = np.median(np.linalg.norm(clip["points"][:, 9] - clip["points"][:, 0], axis=1))
    speed = np.r_[0, np.linalg.norm(np.diff(path, axis=0), axis=1) / np.maximum(np.diff(times) / 1000, 0.01)] / palm
    fast = np.flatnonzero(np.convolve(speed, np.ones(5) / 5, "same") > 1.2)
    return (times[fast[0]], times[fast[-1]]) if len(fast) > 2 else None


def drawn_jobs(path, model, phrases):
    jobs = []
    for i, row in enumerate(lines(path)):
        if row["group"] % 4 == 3:
            continue
        clip = {"times": np.array([f[0] for f in row["frames"]]), "points": mirror(np.array([f[1] for f in row["frames"]], np.float32), row["side"]), "strokes": []}
        clip["shape"] = model.probabilities(shape_features(torch.tensor(clip["points"])))
        if row["label"] in MOVING:
            part = moving_part(clip, 20 if row["label"] == "J" else 8)
            if part is None:
                continue
            clip["strokes"].append((*part, MOVING.index(row["label"]) + 1))
        jobs.append((clip, i, 10 if clip["strokes"] else 0, 8))
    floor = np.quantile([x["score"] for x in phrases], 0.1)
    drawn = [LETTERS.index(m) for m in MOVING]
    plain = 0
    for i, x in enumerate(phrases):
        moving = any(t in drawn for t in x["tokens"])
        plain += not moving
        if x["group"] % 4 == 3 or (moving and x["score"] < floor) or (not moving and plain % 6):
            continue
        last = len(x["times"]) - 1
        strokes = [(x["times"][max(0, a - 3)], x["times"][min(last, b + 2)], drawn.index(x["tokens"][s // 2]) + 1)
                   for a, b, s in runs(x["path"]) if s % 2 and x["tokens"][s // 2] in drawn]
        jobs.append(({**x, "strokes": strokes}, i + 10 ** 6, 6, 14))
    return jobs


def fit_motion(features, labels, epochs=14):
    x, y = torch.tensor(np.stack(features)), torch.tensor(labels)
    model = Classifier(x, (96, 48), 3, 0.3, 0.05)
    counts = torch.bincount(y).float()
    weight = (counts.sum() / counts / 3) ** 0.4
    optimizer = torch.optim.AdamW(model.net.parameters(), lr=3e-3, weight_decay=2e-2)
    batches = len(y) // 512
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 3e-3, total_steps=epochs * (batches + 1) + 5)
    for _ in range(epochs):
        for pick in torch.randperm(len(y)).chunk(batches):
            batch = x[pick].clone()
            n = len(pick)
            steps = batch[:, :STEPS * 10].view(n, STEPS, 10)
            angle = torch.randn(n, 1) * 0.14
            for k in (0, 2, 4, 6):
                u, v = steps[:, :, k].clone(), steps[:, :, k + 1].clone()
                steps[:, :, k] = u * angle.cos() - v * angle.sin()
                steps[:, :, k + 1] = u * angle.sin() + v * angle.cos()
            steps[:, :, :6] *= torch.empty(n, 1, 1).uniform_(0.85, 1.2)
            steps += torch.randn_like(steps) * 0.03
            loss = nn.functional.cross_entropy(model(batch), y[pick], weight=weight)
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            schedule.step()
    return model


def measure(model, points, labels):
    """What the studio would add at its default 80%: the right letter, or a wrong one."""
    p = model.probabilities(shape_features(torch.tensor(points)))
    still = ~np.isin(labels, [LETTERS.index(m) for m in MOVING] + [NONE])
    best, sure = p.argmax(1), p.max(1) >= 0.8
    added = sure & ~np.isin(best, [LETTERS.index(m) for m in MOVING] + [NONE])
    for i, letter in enumerate(LETTERS):
        rows = still & (labels == i)
        if rows.any():
            print(f"  {letter}  right {(added & (best == i))[rows].mean():.0%}  wrong {(added & (best != i))[rows].mean():.0%}")
    print(f"All still letters: right {(added & (best == labels))[still].mean():.1%}, wrong {(added & (best != labels))[still].mean():.1%}, {still.sum()} hands")


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("inputs", nargs=3)
    parser.add_argument("output")
    parser.add_argument("--without", help="leave this held source out of training and measure on it")
    options = parser.parse_args()
    torch.manual_seed(3)
    random = np.random.default_rng(0)

    held = read_held(options.inputs[0])
    left_out = held.pop(options.without) if options.without else None
    phrases = read_spelled(options.inputs[1])
    phrases = [phrases[i] for i in random.permutation(len(phrases))]
    groups = list(held.values())
    model = fit(*balance(groups, random), epochs=30)
    with ProcessPoolExecutor() as pool:
        # Each round finds the letters in more phrases with a better network.
        for count, keep, cap, gaps, epochs in ((3000, 0.6, 1500, 0, 10), (4000, 0.75, 2500, 0, 12), (len(phrases), 0.85, 4000, 6000, 26)):
            part = phrases[:count]
            locate(model, part, pool)
            model = fit(*balance([*groups, harvest(part, keep, cap, gaps, random)], random), epochs=epochs)
            print(f"Aligned {len(part)} phrases")
        locate(model, phrases, pool)
        found = [w for rows in pool.map(windows, drawn_jobs(options.inputs[2], model, phrases), chunksize=64) for w in rows]
    motion = fit_motion([f for f, _ in found], [l for _, l in found])
    if left_out:
        measure(model, *left_out[:2])
    with open(options.output, "w") as file:
        json.dump({"code": "ASL", "labels": [*LETTERS, ""], "shape": model.export(), "motion": motion.export()}, file, separators=(",", ":"))


if __name__ == "__main__":
    main()
