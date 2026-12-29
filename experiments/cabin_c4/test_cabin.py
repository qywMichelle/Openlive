"""CPU-only tests in the isolated experiment environment."""

import tempfile
import unittest
import wave
from pathlib import Path

import background
import drivers
import measure
import motion
import numpy as np
import voice
from video import FRAMES, private_output, validate


class CabinTest(unittest.TestCase):
    def test_fresh_output_only(self):
        with tempfile.TemporaryDirectory() as td:
            out = private_output(Path(td) / "new")
            with self.assertRaises(FileExistsError):
                private_output(out)
        with self.assertRaises(ValueError):
            private_output(Path(__file__).parent / "out")

    def test_voice_timing(self):
        stops = np.rint(motion.STOPS * 960).astype(int)
        lengths = iter(np.diff(np.r_[6720 - 4320, stops]) - 4320)
        samples = voice.assemble(lambda _: (np.ones(next(lengths) + 100), 24000))
        audio = np.frombuffer(samples, dtype="<i2")
        self.assertEqual(len(audio), FRAMES * 960)
        for end in stops:
            self.assertEqual(audio[end - 1], 32767)
            self.assertFalse(audio[end : end + 4320].any())
        with self.assertRaises(ValueError):
            voice.assemble(lambda _: (np.ones(1), 24000))

    def test_pad_master(self):
        with tempfile.TemporaryDirectory() as td:
            src = Path(td) / "master.wav"
            dst = Path(td) / "other.wav"
            samples = b"\x01\x02" * 1555200
            with wave.open(str(src), "wb") as w:
                w.setparams((1, 2, 48000, 0, "NONE", ""))
                w.writeframes(samples)
            drivers.prepare(src, dst)
            with wave.open(str(dst)) as w:
                self.assertEqual(w.readframes(2000000), samples + bytes(6 * 1920 * 2))
            with self.assertRaises(ValueError):
                drivers.prepare(dst, src)

    def test_device_selection(self):
        drivers.check_devices("0,2,5,6,7")
        for bad in ("", "0,1,2,3", "0,00,1,2,3", "０,1,2,3,4", "0,1,2,3,4,5"):
            with self.assertRaises(SystemExit):
                drivers.check_devices(bad)

    def test_audio_contract(self):
        video = {
            "width": 1280,
            "height": 720,
            "avg_frame_rate": "25/1",
            "nb_frames": "810",
            "duration": "32.4",
            "start_time": "0",
            "codec_name": "h264",
            "pix_fmt": "yuv420p",
        }
        audio = {
            "codec_name": "aac",
            "channels": 1,
            "sample_rate": "48000",
            "duration": "32.4",
            "start_time": "0",
        }
        validate([video, audio])
        validate([video], audio=False)
        with self.assertRaises(ValueError):
            validate([video, audio], audio=False)
        for wrong in [
            [video],
            [video, audio, audio],
            [video, dict(audio, duration="32")],
            [dict(video, nb_frames="809"), audio],
        ]:
            with self.assertRaises(ValueError):
                validate(wrong)

    def test_batch_anchors(self):
        p = {k: list(range(FRAMES)) for k in ["motion", "c_eyes_lst", "c_lip_lst"]}
        batches = list(motion.parts(p))
        self.assertEqual([b["n_frames"] for b in batches], [163] * 5)
        for k, expected in p.items():
            self.assertEqual([b[k][0] for b in batches], [0] * 5)
            self.assertEqual([i for b in batches for i in b[k][1:]], expected)

    def test_alignment_and_blink_intervals(self):
        self.assertEqual(motion.ranges([True, True, False, True]), [(0, 2), (3, 4)])
        raw = {"c_eyes_lst": np.ones((FRAMES, 2)), "c_lip_lst": np.ones(FRAMES)}
        with self.assertRaises(ValueError):
            motion.tune(raw, None, None, subtle=True)

    def test_foreground_and_fixed_set(self):
        plate = np.full((20, 24, 3), 50, dtype=np.uint8)
        mask = np.zeros((20, 24), dtype=np.uint8)
        mask[5:10, 5:10] = 255
        mask[5, 5] = 128
        for shade in [120, 200]:
            result = background.composite(np.full_like(plate, shade), plate, mask)
            np.testing.assert_array_equal(result[0], plate[0])
            self.assertEqual(result[7, 7, 0], shade)
            self.assertEqual(result[5, 5, 0], (shade + 50) // 2)

    def test_sleeve(self):
        rgb = np.zeros((720, 1280, 3), np.uint8)
        rgb[630:660, 965:995] = 210
        rgb[630:660, 1088:1150] = 210
        matte = background.foreground(rgb, np.zeros((720, 1280), np.uint8))
        self.assertEqual(matte[644, 977], 255)
        self.assertEqual(matte[644, 1099], 0)

    def test_detect_wall_drift(self):
        a = np.random.default_rng(420).integers(0, 256, size=(128, 128), dtype=np.uint8)
        b = np.roll(a, (7, -3), axis=(0, 1))
        np.testing.assert_allclose(measure.displacement(a, b, (30, 24, 64, 64)), [-3, 7], atol=0.05)

    def test_untrusted_weights_rejected_before_loading(self):
        with tempfile.TemporaryDirectory() as td:
            p = Path(td) / "model"
            p.write_bytes(b"not a model")
            with self.assertRaises(ValueError):
                background.model_at(p, "cpu")
