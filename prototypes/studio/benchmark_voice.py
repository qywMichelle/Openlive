"""Measure local Kokoro through Studio's actual segmented PCM encoder."""

import argparse
import base64
import json
from pathlib import Path
from time import perf_counter

import speech

SAMPLE = (
    "大家好，我是小麦！今天我们聊聊第一把机械键盘怎么选。先试手感，再看桌面空间，最后一起定预算。"
)


def measure(voice, clock=perf_counter):
    started = clock()
    first = None
    duration = 0.0
    end = 0
    for line in voice.stream(SAMPLE):
        received = clock()
        part = json.loads(line)
        if part.get("done"):
            if first is None or end != len(SAMPLE):
                break
            elapsed = received - started
            return {
                "first_pcm_ms": round((first - started) * 1000, 1),
                "elapsed_ms": round(elapsed * 1000, 1),
                "audio_ms": round(duration * 1000, 1),
                "rtf": round(elapsed / duration, 3),
            }
        if part.get("failed") or part.get("start") != end:
            break
        data = base64.b64decode(part["pcm"], validate=True)
        if not data or len(data) % 2 or part["rate"] <= 0 or part["end"] <= end:
            break
        if first is None:
            first = received
        end = part["end"]
        duration += len(data) / (2 * part["rate"])
    raise RuntimeError("Incomplete Kokoro audio stream")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--models", type=Path, default=speech.MODELS)
    speech.MODELS = parser.parse_args().models.expanduser().resolve()
    model = speech.MODELS / speech.KOKORO / "model.onnx"
    if not model.is_file():
        raise FileNotFoundError(model)
    started = perf_counter()
    voice = speech.Speech("kokoro", speech.kokoro())
    load_ms = round((perf_counter() - started) * 1000, 1)
    print(json.dumps({"load_ms": load_ms, "first": measure(voice), "warm": measure(voice)}))


if __name__ == "__main__":
    main()
