"""Turns sign videos into the hand positions that tools/train-words.js reads.

  pip install mediapipe numpy
  python tools/extract-hands.py clips.tsv landmarks.jsonl hand_landmarker.task blaze_face_short_range.tflite

Needs ffmpeg. Each line of clips.tsv holds four values separated by tabs:
  video path or URL, clip id, label, signer
Start the id with train/, val/ or test/ to choose its part, and keep each signer
in one part only. Start the label with ~ for signs the model should ignore.
The last two files are the hand and face models named in vision.js. Videos are
read in memory or from a temporary file. Only hand positions and the place and
size of the face are kept. Clips already in the output are not read again.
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
# The app also looks for the face on every third frame.
FACE_EVERY = 3


def size_of(path):
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=width,height:stream_side_data=rotation", "-of", "json", path],
        capture_output=True, text=True, check=True)
    stream = json.loads(probe.stdout)["streams"][0]
    turned = next((s["rotation"] for s in stream.get("side_data_list", []) if "rotation" in s), 0)
    width, height = stream["width"], stream["height"]
    return (height, width) if abs(int(turned)) % 180 == 90 else (width, height)


def track(path, hand_model, face_model):
    width, height = size_of(path)
    w = round(width * HEIGHT / height / 2) * 2
    video = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-threads", "1", "-skip_loop_filter", "all", "-i", path, "-vf", f"fps=30,scale={w}:{HEIGHT}:flags=area",
         "-pix_fmt", "rgb24", "-f", "rawvideo", "-"], stdout=subprocess.PIPE)
    options = vision.HandLandmarkerOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=hand_model),
        running_mode=vision.RunningMode.VIDEO, num_hands=2)
    face_options = vision.FaceDetectorOptions(
        base_options=mp.tasks.BaseOptions(model_asset_path=face_model), running_mode=vision.RunningMode.VIDEO)
    frames = []
    faces = []
    with vision.HandLandmarker.create_from_options(options) as tracker, \
            vision.FaceDetector.create_from_options(face_options) as finder:
        while len(raw := video.stdout.read(w * HEIGHT * 3)) == w * HEIGHT * 3:
            time = round(len(frames) * 1000 / 30, 1)
            image = mp.Image(image_format=mp.ImageFormat.SRGB, data=np.frombuffer(raw, np.uint8).reshape(HEIGHT, w, 3).copy())
            found = tracker.detect_for_video(image, int(time))
            frames.append([time, [
                [side[0].category_name, round(side[0].score, 3), [round(v, 5) for p in points for v in (p.x, p.y, p.z)]]
                for side, points in zip(found.handedness, found.hand_landmarks)]])
            if len(faces) % FACE_EVERY == 0:
                boxes = [d.bounding_box for d in finder.detect_for_video(image, int(time)).detections]
                box = max(boxes, key=lambda b: b.width, default=None)
                # Centre and width of the face, in the same 0 to 1 units as the hands.
                face = box and [round(v, 4) for v in ((box.origin_x + box.width / 2) / w, (box.origin_y + box.height / 2) / HEIGHT, box.width / w)]
            faces.append(face)
    if video.wait() or not frames:
        raise RuntimeError("The video could not be read")
    return width / height, frames, faces


def convert(job):
    (source, clip, label, signer), models = job
    temporary = None
    try:
        if source.startswith("https://"):
            handle, temporary = tempfile.mkstemp(suffix=".mp4")
            with os.fdopen(handle, "wb") as out, urllib.request.urlopen(urllib.parse.quote(source, safe=":/?=&%"), timeout=120) as reply:
                out.write(reply.read())
        aspect, frames, faces = track(temporary or source, *models)
        return json.dumps({"id": clip, "label": label, "signer": signer, "aspect": aspect, "frames": frames, "faces": faces})
    except Exception as error:
        print(f"Skipped {clip}: {error}", file=sys.stderr)
        return None
    finally:
        if temporary:
            os.remove(temporary)


if __name__ == "__main__":
    listing, output, *models = sys.argv[1:5]
    done = set()
    if os.path.exists(output):
        with open(output) as lines:
            done = {json.loads(line)["id"] for line in lines}
    with open(listing) as lines:
        rows = [tuple(line.rstrip("\n").split("\t")) for line in lines if line.strip()]
    jobs = [(row, models) for row in rows if row[1] not in done]
    with ProcessPoolExecutor(4) as pool, open(output, "a") as out:
        for result in pool.map(convert, jobs):
            if result:
                out.write(result + "\n")
                out.flush()
