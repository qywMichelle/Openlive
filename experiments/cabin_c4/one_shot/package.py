"""Verify a driver against an independent WAV. No output is a C4 acceptance signal."""

import json
import subprocess
from fractions import Fraction

import numpy as np
from prepare import FPS, RATE, STEP, Plan, digest, fresh, pcm


def probe(path):
    return json.loads(
        subprocess.check_output(
            [
                "ffprobe",
                "-v",
                "error",
                "-show_streams",
                "-show_frames",
                "-show_entries",
                "frame=media_type,pts,duration",
                "-of",
                "json",
                str(path),
            ]
        )
    )


def video_track(info):
    (video,) = [s for s in info["streams"] if s["codec_type"] == "video"]
    frames = [f for f in info["frames"] if f["media_type"] == "video"]
    clock = Fraction(video["time_base"])
    if (
        not frames
        or Fraction(video["avg_frame_rate"]) != FPS
        or any(
            pts.get("pts") is None or pts["pts"] * clock != Fraction(i, FPS)
            for i, pts in enumerate(frames)
        )
    ):
        raise ValueError("Expected continuous 25 fps frames from zero")
    return video, len(frames)


def check_speech(master, wave):
    corr = np.corrcoef(wave[: len(master)], master)[0, 1]
    if not np.isfinite(corr) or corr < 0.95:
        raise ValueError("AAC differs from original speech")
    # Overall correlation can hide a missing last syllable before trailing silence.
    active = np.flatnonzero(np.abs(master.astype(np.int32)) > 32)
    if not len(active):
        raise ValueError("Silent source")
    end = active[-1] + 1
    window = slice(max(0, end - RATE // 10), end)
    if np.std(wave[window]) < 8 or np.std(master[window]) < 8:
        raise ValueError("Missing voiced tail")
    tail = np.corrcoef(wave[window], master[window])[0, 1]
    if not np.isfinite(tail) or tail < 0.95:
        raise ValueError("AAC tail differs from original speech")
    return corr, tail


def verify(path, master):
    info = probe(path)
    video, frames = video_track(info)
    plan = Plan.for_audio(len(master))
    duration = Fraction(plan.frames, FPS)
    if len(info["streams"]) != 2:
        raise ValueError("Expected exactly two streams")
    audio = info["streams"][1]
    if (
        frames != plan.frames
        or video["codec_name"] != "h264"
        or video["pix_fmt"] != "yuv420p"
        or audio["codec_name"] != "aac"
        or int(audio["sample_rate"]) != RATE
        or audio["channels"] != 1
        or any(
            s["start_pts"] != 0 or s["duration_ts"] * Fraction(s["time_base"]) != duration
            for s in (video, audio)
        )
    ):
        raise ValueError("Incomplete or misaligned driver")
    cursor = 0
    for frame in info["frames"]:
        if frame["media_type"] == "audio":
            if frame["pts"] != cursor:
                raise ValueError("Audio timestamp gap")
            cursor += frame["duration"]
    if cursor * Fraction(audio["time_base"]) != duration:
        raise ValueError("Audio tail mismatch")
    decoded = subprocess.check_output(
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
            "-f",
            "null",
            "-",
            "-map",
            "0:a",
            "-f",
            "s16le",
            "pipe:1",
        ]
    )
    wave = np.frombuffer(decoded, dtype="<i2")
    if len(wave) < frames * STEP or np.std(wave) < 32:
        raise ValueError("Missing or silent AAC")
    corr, tail = check_speech(master, wave)
    return {
        "kind": "driver_only",
        "frames": frames,
        "last_pts": (frames - 1) / FPS,
        "seconds": float(duration),
        "width": video["width"],
        "height": video["height"],
        "fps": FPS,
        "end_gap_ms": 0,
        "correlation": float(corr),
        "tail_correlation": float(tail),
        "sha256": digest(path),
    }


def package(raw, source, output):
    master = pcm(source)
    plan = Plan.for_audio(len(master))
    _, available = video_track(probe(raw))
    if available < plan.frames:
        raise ValueError("Insufficient decoded frames for complete speech")
    with fresh(output) as out:
        path = out / "driver.mp4"
        subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-xerror",
                "-i",
                str(raw),
                "-i",
                str(source),
                "-map",
                "0:v:0",
                "-map",
                "1:a:0",
                "-map_metadata",
                "-1",
                "-vf",
                f"trim=end_frame={plan.frames},setpts=PTS-STARTPTS",
                "-af",
                f"apad=whole_len={plan.frames * STEP},asetpts=PTS-STARTPTS",
                "-c:v",
                "libx264",
                "-pix_fmt",
                "yuv420p",
                "-threads",
                "2",
                "-c:a",
                "aac",
                "-b:a",
                "192k",
                "-movflags",
                "+faststart",
                str(path),
            ],
            check=True,
        )
        return verify(path, master)
