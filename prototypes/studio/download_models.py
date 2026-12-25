"""Download pinned, verified assets into the local Studio model cache."""

import argparse
import hashlib
import tarfile
import tempfile
from pathlib import Path
from urllib.request import urlopen

from cast import CAST

ROOT = Path.home() / ".cache" / "openlive" / "models"
QWEN = "Qwen3-TTS-12Hz-1.7B-CustomVoice"
REVISION = "0c0e3051f131929182e2c023b9537f8b1c68adfe"
KOKORO = "kokoro-multi-lang-v1_1"
AVATAR_URL = (
    "https://raw.githubusercontent.com/pixiv/ChatVRM/"
    "b542aa00e19dccf9fc48ba340cf7eee011d2329a/public/AvatarSample_B.vrm"
)
KOKORO_URL = f"https://github.com/k2-fsa/sherpa-onnx/releases/download/tts-models/{KOKORO}.tar.bz2"


def download(url, name, digest):
    path = ROOT / name
    if path.exists():
        with path.open("rb") as source:
            if hashlib.file_digest(source, "sha256").hexdigest() == digest:
                return path
        raise ValueError(f"Unexpected local file, please check {path}")
    print(f"Downloading {name}", flush=True)
    path.parent.mkdir(parents=True, exist_ok=True)
    h = hashlib.sha256()
    with tempfile.TemporaryDirectory(dir=ROOT) as folder:
        tmp = Path(folder) / "download"
        with urlopen(url, timeout=90) as source, tmp.open("wb") as out:
            while chunk := source.read(1024 * 1024):
                h.update(chunk)
                out.write(chunk)
        if h.hexdigest() != digest:
            raise ValueError(f"Checksum mismatch for {name}")
        tmp.rename(path)
    return path


def install(name):
    if name == "avatar":
        download(
            AVATAR_URL,
            "avatar.vrm",
            "ffbd8c92a9e67c0a948f69c7a2eec91e5c282c9ae70e9184309fc164d74cbc27",
        )
    if name == "cast":
        for key, (_, url, digest) in CAST.items():
            download(url, f"cast/{key}.vrm", digest)
    if name == "kokoro":
        archive = download(
            KOKORO_URL,
            "kokoro.tar.bz2",
            "b78e1ac42b852e839cceaafbe88f66806bf5860992d1d7b9a3f2ad1198427aed",
        )
        if not (ROOT / KOKORO).exists():
            with tempfile.TemporaryDirectory(dir=ROOT) as folder, tarfile.open(archive) as tar:
                tar.extractall(folder, filter="data")
                (Path(folder) / KOKORO).rename(ROOT / KOKORO)
    if name == "qwen":
        hashes = Path(__file__).parent / "voice/qwen.sha256"
        for row in hashes.read_text().splitlines():
            digest, filename = row.split()
            url = f"https://huggingface.co/Qwen/{QWEN}/resolve/{REVISION}/{filename}"
            download(url, f"{QWEN}/{filename}", digest)


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("models", nargs="+", choices=("avatar", "cast", "kokoro", "qwen"))
    for item in parser.parse_args().models:
        install(item)
