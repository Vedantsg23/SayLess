"""Trains the alphabets of the languages other than ASL. two-hand-model.js reads those
that use both hands, and letter-model.js the others.

  pip install torch numpy
  python tools/train-alphabets.py isl.json hands.jsonl assets/models/isl-letters.json
  python tools/train-alphabets.py isl.json hands.jsonl out.json --test sar era   # measure on people it never saw

The first file says what to teach:
  {"code": "ISL", "pair": [labels made with both hands], "single": [labels made
   with one hand], "sources": {"name": weight}, "license": "...", "rename": {"1": "I"},
   "only": {"name": [labels to use from this source]},
   "compose": [["A", "1", "5", "thumb"], ...], "each": 500,   how many of each to build
   "none": [labels that are no letter when one hand makes them],
   "strokes": "ASL",   one-handed alphabets only: whose J and Z to use
   "borrow": {"い": [["dgs", "I"]], "た": [["isl", "9", 180]], ...}, "ignore": [["dgs", "J"], ...]}

"compose" builds a letter from two hands photographed apart: the hand of the first
label points at a place on the hand of the second. British vowels touch a fingertip,
and L, T, V, M and N lie on the palm, so few photos of the letters themselves are needed.

"borrow" is for languages without recordings of their own that share handshapes with
one that has them: label, then the sources (by the start of their name) and labels
that show the same handshape, and how far to turn the picture. Everything else in
those sources counts as no letter, unless "ignore" names it.

hands.jsonl holds one photo or video frame a line, with hand points from the model
named in vision.js. Points are [x, y, z] in units of the image height:
  {"source", "label", "hands": [[side, score, points], ...]}
"label" is "" for hands that show no letter. Photos in which only one hand of a
two-handed letter was found are left out of the training and the measuring.
"""
import argparse
import importlib.util
import json
from pathlib import Path

import numpy as np
import torch
from torch import nn

spec = importlib.util.spec_from_file_location("letters", Path(__file__).with_name("train-letters.py"))
letters = importlib.util.module_from_spec(spec)
spec.loader.exec_module(letters)
shape_features, vary, Classifier, lines = letters.shape_features, letters.vary, letters.Classifier, letters.lines

# Must match two-hand-model.js.
TOUCH = [0, 4, 5, 8, 9, 12, 16, 17, 20]
TIPS = [4, 8, 12, 16, 20]


def ordered(pair):
    """The hand whose wrist is further left in the picture comes first."""
    swap = pair[:, 0, 0, 0] > pair[:, 1, 0, 0]
    return torch.where(swap[:, None, None, None], pair.flip(1), pair)


def pair_features(pair):
    """Both hand shapes, then how the hands lie to each other in the picture."""
    pair = ordered(pair)
    a, b = pair[:, 0], pair[:, 1]
    size = (((a[:, 9] - a[:, 0]).norm(dim=1) + (b[:, 9] - b[:, 0]).norm(dim=1)) / 2)[:, None, None] + 1e-6
    apart = (a[:, TOUCH, None, :2] - b[:, None, TOUCH, :2]).norm(dim=3).flatten(1) / size[:, 0]
    steps = ((a[:, TIPS, None, :2] - b[:, None, TIPS, :2]) / size[:, None]).flatten(1)
    middle = ((a.mean(1) - b.mean(1))[:, :2] / size[:, 0]).clamp(-6, 6)
    return torch.cat([shape_features(a), shape_features(b), apart.clamp(max=6), steps.clamp(-6, 6), middle], 1)


def vary_pair(pair, turn=24, tilt=22, noise=0.012):
    """Another camera angle for both hands together, hands a little apart, and left-handed signers."""
    n = len(pair)
    size = (pair[:, :, 9] - pair[:, :, 0]).norm(dim=2).mean(1)[:, None, None, None]
    middle = pair[..., :2].mean((1, 2), keepdim=True)
    q = torch.cat([pair[..., :2] - middle, pair[..., 2:]], 3)
    a, b, c = ((torch.randn(n) * d / 2).clamp(-d * 1.3, d * 1.3) * np.pi / 180 for d in (turn, tilt, tilt))
    # The depth of one hand is not measured against the other, so tilting only squeezes the space between them.
    own = q - q[:, :, 9:10]
    centre = q[:, :, 9:10].clone()
    zero, one = torch.zeros(n), torch.ones(n)
    rz = torch.stack([a.cos(), -a.sin(), zero, a.sin(), a.cos(), zero, zero, zero, one], 1).view(-1, 3, 3)
    ry = torch.stack([b.cos(), zero, b.sin(), zero, one, zero, -b.sin(), zero, b.cos()], 1).view(-1, 3, 3)
    rx = torch.stack([one, zero, zero, zero, c.cos(), -c.sin(), zero, c.sin(), c.cos()], 1).view(-1, 3, 3)
    turned = (rz @ ry @ rx).transpose(1, 2)[:, None]
    depth = torch.cat([torch.ones(n, 1, 1, 2), torch.empty(n, 1, 1, 1).uniform_(0.6, 1.4)], 3)
    centre[..., 2] = 0
    q = (own * depth) @ turned + centre @ turned
    q = q * torch.cat([torch.empty(n, 1, 1, 1).uniform_(0.85, 1.18), torch.ones(n, 1, 1, 2)], 3)
    q = q + torch.cat([torch.randn(n, 2, 1, 2) * 0.05, torch.zeros(n, 2, 1, 1)], 3) * size
    q = q + torch.randn_like(q) * size * noise * torch.rand(n, 1, 1, 1) * 2
    flip = torch.where(torch.rand(n) < 0.5, -1.0, 1.0)[:, None, None, None]
    return q * torch.cat([flip, torch.ones(n, 1, 1, 2)], 3)


def vary_single(points):
    q = vary(points)
    flip = torch.where(torch.rand(len(q)) < 0.5, -1.0, 1.0)[:, None, None]
    return q * torch.cat([flip, torch.ones(len(q), 1, 2)], 2)


def fit(points, labels, weights, classes, features, varied, hidden, epochs, dropout=0.25):
    points, labels, weights = torch.tensor(points), torch.tensor(labels), torch.tensor(weights, dtype=torch.float32)
    model = Classifier(features(varied(points)), hidden, classes, dropout, 1e-2)
    optimizer = torch.optim.AdamW(model.net.parameters(), lr=3e-3, weight_decay=3e-2)
    batches = max(1, len(labels) // 256)
    schedule = torch.optim.lr_scheduler.OneCycleLR(optimizer, 3e-3, total_steps=epochs * (batches + 1))
    model.net.train()
    for _ in range(epochs):
        for pick in torch.randperm(len(labels)).chunk(batches):
            loss = nn.functional.cross_entropy(model(features(varied(points[pick]))), labels[pick], reduction="none")
            loss = (loss * weights[pick]).mean()
            optimizer.zero_grad()
            loss.backward()
            optimizer.step()
            schedule.step()
    return model


PLACES = {"thumb": [4], "index": [8], "middle": [12], "ring": [16], "little": [20], "palm": [0, 5, 9, 17], "edge": [0, 0, 17, 17, 17]}


def compose(rows, plan, sources, random):
    """Two hands from different photos, put together so that one points at the other."""
    single = {}
    for row in rows:
        if row["source"] in sources and len(row["hands"]) == 1:
            single.setdefault(row["label"], []).append(np.array(row["hands"][0][2], np.float32))

    def turned(points, towards, spread):
        """Scaled to a palm of 1, with the middle finger or index finger in the given direction from upright."""
        q = (points - points[0]) / (np.linalg.norm(points[9] - points[0]) + 1e-6)
        line = q[8] - q[5] if spread is None else q[9] - q[0]
        angle = towards - np.arctan2(line[0], -line[1])
        cos, sin = np.cos(angle), np.sin(angle)
        q[:, :2] = q[:, :2] @ np.array([[cos, sin], [-sin, cos]], np.float32)
        return q

    def right(points):
        """Every hand as if it were a right palm facing the camera, so thumbs lie on one side."""
        q = turned(points, 0, 0)
        return points * [-1, 1, 1] if q[5, 0] > q[17, 0] else points

    out = []
    for label, pointer, target, place in plan.get("compose", []):
        for _ in range(plan.get("each", 500)):
            p = right(single[pointer][random.integers(len(single[pointer]))])
            t = right(single[target][random.integers(len(single[target]))])
            # The open hand leans a little. The other comes in from the side of its thumb or its little finger.
            t = turned(t, random.normal(0.2, 0.45), 0)
            p = turned(p, random.choice([-1, 1]) * random.uniform(0.0, 1.5), None) * random.uniform(0.85, 1.15)
            spot = t[PLACES[place]].mean(0) + random.normal(0, 0.07 if len(PLACES[place]) == 1 else 0.16, 3)
            tip = p[8] if label not in "MN" else p[[8, 12]].mean(0)
            if place == "palm":
                tip = tip * 0.8 + p[6] * 0.2
            p[:, :2] += (spot - tip)[:2]
            out.append({"source": "composed", "label": label, "hands": [["", 1, p.tolist()], ["", 1, t.tolist()]]})
    return out


def borrow(rows, plan):
    """The rows under the labels of another language, for handshapes that both share."""
    labels = {}
    for label, places in plan["borrow"].items():
        for source, name, *turn in places:
            labels[source, name] = label, np.deg2rad(turn[0] if turn else 0)
    out = []
    for row in rows:
        starts = [source for source in {s for s, _ in labels} if row["source"].startswith(source)]
        if any(row["source"].startswith(s) and row["label"] == name for s, name in plan.get("ignore", [])):
            continue
        label, turn = next((labels[s, row["label"]] for s in starts if (s, row["label"]) in labels), ("", 0))
        cos, sin = np.cos(turn), np.sin(turn)
        spin = np.array([[cos, sin, 0], [-sin, cos, 0], [0, 0, 1]])
        out.append({**row, "label": label, "hands": [[s, c, np.array(p) @ spin] for s, c, p in row["hands"]]})
    return out


def collect(rows, plan, kind, sources):
    """(points, label numbers, weights) of one kind. The last label is "no letter"."""
    names = plan[kind]
    hands_needed = 2 if kind == "pair" else 1
    points, labels, weights = [], [], []
    for row in rows:
        if row["source"] not in sources or len(row["hands"]) != hands_needed:
            continue
        label = plan.get("rename", {}).get(row["label"], row["label"])
        if kind == "single" and label in plan.get("none", []):
            label = ""
        only = plan.get("only", {}).get(row["source"])
        if label and (label not in names or (only and label not in only)):
            continue
        found = np.array([h[2] for h in row["hands"]], np.float32)
        points.append(found if kind == "pair" else found[0])
        labels.append(names.index(label) if label else len(names))
        weights.append(sources[row["source"]])
    if not points:
        return None
    labels, weights = np.array(labels), np.array(weights)
    count = np.bincount(labels, weights, len(names) + 1)
    weights = weights / np.sqrt(np.maximum(count, 1e-6))[labels]
    return np.stack(points), labels, weights / weights.mean()


def measure(model, features, points, labels, names, title):
    p = model.probabilities(features(torch.tensor(points)))
    best, sure = p.argmax(1), p.max(1) >= 0.8
    added = sure & (best < len(names))
    parts = []
    for i, name in enumerate([*names, "none"]):
        rows = labels == i
        if rows.any():
            wrong = [names[b] for b in best[rows & added & (best != i)]]
            top = max(set(wrong), key=wrong.count) if wrong else ""
            parts.append(f"{name} {(added & (best == i))[rows].mean():.0%}/{(added & (best != i))[rows].mean():.0%}{top}({rows.sum()})")
    real = labels < len(names)
    print(f"{title}: right {(added & (best == labels))[real].mean():.1%}, wrong {(added & (best != labels))[real].mean():.1%}, "
          f"top guess right {(best == labels)[real].mean():.1%}, {real.sum()} hands\n   " + "  ".join(parts))


KINDS = {"pair": (pair_features, vary_pair, (224, 96)), "single": (shape_features, vary_single, (128, 64))}


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("plan")
    parser.add_argument("hands", nargs="+")
    parser.add_argument("output")
    parser.add_argument("--test", nargs="*", default=[], help="sources to measure on and leave out of the training")
    parser.add_argument("--epochs", type=int, default=80)
    options = parser.parse_args()
    torch.manual_seed(5)
    plan = json.load(open(options.plan))
    rows = [row for path in options.hands for row in lines(path)]
    sources = {k: v for k, v in plan["sources"].items() if k not in options.test}
    if "borrow" in plan:
        rows = borrow(rows, plan)
    rows += compose(rows, plan, sources, np.random.default_rng(2))
    out = {"code": plan["code"], "license": plan["license"]}
    for kind, (features, varied, hidden) in KINDS.items():
        if not plan[kind]:
            continue
        points, labels, weights = collect(rows, plan, kind, sources)
        model = fit(points, labels, weights, len(plan[kind]) + 1, features, varied, hidden, options.epochs)
        print(f"{kind}: trained on {len(labels)}")
        for source in options.test:
            held = collect(rows, plan, kind, {source: 1})
            if held:
                measure(model, features, held[0], held[1], plan[kind], f"{kind} {source}")
        out[kind] = {"labels": [*plan[kind], ""], **model.export()}
    if not plan["pair"]:
        # letter-model.js reads one-handed alphabets, and looks for J and Z with the networks of another one.
        single = out.pop("single")
        out |= {"strokes": plan["strokes"], "labels": single.pop("labels"), "shape": single}
    with open(options.output, "w") as file:
        json.dump(out, file, separators=(",", ":"))


if __name__ == "__main__":
    main()
