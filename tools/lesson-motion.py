"""Turns sign videos into the moving figures shown on the Learn page.

  pip install mediapipe numpy
  python tools/lesson-motion.py clips.tsv assets/signs/asl hand_landmarker.task pose_landmarker_full.task

Needs ffmpeg. Each line of clips.tsv holds a sign id and a video path separated
by a tab. Each sign becomes one file, named after its id, and signs.js says which
word it stands for and whom to credit. Every clip needs one signer facing the camera with both shoulders in
view. Only hand, arm and head positions are kept, never the picture. Left-handed
signers are mirrored so that every lesson shows a right-handed signer. Watch the
result of each clip before publishing it: tracking can fail when hands overlap.

Output, in units of 1/200 of the signer's shoulder width from the middle of the
shoulders, with x to the viewer's right and y down:
  body    per frame: shoulders, elbows, wrists as x, y, signing side first, then nose
  main    per frame: 21 points of the signing hand as x, y, z, or 0
  other   the same for the other hand, left out when it never shows
  face    half the width of the head
"""
import json
import os
import subprocess
import sys
from concurrent.futures import ProcessPoolExecutor

import mediapipe as mp
import numpy as np

vision = mp.tasks.vision
FPS = 25
HEIGHT = 640
UNITS = 200


def size_of(path):
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height:stream_side_data=rotation", "-of", "json", path],
        capture_output=True, text=True, check=True)
    stream = json.loads(probe.stdout)["streams"][0]
    turn = next((d["rotation"] for d in stream.get("side_data_list", []) if "rotation" in d), 0)
    size = stream["width"], stream["height"]
    return size[::-1] if abs(int(turn)) % 180 == 90 else size


def track(path, hand_model, pose_model):
    """Returns pose (frames, 17, 2) and hands (2, frames, 21, 3), left hand first, NaN where unseen."""
    width, height = size_of(path)
    w = round(width * HEIGHT / height / 2) * 2
    aspect = w / HEIGHT
    base = mp.tasks.BaseOptions
    video = vision.RunningMode.VIDEO
    hands_options = vision.HandLandmarkerOptions(
        base_options=base(model_asset_path=hand_model), running_mode=video, num_hands=2)
    pose_options = vision.PoseLandmarkerOptions(base_options=base(model_asset_path=pose_model), running_mode=video)
    reader = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-threads", "1", "-i", path, "-vf", f"fps={FPS},scale={w}:{HEIGHT}:flags=area",
         "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
    poses, hands = [], []
    size = w * HEIGHT * 3
    with vision.HandLandmarker.create_from_options(hands_options) as hand_task, \
            vision.PoseLandmarker.create_from_options(pose_options) as pose_task:
        while len(raw := reader.stdout.read(size)) == size:
            pixels = np.frombuffer(raw, np.uint8).reshape(HEIGHT, w, 3).copy()
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=pixels)
            time = len(poses) * 1000 // FPS
            found = hand_task.detect_for_video(image, time).hand_landmarks
            body = pose_task.detect_for_video(image, time).pose_landmarks
            pose = np.array([[p.x * aspect, p.y] for p in body[0][:17]]) if body else np.full((17, 2), np.nan)
            poses.append(pose)
            hands.append(match_wrists([np.array([[p.x * aspect, p.y, p.z * aspect] for p in h]) for h in found], pose))
    reader.wait()
    return np.array(poses), np.array(hands).transpose(1, 0, 2, 3)


def match_wrists(found, pose):
    """The pose knows left from right better than the hand model does when hands meet."""
    out = np.full((2, 21, 3), np.nan)
    pairs = sorted((np.linalg.norm(h[0, :2] - pose[15 + side]), side, i)
                   for i, h in enumerate(found) for side in (0, 1))
    used = set()
    for gap, side, i in pairs:
        if gap <= 0.25 and i not in used and np.isnan(out[side, 0, 0]):
            out[side] = found[i]
            used.add(i)
    return out


def fill(track_, longest):
    seen = np.where(~np.isnan(track_.reshape(len(track_), -1)[:, 0]))[0]
    for a, b in zip(seen, seen[1:]):
        if 1 < b - a <= longest:
            for k in range(a + 1, b):
                t = (k - a) / (b - a)
                track_[k] = track_[a] * (1 - t) + track_[b] * t
    return track_


def smooth(track_):
    out = track_.copy()
    mixed = track_[:-2] * 0.25 + track_[1:-1] * 0.5 + track_[2:] * 0.25
    out[1:-1] = np.where(np.isnan(mixed), track_[1:-1], mixed)
    return out


def main_stretch(height_):
    """The first long run of frames with a hand well above where it rests."""
    seen = height_[~np.isnan(height_)]
    top = np.percentile(seen, 8)
    y = np.nan_to_num(height_, nan=9)
    rest = min(np.median(np.r_[y[:3], y[-3:]]), 1.3)
    up = y < top + max(0.18, (rest - top) * 0.45)
    runs, i = [], 0
    while i < len(up):
        if not up[i]:
            i += 1
            continue
        j = i
        while up[j + 1:j + 5].any():
            j += 1
        runs.append((i, j + 1))
        i = j + 1
    longest = max(b - a for a, b in runs)
    a, b = next(r for r in runs if r[1] - r[0] >= 0.6 * longest)
    return max(0, a - 3), min(len(up), b + 3)


def figure(poses, hands):
    poses = smooth(fill(poses, 99))
    left, right = np.nanmedian(poses[:, 11], 0), np.nanmedian(poses[:, 12], 0)
    middle, shoulders = (left + right) / 2, np.linalg.norm(left - right)
    poses = (poses - middle) / shoulders
    hands = np.stack([smooth(fill(h, 6)) for h in hands])
    hands[..., :2] = (hands[..., :2] - middle) / shoulders
    hands[..., 2] /= shoulders

    raised = [(np.nan_to_num(h[:, 0, 1], nan=9) < 1).sum() for h in hands]
    travel = [np.nansum(np.linalg.norm(np.diff(h[:, 0, :2], axis=0), axis=1)) for h in hands]
    main = int(raised[1] + 4 * travel[1] >= raised[0] + 4 * travel[0])
    if not main:
        poses[..., 0] *= -1
        hands[..., 0] *= -1

    wrists = np.fmin(hands[0, :, 0, 1], hands[1, :, 0, 1])
    a, b = main_stretch(wrists)
    shown = np.where(~np.isnan(hands[main, a:b, 0, 0]))[0]
    a, b = a + shown[0], a + shown[-1] + 1
    poses, hands = poses[a:b], hands[:, a:b]

    ints = lambda v: np.round(v * UNITS).astype(int).ravel().tolist()
    points = lambda h: [0 if np.isnan(f[0, 0]) else ints(f) for f in h]
    # Pose indices: 11 to 16 are shoulders, elbows and wrists, left then right.
    order = [12, 11, 14, 13, 16, 15, 0] if main else [11, 12, 13, 14, 15, 16, 0]
    out = {
        "face": int(round(np.nanmedian(np.abs(poses[:, 7, 0] - poses[:, 8, 0])) / 2 * UNITS)),
        "body": [ints(f[order]) for f in poses],
        "main": points(hands[main]),
    }
    other = points(hands[1 - main])
    # A resting hand below the chest is not part of the sign.
    other = [0 if f and f[1] > 1.35 * UNITS else f for f in other]
    if sum(map(bool, other)) >= 3:
        out["other"] = other
    return out


def convert(job):
    sign, path, hand_model, pose_model = job
    return sign, figure(*track(path, hand_model, pose_model))


if __name__ == "__main__":
    clips, target, hand_file, pose_file = sys.argv[1:]
    with open(clips, encoding="utf8") as rows:
        jobs = [(*row.rstrip("\n").split("\t"), hand_file, pose_file) for row in rows if row.strip()]
    with ProcessPoolExecutor(os.cpu_count()) as pool:
        signs = dict(pool.map(convert, jobs))
    os.makedirs(target, exist_ok=True)
    for sign, moves in signs.items():
        with open(os.path.join(target, f"{sign}.json"), "w", encoding="utf8") as file:
            json.dump(moves, file, separators=(",", ":"))
    print(f"{len(signs)} signs in {target}")
