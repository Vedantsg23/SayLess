"""Turns sign videos into the hand positions that tools/train-words.js reads.

  pip install mediapipe numpy
  python tools/extract-hands.py clips.tsv landmarks.jsonl hand_landmarker.task

Needs ffmpeg. Each line of clips.tsv holds four values separated by tabs:
  video path or URL, clip id, label, signer
Start the id with train/, val/ or test/ to choose its part, and keep each signer
in one part only. Start the label with ~ for signs the model should ignore.
The .task file is the hand model named in vision.js. Videos are read in memory
or from a temporary file, and only hand positions are kept.
"""
import json
import os
import subprocess
import sys
import tempfile
import urllib.parse
import urllib.request
from concurrent.futures import ProcessPoolExecutor

import mediapipe as mp
import numpy as np

vision = mp.tasks.vision
HEIGHT = 640


def size_of(path):
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height:stream_side_data=rotation", "-of", "json", path],
        capture_output=True, text=True, check=True)
    stream = json.loads(probe.stdout)["streams"][0]
    turned = next((s["rotation"] for s in stream.get("side_data_list", []) if "rotation" in s), 0)
    width, height = stream["width"], stream["height"]
    return (height, width) if abs(int(turned)) % 180 == 90 else (width, height)


def track(path, model):
    width, height = size_of(path)
    w = round(width * HEIGHT / height / 2) * 2
    video = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-threads", "1", "-i", path, "-vf", f"fps=30,scale={w}:{HEIGHT}:flags=area",
         "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
    options = vision.HandLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=model),
        running_mode=vision.RunningMode.VIDEO, num_hands=2)
    frames = []
    with vision.HandLandmarker.create_from_options(options) as tracker:
        while len(raw := video.stdout.read(w * HEIGHT * 3)) == w * HEIGHT * 3:
            time = round(len(frames) * 1000 / 30, 1)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.frombuffer(raw, np.uint8).reshape(HEIGHT, w, 3).copy())
            found = tracker.detect_for_video(image, int(time))
            frames.append([time, [
                [side[0].category_name, round(side[0].score, 3), [round(v, 5) for p in points for v in (p.x, p.y, p.z)]]
                for side, points in zip(found.handedness, found.hand_landmarks)]])
    if video.wait() or not frames:
        raise RuntimeError("The video could not be read")
    return width / height, frames


def convert(job):
    (source, clip, label, signer), model = job
    temporary = None
    try:
        if source.startswith("https://"):
            handle, temporary = tempfile.mkstemp(suffix=".mp4")
            with os.fdopen(handle, "wb") as out, urllib.request.urlopen(urllib.parse.quote(source, safe=":/?=&%"), timeout=120) as reply:
                out.write(reply.read())
        aspect, frames = track(temporary or source, model)
        return json.dumps({"id": clip, "label": label, "signer": signer, "aspect": aspect, "frames": frames})
    except Exception as error:
        print(f"Skipped {clip}: {error}", file=sys.stderr)
        return None
    finally:
        if temporary:
            os.remove(temporary)


if __name__ == "__main__":
    listing, output, hand_model = sys.argv[1:4]
    with open(listing) as lines:
        jobs = [(tuple(line.rstrip("\n").split("\t")), hand_model) for line in lines if line.strip()]
    with ProcessPoolExecutor(4) as pool, open(output, "w") as out:
        for result in pool.map(convert, jobs):
            if result:
                out.write(result + "\n")
