"""Exercise the private batch boundary with fake audio and a local stdio peer."""

import asyncio
import base64
import json
import sys
import unittest
from contextlib import redirect_stderr
from io import StringIO
from unittest.mock import Mock, patch

import local
import program_video as video
from fastapi.testclient import TestClient

ORIGIN = "http://127.0.0.1:8111"
HEADERS = {"origin": ORIGIN, "x-openlive": "studio"}
PATH = "/api/program/video"
PCM = base64.b64encode(bytes(4800)).decode()
MP4 = base64.b64encode(b"0000ftypisom").decode()
INPUT = {"image": "/9j/AA==", "consent": True, "lines": ["今天聊一聊。"]}


def stream(text, *, short):
    assert short
    yield json.dumps({"rate": 24000, "pcm": PCM, "start": 0, "end": len(text)}) + "\n"
    yield '{"done":true}\n'


class ProgramVideoTests(unittest.TestCase):
    def setUp(self):
        self.voice = Mock()
        self.voice.name = "kokoro"
        self.voice.stream = stream
        app = local.create_app(voice=self.voice, program_renderer=["fake"])
        self.client = TestClient(app, base_url=ORIGIN)

    def test_default_off_and_origin_required(self):
        other = TestClient(local.create_app(), base_url=ORIGIN)
        self.assertNotIn("programVideo", other.get("/api/brain").json())
        self.assertEqual(other.post(PATH, headers=HEADERS, json=INPUT).status_code, 404)
        self.assertTrue(self.client.get("/api/brain").json()["programVideo"])
        self.assertEqual(self.client.post(PATH, json=INPUT).status_code, 403)
        with self.assertRaises(ValueError):
            local.create_app(program_renderer=["fake"])

    def test_reject_before_render(self):
        with patch.object(video, "render") as render:
            for override in [
                {"consent": 1},
                {"consent": False},
                {"lines": ["a"] * 7},
                {"lines": [" "]},
                {"image": "!!!"},
                {"lines": ["一" * 161]},
                {"command": "any"},
            ]:
                r = self.client.post(PATH, headers=HEADERS, json=INPUT | override)
                self.assertEqual(r.status_code, 422)
            r = self.client.post(PATH, headers=HEADERS, content=b"x" * 1_500_001)
            self.assertEqual(r.status_code, 413)
            render.assert_not_called()

    def test_only_sends_frame_and_pcm_and_returns_identical_audio(self):
        with patch.object(video, "render", return_value=[MP4]) as render:
            r = self.client.post(PATH, headers=HEADERS, json=INPUT)
            self.assertEqual(r.status_code, 200)
            render.assert_awaited_once_with(["fake"], {"image": INPUT["image"], "pcm": [PCM]})
            text = INPUT["lines"][0]
            self.assertEqual(
                r.json()["clips"],
                [{"text": text, "audio": "".join(stream(text, short=True)), "video": MP4}],
            )

    def test_incomplete_or_invalid_output_fails_closed(self):
        with patch.object(video, "render", side_effect=[[], ["bad"], OSError("private error")]):
            for _ in range(3):
                r = self.client.post(PATH, headers=HEADERS, json=INPUT)
                self.assertEqual(r.status_code, 503)
                self.assertNotIn("private", r.text)

    def test_private_stdio_framing(self):
        command = [
            sys.executable,
            "-c",
            "import sys; print(sys.stdin.readline().strip(),flush=True)",
        ]
        self.assertEqual(asyncio.run(video.render(command, {"pcm": [PCM]})), {"pcm": [PCM]})

    def test_cli_requires_explicit_local_vision_and_kokoro(self):
        with redirect_stderr(StringIO()), self.assertRaises(SystemExit):
            local.main(["--program-renderer", sys.executable])

    def test_disconnect_cancels_active_batch(self):
        async def run():
            from fastapi import FastAPI, HTTPException

            app = FastAPI()
            video.register(app, self.voice, ["fake"])
            started = asyncio.Event()
            stopped = asyncio.Event()

            async def renderer(*_):
                started.set()
                try:
                    await asyncio.Event().wait()
                finally:
                    stopped.set()

            async def body():
                yield json.dumps(INPUT).encode()

            async def receive():
                await started.wait()
                return {"type": "http.disconnect"}

            request = Mock(stream=body, receive=receive)
            with (
                patch.object(video, "render", renderer),
                self.assertRaises(HTTPException) as caught,
            ):
                await asyncio.wait_for(app.routes[-1].endpoint(request), 2)
            self.assertEqual(caught.exception.status_code, 499)
            self.assertTrue(stopped.is_set())

        asyncio.run(run())
