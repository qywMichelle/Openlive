"""Synthetic packs only. No real ffmpeg, images, or cloud services."""

import unittest
from hashlib import sha256
from unittest.mock import patch

import cabin_motion
import local
from fastapi.testclient import TestClient

MOVIE = b"synthetic"
ORIGIN = "http://127.0.0.1:8111"


class MotionTests(unittest.TestCase):
    def test_unknown_inputs_never_reach_ffmpeg(self):
        with patch.object(cabin_motion, "_decode") as decode, self.assertRaises(ValueError):
            cabin_motion.build(MOVIE)
        decode.assert_not_called()

    def test_fixed_frame_count_and_no_audio_track(self):
        image = b"\xff\xd8\xff\xd9"
        pcm = b"\x10\x00" * 960
        with (
            patch.object(cabin_motion, "COUNT", 1),
            patch.object(cabin_motion, "C4_SHA256", sha256(MOVIE).hexdigest()),
            patch.object(cabin_motion, "_decode", side_effect=[pcm, image, pcm, b""]),
        ):
            data = cabin_motion.build(MOVIE)
            self.assertEqual(data, b"OLM1\x00\x10\0\0\0\4" + image)
            with self.assertRaises(ValueError):
                cabin_motion.build(MOVIE)

    def test_opt_in_and_same_origin_only(self):
        with (
            patch.object(local.cabin_media, "load_c4", return_value=MOVIE),
            patch.object(cabin_motion, "build", return_value=b"samples") as build,
        ):
            args = {"cabin": True, "c4_source": "example"}
            path = "/cabin-motion.bin"
            with TestClient(local.create_app(**args), base_url=ORIGIN) as client:
                self.assertEqual(client.get(path).status_code, 404)
                build.assert_not_called()
            app = local.create_app(**args, presence=True)
            with TestClient(app, base_url=ORIGIN) as client:
                self.assertTrue(client.get("/api/brain").json()["cabinMotion"])
                self.assertEqual(client.get(path).status_code, 403)
                for site in ("cross-site", "same-site", "none"):
                    self.assertEqual(
                        client.get(path, headers={"sec-fetch-site": site}).status_code, 403
                    )
                res = client.get(path, headers={"sec-fetch-site": "same-origin"})
                self.assertEqual(res.content, b"samples")
                self.assertEqual(res.headers["cache-control"], "no-store")
            build.assert_called_once_with(MOVIE)

    def test_missing_decoder_preserves_opening(self):
        with (
            patch.object(local.cabin_media, "load_c4", return_value=MOVIE),
            patch.object(cabin_motion, "build", side_effect=ValueError),
        ):
            app = local.create_app(cabin=True, c4_source="example", presence=True)
            with TestClient(app, base_url=ORIGIN) as client:
                caps = client.get("/api/brain").json()
                self.assertTrue(caps["c4"])
                self.assertFalse(caps["cabinMotion"])
                self.assertEqual(client.get("/cabin-motion.bin").status_code, 404)
