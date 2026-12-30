"""Local, silent motion samples from the verified C4 recording. Never accept browser input."""

import math
import struct
import subprocess
from hashlib import sha256

from cabin_media import C4_SHA256

COUNT = 810
SAMPLES = 960


def _decode(movie, *options):
    return subprocess.run(
        [
            "ffmpeg",
            "-v",
            "error",
            "-nostdin",
            "-protocol_whitelist",
            "pipe",
            "-i",
            "pipe:0",
            *options,
            "pipe:1",
        ],
        input=movie,
        stdout=subprocess.PIPE,
        stderr=subprocess.DEVNULL,
        check=True,
        timeout=20,
    ).stdout


def build(movie):
    """Only the intensity envelope and complete, unmodified poses leave this module."""
    if sha256(movie).hexdigest() != C4_SHA256:
        raise ValueError("Expected the approved C4")
    try:
        pcm = _decode(movie, "-vn", "-ar", "24000", "-ac", "1", "-f", "s16le")
        images = _decode(
            movie,
            "-an",
            "-vf",
            "scale=960:540",
            "-pix_fmt",
            "yuvj420p",
            "-c:v",
            "mjpeg",
            "-q:v",
            "5",
            "-f",
            "mjpeg",
        )
    except (OSError, subprocess.SubprocessError) as error:
        raise ValueError("Motion samples unavailable") from error
    if len(pcm) < COUNT * SAMPLES * 2 or images.count(b"\xff\xd9") != COUNT:
        raise ValueError("Truncated C4")
    pack = bytearray(b"OLM1")
    start = 0
    for n in range(COUNT):
        end = images.index(b"\xff\xd9", start) + 2
        if not images.startswith(b"\xff\xd8", start) or not 4 <= end - start <= 131072:
            raise ValueError("Invalid frame")
        samples = struct.unpack_from("<960h", pcm, n * SAMPLES * 2)
        rms = math.sqrt(sum(v * v for v in samples) / SAMPLES)
        pack.extend(struct.pack("!HI", round(rms), end - start))
        pack.extend(images[start:end])
        start = end
    return bytes(pack)
