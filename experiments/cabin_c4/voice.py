"""Rebuild the eight-sentence cabin master using Studio's local Kokoro adapter."""

import argparse
import json
import subprocess
import sys
import wave
from pathlib import Path

import numpy as np
from motion import STOPS
from video import FPS, FRAMES, private_output

PROTOTYPES = Path(__file__).resolve().parents[2] / "prototypes"


def lines():
    show = json.loads((PROTOTYPES / "cabin/show.json").read_text(encoding="utf-8"))
    return [
        *show[0][2],
        "你看，靠近脸颊的这一块，颜色很浅。",
        "再往下看，深棕色的格子就露出来了。",
        "我最喜欢的，是格子里这几道细细的红线。",
        "远看不抢眼，走近一点，才看得清楚。",
        *show[-1][2],
    ]


def assemble(synthesize):
    samples = bytearray(6720 * 2)
    for i, (text, stop) in enumerate(zip(lines(), STOPS, strict=True)):
        audio, rate = synthesize(text)
        if rate != 24000:
            raise ValueError("Expected Kokoro at 24 kHz")
        # Kokoro varies slightly across runs. Align each sentence independently.
        target = round(stop * rate / FPS) - len(samples) // 2
        if abs(len(audio) - target) > rate * 0.04:
            raise ValueError(f"Sentence {i + 1} differs from the calibrated timing by over 40 ms")
        if len(audio) != target:
            x = np.arange(len(audio))
            audio = np.interp(np.linspace(0, x[-1], target), x, audio)
        samples.extend((np.clip(audio, -1, 1) * 32767).astype("<i2").tobytes())
        samples.extend(bytes(4320 * 2))
    samples.extend(bytes(FRAMES * 960 * 2 - len(samples)))
    return samples


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", type=Path, required=True)
    parser.add_argument("--out", type=Path, required=True)
    args = parser.parse_args()
    sys.path.insert(0, str(PROTOTYPES / "studio"))
    import speech

    speech.MODELS = args.models.resolve()
    out = private_output(args.out)
    samples = assemble(speech.kokoro())
    voice = out / "voice.wav"
    with wave.open(str(voice), "wb") as wav:
        wav.setparams((1, 2, 24000, 0, "NONE", ""))
        wav.writeframes(samples)
    subprocess.run(
        [
            "ffmpeg",
            "-nostdin",
            "-v",
            "error",
            "-i",
            str(voice),
            "-af",
            "aresample=48000,apad=whole_len=1555200",
            str(out / "master.wav"),
        ],
        check=True,
    )


if __name__ == "__main__":
    main()
