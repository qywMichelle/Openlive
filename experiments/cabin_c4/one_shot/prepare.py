"""AVA-12 CPU-only preflight. Never launch workers or publish a ready asset."""

import argparse
import hashlib
import json
import os
import shutil
import signal
import subprocess
import sys
import time
import wave
from contextlib import contextmanager
from dataclasses import dataclass
from pathlib import Path

import numpy as np
from PIL import Image

CABIN = Path(__file__).resolve().parents[1]
ROOT = CABIN.parents[1]
LINE = "配深灰大衣时，可以把浅驼色的一面翻到领口，留一条细红线在外面。"
RATE = 48000
FPS = 25
STEP = RATE // FPS
BLOCK = 48


@dataclass(frozen=True)
class Plan:
    samples: int
    frames: int
    clips: int

    @classmethod
    def for_audio(cls, samples):
        if samples <= 0:
            raise ValueError("Empty speech")
        frames = (samples + STEP - 1) // STEP
        return cls(samples, frames, (frames + 3 + BLOCK - 1) // BLOCK)


@contextmanager
def fresh(path):
    path = path.resolve()
    if path.is_relative_to(ROOT):
        raise ValueError("Use private storage outside the repository")
    path.mkdir(mode=0o700, exist_ok=False)
    try:
        yield path
    except BaseException:
        # Only the new directory owned by this invocation is eligible for cleanup.
        shutil.rmtree(path)
        raise


def digest(path):
    with path.open("rb") as stream:
        return hashlib.file_digest(stream, "sha256").hexdigest()


def check_weights(ckpt):
    count = 0
    for row in (CABIN / "models.sha256").read_text().splitlines():
        expected, name = row.split()
        relative = Path(name).relative_to("ckpt")
        if relative.parts[0] in {"LiveAvatar", "Wan2.2-S2V-14B"}:
            if digest(ckpt / relative) != expected:
                raise ValueError("Driver weight or configuration mismatch")
            count += 1
    if count != 18:
        raise ValueError("Incomplete driver manifest")


def check_image(image, reference):
    with Image.open(image) as im:
        if im.format != "PNG" or im.size != (1672, 941) or im.mode != "RGB" or im.n_frames != 1:
            raise ValueError("Unexpected cabin input")
        im.load()
    if digest(image) != digest(reference):
        raise ValueError("Not the original approved composition")


def pcm(path):
    with wave.open(str(path), "rb") as wav:
        if (wav.getframerate(), wav.getnchannels(), wav.getsampwidth()) != (RATE, 1, 2):
            raise ValueError("Expected 48 kHz mono PCM16")
        count = wav.getnframes()
        audio = np.frombuffer(wav.readframes(count), dtype="<i2")
    if not count or len(audio) != count or np.std(audio) < 32:
        raise ValueError("Missing, truncated or silent speech")
    return audio


def write_wav(path, samples, rate):
    with wave.open(str(path), "wb") as wav:
        wav.setparams((1, 2, rate, 0, "NONE", ""))
        wav.writeframes(samples.tobytes())


def synthesize(out, models):
    start = time.monotonic()
    sys.path.insert(0, str(ROOT / "prototypes/studio"))
    import speech

    speech.MODELS = models
    synth = speech.kokoro()
    loaded = time.monotonic()
    samples, rate = synth(LINE)
    spoken = time.monotonic()
    if not len(samples) or rate != 24000 or not np.isfinite(samples).all():
        raise ValueError("Invalid Kokoro result")
    write_wav(out / "source.wav", (np.clip(samples, -1, 1) * 32767).astype("<i2"), rate)
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-xerror",
            "-i",
            "source.wav",
            "-ar",
            str(RATE),
            "-c:a",
            "pcm_s16le",
            "master.wav",
        ],
        cwd=out,
        check=True,
    )
    if len(pcm(out / "master.wav")) != 2 * len(samples):
        raise ValueError("Resampling changed speech length")
    return {
        "load_s": loaded - start,
        "speech_s": spoken - loaded,
        "wav_s": time.monotonic() - spoken,
    }


def plan_driver(out, reference, repo, ckpt):
    check_image(out / "input.png", reference)
    master = pcm(out / "master.wav")
    plan = Plan.for_audio(len(master))
    padding = plan.clips * BLOCK * STEP - plan.samples
    write_wav(out / "drive.wav", np.pad(master, (0, padding)), RATE)
    drive = pcm(out / "drive.wav")
    if (
        len(drive) != plan.samples + padding
        or not np.array_equal(drive[: plan.samples], master)
        or drive[plan.samples :].any()
    ):
        raise ValueError("Driver padding mismatch")
    for name in (
        "minimal_inference/s2v_streaming_interact.py",
        "liveavatar/configs/s2v_causal_sft.yaml",
    ):
        if not (repo / name).is_file():
            raise ValueError("Missing local LiveAvatar entry or config")
    check_weights(ckpt)
    sys.path.insert(0, str(CABIN))
    import drivers

    # Inspect the inherited five-worker settings without invoking torchrun.
    command = drivers.command(repo.resolve(), ckpt.resolve(), drivers.EXPRESSIVE)
    command[command.index("--num_clip") + 1] = str(plan.clips)
    return plan, command


def prepare(args):
    with fresh(args.out) as out:
        shutil.copyfile(args.image, out / "input.png")
        check_image(out / "input.png", args.reference)
        timing = synthesize(out, args.models)
        start = time.monotonic()
        plan, command = plan_driver(out, args.reference, args.liveavatar, args.ckpt)
        return dict(
            status="cpu_preflight_only",
            **timing,
            verify_s=time.monotonic() - start,
            samples=plan.samples,
            seconds=plan.samples / RATE,
            frames=plan.frames,
            clips=int(command[command.index("--num_clip") + 1]),
            drive_samples=plan.clips * BLOCK * STEP,
            expected_frames=plan.clips * BLOCK - 3,
            master_sha256=digest(out / "master.wav"),
        )


def cancel(signum, frame):
    raise SystemExit(128 + signum)


if __name__ == "__main__":
    os.umask(0o077)
    os.environ["CUDA_VISIBLE_DEVICES"] = ""
    signal.signal(signal.SIGTERM, cancel)
    parser = argparse.ArgumentParser(description=__doc__)
    for flag in ["out", "image", "reference", "models", "liveavatar", "ckpt"]:
        parser.add_argument("--" + flag, required=True, type=Path)
    print(json.dumps(prepare(parser.parse_args())))
