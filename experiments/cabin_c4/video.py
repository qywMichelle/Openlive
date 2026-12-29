"""Media contract for the single fixed 32.4 s take."""

import contextlib
import json
import os
import subprocess
from fractions import Fraction
from pathlib import Path

FRAMES = 810
FPS = 25
SIZE = (1280, 720)
DRIVER = (704, 384)


def private_output(path):
    path = Path(path).resolve()
    os.umask(0o077)
    if path.is_relative_to(Path(__file__).resolve().parents[2]):
        raise ValueError("Keep clips and all intermediates outside the checkout")
    path.mkdir(mode=0o700, parents=True, exist_ok=False)
    return path


def probe(path):
    return json.loads(
        subprocess.check_output(
            ["ffprobe", "-v", "error", "-show_streams", "-of", "json", str(path)]
        )
    )["streams"]


def validate(streams, size=SIZE, audio=True):
    video = streams[0]
    if (
        (video.get("width"), video.get("height")) != size
        or video.get("codec_name") != "h264"
        or video.get("pix_fmt") != "yuv420p"
        or int(video.get("nb_frames", 0)) != FRAMES
        or Fraction(video["avg_frame_rate"]) != FPS
    ):
        raise ValueError("Expected 810 frames of 25 fps H.264 yuv420p at the experiment resolution")
    if not audio and len(streams) != 1:
        raise ValueError("Expected a silent driver with one video stream")
    if audio and (
        len(streams) != 2
        or streams[1]["codec_name"] != "aac"
        or streams[1]["sample_rate"] != "48000"
        or streams[1]["channels"] != 1
    ):
        raise ValueError("Expected one mono AAC track at 48 kHz")
    if any(
        float(s["start_time"]) != 0 or abs(float(s["duration"]) - FRAMES / FPS) > 0.0005
        for s in streams
    ):
        raise ValueError("Invalid stream start or duration")


def audio_hash(path):
    return (
        subprocess.check_output(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-i",
                str(path),
                "-map",
                "0:a",
                "-c",
                "copy",
                "-f",
                "hash",
                "-hash",
                "sha256",
                "-",
            ]
        )
        .decode()
        .strip()
    )


def verify(path, reference):
    validate(probe(path))
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-xerror",
            "-i",
            str(path),
            "-map",
            "0:v",
            "-map",
            "0:a",
            "-f",
            "null",
            "-",
        ],
        check=True,
    )
    if audio_hash(path) != audio_hash(reference):
        raise ValueError("Audio changed during remux")


@contextlib.contextmanager
def reader(path):
    import cv2

    cap = cv2.VideoCapture(str(path))
    try:
        if not cap.isOpened():
            raise ValueError(f"Cannot open {path}")
        yield cap
    finally:
        cap.release()


def frame(cap):
    ok, f = cap.read()
    if not ok:
        raise ValueError("Unexpected end of video")
    return f


@contextlib.contextmanager
def writer(path, *, size=SIZE, audio=None, crf=15, threads=8, locked=False):
    width, height = size
    cmd = [
        "ffmpeg",
        "-nostdin",
        "-v",
        "error",
        "-n",
        "-f",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-video_size",
        f"{width}x{height}",
        "-r",
        str(FPS),
        "-i",
        "-",
    ]
    if audio:
        cmd += [
            "-i",
            str(audio),
            "-map",
            "0:v",
            "-map",
            "1:a",
            "-map_metadata",
            "-1",
            "-c:a",
            "copy",
        ]
    else:
        cmd += ["-an"]
    cmd += ["-c:v", "libx264", "-crf", str(crf), "-threads", str(threads), "-pix_fmt", "yuv420p"]
    if locked:
        cmd += ["-x264-params", "keyint=1000:scenecut=0:ref=3"]
    if audio:
        cmd += ["-movflags", "+faststart"]
    with subprocess.Popen([*cmd, str(path)], stdin=subprocess.PIPE) as proc:
        with proc.stdin as pipe:
            yield pipe
        if proc.wait():
            raise RuntimeError("Failed to encode video")
