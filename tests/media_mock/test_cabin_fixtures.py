"""Check the decoded signals independently of the generator and its manifest."""

import json
import runpy
import shutil
import subprocess
import sys
from array import array
from fractions import Fraction
from hashlib import sha256
from itertools import pairwise
from pathlib import Path
from struct import iter_unpack

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / "tests/media_mock/fixtures/build.py"
EXPECTED = {
    "clip-t1": ("clip-t1.mp4", "red", 440),
    "clip-t2": ("clip-t2.mp4", "blue", 880),
}


def generate(out):
    subprocess.run([sys.executable, SCRIPT, "--out", out], cwd=ROOT, check=True)


@pytest.fixture(scope="module")
def originals(tmp_path_factory):
    for tool in ("ffmpeg", "ffprobe"):
        if not shutil.which(tool):
            pytest.skip(f"{tool} missing, cabin media and decoded signals unverified")
    out = tmp_path_factory.mktemp("cabin") / "media"
    generate(out)
    return out


@pytest.fixture
def media(originals, tmp_path):
    return shutil.copytree(originals, tmp_path / "media")


def ffmpeg(*args):
    return subprocess.check_output(["ffmpeg", "-nostdin", "-v", "error", "-xerror", *args])


def check_signals(path, color, hz):
    probe = subprocess.check_output(
        ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", path]
    )
    info = json.loads(probe)
    streams = info["streams"]
    assert sorted(s["codec_type"] for s in streams) == ["audio", "video"], "stream count"
    audio, video = sorted(streams, key=lambda s: s["codec_type"])
    assert (video["codec_name"], video["pix_fmt"]) == ("h264", "yuv420p")
    assert (video["width"], video["height"]) == (320, 180)
    assert Fraction(video["avg_frame_rate"]) == 25
    assert (audio["codec_name"], audio["sample_rate"]) == ("aac", "48000")
    for item in (info["format"], video, audio):
        assert float(item["duration"]) == pytest.approx(1.8, abs=0.001)

    # Reduce each whole frame to one RGB average, without duplicating dropped frames.
    pixels = ffmpeg(
        "-i",
        path,
        "-map",
        "0:v:0",
        "-vf",
        "scale=1:1:flags=area",
        "-fps_mode",
        "passthrough",
        "-pix_fmt",
        "rgb24",
        "-f",
        "rawvideo",
        "-",
    )
    assert len(pixels) == 45 * 3, "frame count"
    for red, green, blue in iter_unpack("BBB", pixels):
        target, other = (red, blue) if color == "red" else (blue, red)
        assert target > max(green, other) + 150, "wrong dominant color"

    pcm = array("h", ffmpeg("-i", path, "-map", "0:a:0", "-ac", "1", "-f", "s16le", "-"))
    if sys.byteorder != "little":
        pcm.byteswap()
    # An AAC decoder may return the padded tail of the last 1024-sample block.
    assert 86400 <= len(pcm) < 86400 + 1024, "sample count"
    for start in range(4800, 81600, 19200):
        window = pcm[start : start + 19200]
        assert max(window) - min(window) > 1000, "silent audio"
        crossings = [i for i, (a, b) in enumerate(pairwise(window)) if a <= 0 < b]
        assert len(crossings) >= 2, "no periodic signal"
        frequency = (len(crossings) - 1) * 48000 / (crossings[-1] - crossings[0])
        assert frequency == pytest.approx(hz, abs=1), "wrong tone"


def verify(out):
    manifest = json.loads((out / "manifest.json").read_text())
    assert manifest["version"] == "0.1"
    assert manifest["clips"].keys() == EXPECTED.keys()
    for key, (name, color, hz) in EXPECTED.items():
        entry = manifest["clips"][key]
        assert entry["file"] == name, "invalid filename"
        path = out / name
        assert not path.is_symlink(), "invalid filename"
        assert entry == {
            "file": name,
            "duration_ms": 1800,
            "audio_owner": "media",
            "sha256": sha256(path.read_bytes()).hexdigest(),
            "tone_hz": hz,
            "dominant_color": color,
        }
        check_signals(path, color, hz)


def rehash(out):
    path = out / "manifest.json"
    manifest = json.loads(path.read_text())
    for key, (name, _, _) in EXPECTED.items():
        manifest["clips"][key]["sha256"] = sha256((out / name).read_bytes()).hexdigest()
    path.write_text(json.dumps(manifest))


def test_demo(originals):
    assert {p.name for p in originals.iterdir()} == {"clip-t1.mp4", "clip-t2.mp4", "manifest.json"}
    verify(originals)


def test_rebuild(media):
    (media / "clip-t2.mp4").write_bytes(b"stale")
    (media / "manifest.json").write_text("{}")
    generate(media)
    verify(media)


def test_swapped_and_rehashed(media):
    first, second = media / "clip-t1.mp4", media / "clip-t2.mp4"
    old = first.read_bytes()
    first.write_bytes(second.read_bytes())
    second.write_bytes(old)
    rehash(media)
    with pytest.raises(AssertionError, match="wrong dominant color"):
        verify(media)


@pytest.mark.parametrize(
    ("audio", "reason"),
    [("t2", "wrong tone"), ("silence", "silent audio"), ("none", "stream count")],
)
def test_bad_soundtrack(media, audio, reason):
    video = media / "clip-t1.mp4"
    source, mapping = [], []
    if audio == "t2":
        source = ["-i", media / "clip-t2.mp4"]
        mapping = ["-map", "1:a", "-c:a", "copy"]
    elif audio == "silence":
        source = ["-f", "lavfi", "-i", "anullsrc=r=48000:cl=mono:d=1.8"]
        mapping = ["-map", "1:a", "-c:a", "aac"]
    altered = media.parent / "altered.mp4"
    ffmpeg("-i", video, *source, "-map", "0:v", "-c:v", "copy", *mapping, altered)
    altered.replace(video)
    rehash(media)
    with pytest.raises(AssertionError, match=reason):
        verify(media)


def test_truncated(media):
    path = media / "clip-t1.mp4"
    data = path.read_bytes()
    path.write_bytes(data[: len(data) // 2])
    with pytest.raises((subprocess.CalledProcessError, AssertionError)):
        check_signals(path, "red", 440)


@pytest.mark.parametrize("name", ["../clip-t1.mp4", "/clip-t1.mp4", "https://example.invalid/t1"])
def test_invalid_filename(media, name):
    path = media / "manifest.json"
    manifest = json.loads(path.read_text())
    manifest["clips"]["clip-t1"]["file"] = name
    path.write_text(json.dumps(manifest))
    with pytest.raises(AssertionError, match="invalid filename"):
        verify(media)


@pytest.mark.parametrize("bad_id", ["../outside", "clip-t1"])
def test_second_reply_cannot_redirect_output(tmp_path, monkeypatch, bad_id):
    monkeypatch.syspath_prepend(str(ROOT))
    from services.media.mock import MediaMock

    drain = MediaMock.drain
    seen = []

    def redirect(service):
        [reply] = drain(service)
        seen.append(reply["turn_id"])
        if reply["turn_id"] == "t2":
            reply["media_id"] = bad_id
        return [reply]

    monkeypatch.setattr(MediaMock, "drain", redirect)
    out = tmp_path / "media"
    with pytest.raises(ValueError, match="media_id"):
        runpy.run_path(str(SCRIPT))["build"](out)
    assert seen == ["t1", "t2"]
    assert not (out / "manifest.json").exists()
    assert not (tmp_path / "outside.mp4").exists()
