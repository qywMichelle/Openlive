"""Offline, aggregate-only checks of the silent AVA-19 drive against its 24 kHz clock."""

import argparse
import subprocess
import sys
import wave
from pathlib import Path

import cv2 as cv
import mediapipe as mp
import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))
from measure import displacement, probe

# Same camera, at 704x384. Shoulder and collar can move outside the search window.
BOXES = {
    "window": (28, 43, 115, 166),
    "lamp": (500, 115, 96, 98),
    "shoulder": (159, 308, 51, 49),
    "collar": (326, 317, 47, 38),
}


def assess(path, source):
    with wave.open(str(source)) as wav:
        if (wav.getframerate(), wav.getsampwidth(), wav.getnchannels()) != (24000, 2, 1):
            raise ValueError("Expected mono 24 kHz PCM16")
        count = wav.getnframes()
        audio = np.frombuffer(wav.readframes(count), dtype="<i2").astype(float)
    frames = (count + 959) // 960
    if len(audio) != count or not 1 <= count <= 153600:
        raise ValueError("Unexpected PCM size")
    rms = np.sqrt((np.pad(audio, (0, frames * 960 - count)).reshape(-1, 960) ** 2).mean(axis=1))
    (video,) = probe(path)
    if (
        video["codec_name"],
        video["pix_fmt"],
        video["width"],
        video["height"],
        video["avg_frame_rate"],
        int(video["nb_frames"]),
        float(video["start_time"]),
    ) != ("h264", "yuv420p", 704, 384, "25/1", frames, 0):
        raise ValueError("Unexpected silent track")
    pts = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-select_streams",
            "v",
            "-show_entries",
            "frame=pts",
            "-of",
            "default=nokey=1:noprint_wrappers=1",
            str(path),
        ]
    )
    from fractions import Fraction

    times = [int(v) * Fraction(video["time_base"]) for v in pts.splitlines() if v.isdigit()]
    if times != [Fraction(i, 25) for i in range(frames)]:
        raise ValueError("Frame timestamp mismatch")
    cap = cv.VideoCapture(str(path))
    shifts = []
    lips = []
    try:
        with mp.solutions.face_mesh.FaceMesh(max_num_faces=1, refine_landmarks=True) as mesh:
            for i in range(frames):
                ok, img = cap.read()
                if not ok:
                    raise ValueError("Truncated stream")
                y = cv.cvtColor(img, cv.COLOR_BGR2GRAY)
                if i == 0:
                    ref = y.copy()
                shifts.append([displacement(ref, y, box) for box in BOXES.values()])
                faces = mesh.process(cv.cvtColor(img, cv.COLOR_BGR2RGB)).multi_face_landmarks
                if not faces:
                    raise ValueError(f"Face lost on frame {i}")
                pts = np.array([(p.x * 704, p.y * 384) for p in faces[0].landmark])
                lips.append(np.linalg.norm(pts[13] - pts[14]) / np.linalg.norm(pts[61] - pts[291]))
            if cap.read()[0]:
                raise ValueError("Unexpected trailing frame")
    finally:
        cap.release()
    print(
        "frames, video end, last PTS, video minus audio ms",
        frames,
        video["duration"],
        float(times[-1]),
        (float(video["duration"]) - count / 24000) * 1000,
    )
    print("mouth p05/p50/p95, last four", np.percentile(lips, [5, 50, 95]), lips[-4:])
    for name, spread in zip(
        BOXES, np.ptp(np.percentile(shifts, [5, 95], axis=0), axis=0), strict=True
    ):
        print(name, "p95-p05 xy", spread)
    for a, b in zip(
        *[iter(np.flatnonzero(np.diff(np.r_[False, rms < 100, False])))] * 2, strict=True
    ):
        if b - a >= 3:
            print("quiet [start,end), mouth mean", a, b, np.mean(lips[a:b]))
    if frames > 30:
        shifts = np.arange(-8, 9)
        for start, end in [(0, frames), (0, frames // 2), (frames // 2, frames)]:
            scores = [
                np.corrcoef(np.log1p(rms[start + 8 : end - 8]), lips[start + 8 + k : end - 8 + k])[
                    0, 1
                ]
                for k in shifts
            ]
            print(
                "range, best lag (positive = mouth later), r",
                start,
                end,
                shifts[np.argmax(scores)],
                max(scores),
            )


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("driver", type=Path)
    parser.add_argument("source", type=Path)
    args = parser.parse_args()
    cv.setNumThreads(1)
    assess(args.driver, args.source)
