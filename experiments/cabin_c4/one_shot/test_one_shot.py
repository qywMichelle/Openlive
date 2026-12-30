"""CPU tests with synthetic pictures, tones and counters. No model is loaded."""

import signal
import subprocess
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

import numpy as np
import package
import prepare
from PIL import Image
from prepare import RATE, STEP, Plan, fresh, pcm, plan_driver, write_wav


def tone(count):
    x = np.arange(count) / RATE
    return (8200 * np.sin(2 * np.pi * 440 * x)).astype("<i2")


class Preflight(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.root = Path(self.temp.name)
        self.out = self.root / "out"
        self.master = self.root / "master.wav"
        self.reference = self.root / "reference.png"
        self.image = self.root / "input.png"

    def plan(self):
        return plan_driver(self.root, self.reference, self.root, self.root)

    def inputs(self):
        Image.new("RGB", (1672, 941), "blue").save(self.reference)
        self.image.write_bytes(self.reference.read_bytes())
        write_wav(self.master, tone(45 * STEP + 1), RATE)
        for name in [
            "minimal_inference/s2v_streaming_interact.py",
            "liveavatar/configs/s2v_causal_sft.yaml",
        ]:
            p = self.root / name
            p.parent.mkdir(parents=True)
            p.touch()

    def test_boundaries(self):
        with self.assertRaises(ValueError):
            Plan.for_audio(0)
        for samples, frames, clips in [
            (1, 1, 1),
            (45 * STEP, 45, 1),
            (45 * STEP + 1, 46, 2),
            (93 * STEP, 93, 2),
            (93 * STEP + 1, 94, 3),
            (304872, 159, 4),
        ]:
            self.assertEqual(Plan.for_audio(samples), Plan(samples, frames, clips))

    def test_preflight_rejects_invalid_inputs_before_workers(self):
        self.inputs()
        with patch("subprocess.Popen") as start, patch("prepare.check_weights") as verify:
            self.image.write_bytes(b"bad")
            with self.assertRaises(OSError):
                self.plan()
            Image.new("RGB", (1672, 941), "red").save(self.image)
            with self.assertRaises(ValueError):
                self.plan()
            self.image.write_bytes(self.reference.read_bytes())
            self.master.unlink()
            with self.assertRaises(FileNotFoundError):
                self.plan()
            for data, rate in [
                (tone(0), RATE),
                (np.zeros(100, dtype="<i2"), RATE),
                (tone(4000), 24000),
            ]:
                write_wav(self.master, data, rate)
                with self.assertRaises(ValueError):
                    self.plan()
            write_wav(self.master, tone(3200), RATE)
            self.master.write_bytes(self.master.read_bytes()[:-200])
            with self.assertRaises(ValueError):
                self.plan()
            verify.assert_not_called()
            start.assert_not_called()

    def test_bad_weight_before_workers(self):
        self.inputs()
        weight = self.root / "LiveAvatar/liveavatar.safetensors"
        weight.parent.mkdir()
        weight.write_bytes(b"not a weight")
        with patch("subprocess.Popen") as start, self.assertRaisesRegex(ValueError, "weight"):
            try:
                self.plan()
            finally:
                start.assert_not_called()

    def test_plan_only(self):
        self.inputs()
        with patch("prepare.check_weights"), patch("subprocess.Popen") as start:
            plan, cmd = self.plan()
            self.assertIn("--nproc-per-node=5", cmd)
            self.assertEqual(cmd[cmd.index("--num_clip") + 1], "2")
            start.assert_not_called()
        drive = pcm(self.root / "drive.wav")
        self.assertEqual(len(drive), 96 * STEP)
        np.testing.assert_array_equal(drive[: plan.samples], pcm(self.master))
        self.assertFalse(drive[plan.samples :].any())

    def test_reuse_refused(self):
        with fresh(self.out) as path:
            self.assertEqual(path.stat().st_mode & 0o777, 0o700)
            keep = path / "keep"
            keep.touch()
        with self.assertRaises(FileExistsError), fresh(self.out):
            self.fail()
        self.assertTrue(keep.is_file())
        with self.assertRaises(ValueError), fresh(Path(__file__).parent / "private"):
            self.fail()

    def test_cancellation_removes_only_new_run(self):
        self.master.touch()
        with self.assertRaises(SystemExit), fresh(self.out) as path:
            (path / "partial").touch()
            prepare.cancel(signal.SIGTERM, None)
        self.assertFalse(self.out.exists())
        self.assertTrue(self.master.exists())

    def test_last_voiced_window_missing(self):
        master = tone(3 * RATE)
        master[-RATE // 5 :] = 0
        cut = master.copy()
        cut[-RATE // 4 :] = 0
        self.assertGreater(np.corrcoef(master, cut)[0, 1], 0.95)
        with self.assertRaisesRegex(ValueError, "tail"):
            package.check_speech(master, cut)

    def test_end_of_speech_and_short_driver(self):
        raw = self.root / "raw.mp4"
        subprocess.run(
            [
                "ffmpeg",
                "-nostdin",
                "-v",
                "error",
                "-f",
                "lavfi",
                "-i",
                "testsrc2=s=160x90:r=25:d=1.8",
                "-f",
                "lavfi",
                "-i",
                "sine=frequency=880:duration=1.8",
                "-c:v",
                "libx264",
                "-threads",
                "1",
                "-c:a",
                "aac",
                str(raw),
            ],
            check=True,
        )
        write_wav(self.master, tone(45 * STEP + 1), RATE)
        with self.assertRaisesRegex(ValueError, "Insufficient"):
            package.package(raw, self.master, self.out)
        self.assertFalse(self.out.exists())
        write_wav(self.master, tone(42 * STEP + 600), RATE)
        report = package.package(raw, self.master, self.out)
        self.assertEqual(report["frames"], 43)
        self.assertEqual(report["last_pts"], 42 / 25)
        self.assertEqual(report["end_gap_ms"], 0)
        self.assertGreater(report["correlation"], 0.98)
        self.assertEqual(report["kind"], "driver_only")

    def test_pts_gap(self):
        info = {
            "streams": [{"codec_type": "video", "avg_frame_rate": "25/1", "time_base": "1/25"}],
            "frames": [{"media_type": "video", "pts": p} for p in (0, 2)],
        }
        with self.assertRaises(ValueError):
            package.video_track(info)


if __name__ == "__main__":
    unittest.main()
