"""Build offline Studio speech from the same scripts and replies as the live scene."""

import json
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "studio"))
import speech  # noqa: E402


def main():
    speech.MODELS = Path(sys.argv[1]).resolve()
    voice = speech.Speech("kokoro", speech.kokoro())
    clips = {}
    for line in json.load(sys.stdin):
        stream = "".join(voice.stream(line))
        if not stream.endswith('{"done":true}\n'):
            raise RuntimeError("Local speech synthesis failed")
        clips[line] = stream
    Path(sys.argv[2]).write_text(json.dumps(clips, ensure_ascii=False), encoding="utf8")


if __name__ == "__main__":
    main()
