"""Local-only checks of the cabin cadence, playback route, and idle controls."""

import json
import unittest
from unittest.mock import patch

import local
import qs_idle
import speech
from fastapi.testclient import TestClient
from test_brain import QS

ORIGIN = "http://127.0.0.1:8111"
HEADERS = {"origin": ORIGIN, "x-openlive": "studio"}


class TurnTests(unittest.TestCase):
    def test_offsets_and_fallback(self):
        for text in [
            "大家好，先看驼色格纹，然后对比下流苏。",
            "长" * 47,
            "🧣看红线，细节很特别！",
            "，，一条红线。",
        ]:
            parts = list(speech.clauses(text))
            self.assertEqual("".join(s for _, s in parts), text)
            before = 0
            for end, piece in parts:
                self.assertEqual(text[before:end], piece)
                before = end

    def test_short_segments_only_for_opted_in_kokoro(self):
        text = "试试看深灰大衣，领口围得松一些，留一点红线在外面。"
        for name, short, n in [("kokoro", True, 3), ("kokoro", False, 1), ("Vivian", True, 1)]:
            voice = speech.Speech(name, lambda s: ([0.3] * 100, 24000))
            app = local.create_app(voice=voice, cabin=True)
            headers = HEADERS | ({"x-openlive-cadence": "cabin"} if short else {})
            with TestClient(app, base_url=ORIGIN) as c:
                response = c.post("/api/speech", headers=headers, json={"text": text})
                frames = [json.loads(row) for row in response.text.splitlines()]
                self.assertEqual(len(frames), n + 1)
                self.assertEqual(frames[-2]["end"], len(text))
                self.assertEqual(frames[-1], {"done": True})

    def test_media_and_stop_controls(self):
        model = qs_idle.WarmQS(QS)
        with patch.object(local.cabin_media, "load_c4", return_value=b"approved"):
            app = local.create_app(cabin=True, c4_source="fixture", cabin_model=model)
        with TestClient(app, base_url=ORIGIN) as c:
            data = c.get("/api/brain").json()
            self.assertTrue(data["c4"])
            self.assertEqual(data["qsIdle"]["state"], "idle")
            self.assertEqual(c.get("/cabin-c4.mp4").content, b"approved")
            self.assertEqual(
                c.get("/cabin-c4.mp4", headers={"sec-fetch-site": "cross-site"}).status_code, 403
            )
            stop = "/api/cabin/idle/stop"
            self.assertEqual(c.post(stop).status_code, 403)
            self.assertEqual(c.post(stop, headers=HEADERS).json()["state"], "stopped")

    def test_missing_media_leaves_voice_only(self):
        with patch.object(local.cabin_media, "load_c4", side_effect=ValueError):
            app = local.create_app(cabin=True, c4_source="missing")
        with TestClient(app, base_url=ORIGIN) as c:
            self.assertFalse(c.get("/api/brain").json()["c4"])
            self.assertEqual(c.get("/cabin-c4.mp4").status_code, 404)
            self.assertEqual(c.post("/api/cabin/idle/stop", headers=HEADERS).status_code, 404)
