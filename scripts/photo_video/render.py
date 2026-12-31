"""Private SSH stdio adapter, run from the operator's pinned AVA-19 directory."""

import base64
import fcntl
import io
import json
import os
import select
import signal
import subprocess
import sys
import tempfile
import threading
import wave
from contextlib import redirect_stdout
from pathlib import Path
from types import SimpleNamespace
from unittest.mock import patch

from PIL import Image

HERE = Path(__file__).resolve().parent
PROMPT = (
    "A single adult livestream presenter speaks directly to camera, natural lip motion, "
    "slight nods and gentle blinking. Preserve the face, clothing, hands and background. "
    "Static camera, stable lighting."
)


def inputs(request, unused, run):
    import launch

    frame = base64.b64decode(request["image"], validate=True)
    with Image.open(io.BytesIO(frame)) as im:
        if im.format != "JPEG" or im.size != (1280, 720) or im.mode != "RGB":
            raise ValueError("Unexpected reference")
        im.save(run / "input.png")
    tracks = request["pcm"]
    if not 1 <= len(tracks) <= 6:
        raise ValueError("Bad track count")
    plans = []
    total = 0
    for i, track in enumerate(tracks):
        pcm = base64.b64decode(track, validate=True)
        total += len(pcm)
        if not 128 <= len(pcm) <= 15 * 48000 or len(pcm) % 2 or total > 60 * 48000:
            raise ValueError("Bad track length")
        raw = subprocess.check_output(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-xerror",
                "-f",
                "s16le",
                "-ar",
                "24000",
                "-ac",
                "1",
                "-i",
                "pipe:0",
                "-ar",
                "48000",
                "-f",
                "s16le",
                "pipe:1",
            ],
            input=pcm,
            timeout=10,
        )
        if len(raw) != 2 * len(pcm):
            raise ValueError("Resample failed")
        plan = launch.Plan.for_audio(len(raw) // 2)
        plans.append(plan)
        name = f"drive{i}.wav" if i else "drive.wav"
        with wave.open(str(run / name), "wb") as out:
            out.setparams((1, 2, 48000, 0, "NONE", ""))
            out.writeframes(raw.ljust(plan.clips * 48 * 3840, b"\0"))
    (run / "plan.json").write_text(json.dumps([(p.frames, p.clips) for p in plans]))
    return plans[0]


def watch_disconnect(done):
    # Client keeps stdin open until the complete response. Stop only this invocation.
    while not done.is_set():
        if select.select([sys.stdin], [], [], 0.5)[0] and not done.is_set():
            os.kill(os.getpid(), signal.SIGTERM)
            return


def main():
    os.umask(0o077)
    frames = Path.cwd() / "experiments/cabin_c4/frames"
    sys.path.insert(0, str(frames))
    os.environ["PHOTO_FRAMES"] = str(frames)
    import launch

    line = sys.stdin.buffer.readline(5_500_000)
    if not line.endswith(b"\n"):
        raise ValueError("Incomplete batch")
    request = json.loads(line)
    with (
        (HERE / ".lock").open("a") as lock,
        tempfile.TemporaryDirectory(prefix="studio-photo-", dir=Path.cwd().parent) as folder,
    ):
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        run = Path(folder) / "run"
        args = SimpleNamespace(
            src=request,
            reference=None,
            out=run,
            liveavatar=Path("LA"),
            ckpt=Path("ckpt"),
            port=0,
            seconds=420,
        )
        signal.signal(signal.SIGTERM, launch.interrupt)
        signal.signal(signal.SIGHUP, launch.interrupt)
        done = threading.Event()
        threading.Thread(target=watch_disconnect, args=(done,), daemon=True).start()
        try:
            with (
                redirect_stdout(sys.stderr),
                patch.object(launch, "inputs", inputs),
                patch.object(launch, "HERE", HERE),
                patch.object(launch.drivers, "EXPRESSIVE", PROMPT),
            ):
                launch.main(args)
        finally:
            done.set()
        videos = [(run / f"{i}.mp4") for i in range(len(request["pcm"]))]
        if sum(p.stat().st_size for p in videos) > 32_000_000:
            raise ValueError("Output too large")
        response = [base64.b64encode(p.read_bytes()).decode() for p in videos]
    print(json.dumps(response), flush=True)


if __name__ == "__main__":
    main()
