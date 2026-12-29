"""Generate two offline routing markers for demo, using only synthetic inputs."""

import argparse
import json
import shutil
import subprocess
import sys
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory

if __name__ == "__main__":
    sys.path.insert(0, str(Path(__file__).resolve().parents[3]))

from services.media.mock import MediaMock

# Only these literal filenames may reach the filesystem.
CLIPS = {
    "clip-t1": ("t1", "clip-t1.mp4", "red", 440),
    "clip-t2": ("t2", "clip-t2.mp4", "blue", 880),
}


def request_clips():
    service = MediaMock()
    clips = {}
    try:
        for turn in ("t1", "t2"):
            envelope = {"version": "0.1", "session_id": "demo", "turn_id": turn, "seq": 1}
            request = dict(
                **envelope,
                type="turn.start",
                avatar_id="fixture",
                speech={"mode": "asset", "audio_id": "fixture-01"},
            )
            if service.submit(request) != "accept":
                raise ValueError("MediaMock rejected fixture")
            service.advance(30)
            [reply] = service.drain()
            media_id = reply.get("media_id")
            if media_id not in CLIPS or CLIPS[media_id][0] != turn:
                raise ValueError("Unexpected media_id for demo turn")
            if reply != dict(
                **envelope,
                type="turn.ready",
                media_id=media_id,
                audio_owner="media",
                duration_ms=1800,
            ):
                raise ValueError("Unexpected fixture reply")
            _, name, color, hz = CLIPS[media_id]
            clips[media_id] = {
                "file": name,
                "duration_ms": reply["duration_ms"],
                "audio_owner": reply["audio_owner"],
                "tone_hz": hz,
                "dominant_color": color,
            }
        return clips
    finally:
        service.release("demo")


def encode(path, color, hz):
    video = f"color=c={color}:s=320x180:r=25:d=1.8"
    tone = f"sine=frequency={hz}:sample_rate=48000:duration=1.8"
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-f",
            "lavfi",
            "-i",
            video,
            "-f",
            "lavfi",
            "-i",
            tone,
            "-c:v",
            "libx264",
            "-threads:v",
            "1",
            "-pix_fmt",
            "yuv420p",
            "-c:a",
            "aac",
            "-movflags",
            "+faststart",
            path,
        ],
        check=True,
    )


def build(out):
    clips = request_clips()
    out.mkdir(mode=0o700, parents=True, exist_ok=True)
    with TemporaryDirectory(dir=out) as staging:
        for clip in clips.values():
            path = Path(staging) / clip["file"]
            encode(path, clip["dominant_color"], clip["tone_hz"])
            clip["sha256"] = sha256(path.read_bytes()).hexdigest()
        manifest = Path(staging) / "manifest.json"
        manifest.write_text(
            json.dumps({"version": "0.1", "clips": clips}, indent=2) + "\n", encoding="utf-8"
        )
        for clip in clips.values():
            (Path(staging) / clip["file"]).replace(out / clip["file"])
        manifest.replace(out / manifest.name)


if __name__ == "__main__":
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, required=True, help="private temporary directory")
    args = parser.parse_args()
    if not shutil.which("ffmpeg"):
        parser.error("ffmpeg missing, cabin clips cannot be generated")
    build(args.out.resolve())
