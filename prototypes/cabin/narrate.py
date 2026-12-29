"""Use the local Studio voice for the offline cabin show, without a network service."""

import json
import sys
import wave
from pathlib import Path

import numpy as np

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "studio"))
import speech  # noqa: E402


def main(models, output):
    speech.MODELS = models.resolve()
    synth = speech.kokoro()
    output.mkdir(parents=True, exist_ok=True)
    show = json.loads((HERE / "show.json").read_text())
    cues = []
    with wave.open(str(output / "narration.wav"), "wb") as audio:
        audio.setnchannels(1)
        audio.setsampwidth(2)
        for index, (_, _, lines) in enumerate(show):
            for i, line in enumerate(lines):
                samples, rate = synth(line)
                if not cues:
                    audio.setframerate(rate)
                if not len(samples) or rate != audio.getframerate():
                    raise ValueError("Invalid speech output")
                pcm = np.asarray(samples, dtype=np.float32).clip(-1, 1)
                cues.append([audio.tell() / rate, index, line])
                audio.writeframes((pcm * 32767).astype("<i2").tobytes())
                audio.writeframes(bytes(2 * int(rate * (0.48 if i else 0.17))))
        print(audio.tell() / rate)
    (output / "cues.json").write_text(json.dumps(cues, ensure_ascii=False))


if __name__ == "__main__":
    main(*map(Path, sys.argv[1:]))
