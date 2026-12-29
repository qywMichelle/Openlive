"""The local HTTP and PCM contract must work without loading a speech model."""

import base64
import json
import unittest
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import Mock, patch

import download_models
import local
import speech
from fastapi.testclient import TestClient

ADDRESS = "127.0.0.1:8113"
ORIGIN = f"http://{ADDRESS}"


class SpeechTests(unittest.TestCase):
    def setUp(self):
        self.synth = Mock(return_value=([0, -1, 1], 24000))
        self.voice = speech.Speech("mock", self.synth)
        app = local.create_app(None, None, voice=self.voice, address=ADDRESS)
        self.client = self.enterContext(
            TestClient(app, base_url=ORIGIN, headers={"Origin": ORIGIN, "X-OpenLive": "studio"})
        )

    def test_offline_speech_does_not_enable_remote_requests(self):
        caps = self.client.get("/api/brain").json()
        self.assertFalse(caps["online"])
        self.assertEqual(caps["voice"], "mock")
        for route in ["decide", "research"]:
            self.assertEqual(self.client.post("/api/" + route).status_code, 404)
        for name in ["local.py", "speech.py", "download_models.py", "voice/qwen.sha256"]:
            self.assertEqual(self.client.get("/" + name).status_code, 404)
        for header in [{"origin": "null"}, {"host": "example.com"}, {"x-openlive": "other"}]:
            response = self.client.post("/api/speech", json={"text": "你好"}, headers=header)
            self.assertEqual(response.status_code, 403)
        self.synth.assert_not_called()

    def test_product_requires_bundle_voice_and_local_asset(self):
        with TemporaryDirectory() as tmp, patch.object(local, "ROOT", Path(tmp)):
            dist = Path(tmp) / "dist"
            dist.mkdir()
            model = dist / "cloud75.glb"
            for bundle, asset, voice in [(0, 1, 1), (1, 0, 1), (1, 1, 0), (1, 1, 1)]:
                if bundle:
                    (dist / "avatar.js").touch()
                if asset:
                    model.write_bytes(b"keyboard")
                else:
                    model.unlink(missing_ok=True)
                app = local.create_app(
                    None, None, voice=self.voice if voice else None, address=ADDRESS
                )
                with TestClient(app, base_url=ORIGIN) as client:
                    caps = client.get("/api/brain").json()
                    response = client.get("/cloud75.glb")
                    if bundle and asset and voice:
                        self.assertEqual(caps["product"], "cloud75")
                        self.assertEqual(response.content, b"keyboard")
                        self.assertEqual(response.headers["content-type"], "model/gltf-binary")
                        model.unlink()
                        self.assertEqual(client.get("/cloud75.glb").status_code, 404)
                    else:
                        self.assertNotIn("product", caps)
                        self.assertEqual(response.status_code, 404)
                    self.assertEqual(client.get("/other.glb").status_code, 404)

    def test_cabin_requires_explicit_local_opt_in(self):
        with TemporaryDirectory() as tmp, patch.object(local, "ROOT", Path(tmp)):
            root = Path(tmp)
            (root / "index.html").write_text("regular")
            (root / "dist").mkdir()
            private = root / "dist/cabin.html"
            private.write_text("cabin")
            for opt_in, voice, expected in [
                (False, self.voice, "regular"),
                (True, None, "regular"),
                (True, self.voice, "cabin"),
            ]:
                app = local.create_app(None, None, voice=voice, address=ADDRESS, cabin=opt_in)
                with TestClient(app, base_url=ORIGIN) as client:
                    self.assertEqual(client.get("/").text, expected)
                    self.assertEqual(client.get("/dist/cabin.html").status_code, 404)
                    self.assertEqual(client.get("/cabin.html").status_code, 404)
                    self.assertEqual(client.get("/", headers={"host": "invalid"}).status_code, 403)
            private.unlink()
            with TestClient(app, base_url=ORIGIN) as client:
                self.assertEqual(client.get("/").text, "regular")

    def test_cabin_entry_and_product_with_offline_model_and_port_override(self):
        with (
            TemporaryDirectory() as tmp,
            patch.object(local, "ROOT", Path(tmp)),
            patch.object(local.speech, "kokoro"),
            patch.object(local.uvicorn, "run") as run,
        ):
            root = Path(tmp)
            (root / "index.html").write_text("regular")
            dist = root / "dist"
            dist.mkdir()
            (dist / "avatar.js").touch()
            (dist / "cloud75.glb").write_bytes(b"keyboard")
            (dist / "cabin.html").write_text("private")
            for options, port, home in [
                ([], 8113, "regular"),
                (["--port", "8115"], 8115, "regular"),
                (["--cabin"], 8116, "private"),
                (["--cabin", "--port", "8117"], 8117, "private"),
            ]:
                local.main(["--voice", "kokoro", *options])
                self.assertEqual(run.call_args.kwargs["port"], port)
                self.assertEqual(run.call_args.kwargs["host"], "127.0.0.1")
                app = run.call_args.args[0]
                with TestClient(app, base_url=f"http://127.0.0.1:{port}") as client:
                    self.assertEqual(client.get("/").text, home)
                    caps = client.get("/api/brain").json()
                    self.assertEqual(caps["product"], "cloud75")
                    self.assertFalse(caps["online"])
                    self.assertNotIn("model", caps)
                    self.assertEqual(client.get("/dist/cabin.html").status_code, 404)
                    self.assertEqual(client.get("/cloud75.glb").content, b"keyboard")

    def test_cabin_cli_rejects_missing_inputs_before_loading_models(self):
        with (
            TemporaryDirectory() as tmp,
            patch.object(local, "ROOT", Path(tmp)),
            patch.object(local.speech, "kokoro") as synth,
            patch.object(local, "configured_model") as provider,
            patch("sys.stderr"),
        ):
            for options in ([], ["--voice", "kokoro"]):
                with self.assertRaises(SystemExit):
                    local.main(["--cabin", *options])
            synth.assert_not_called()
            provider.assert_not_called()

    def test_studio_scenery_is_local_to_the_avatar_bundle(self):
        assets = {"dusk.webp": "image/webp", "microphone.svg": "image/svg+xml"}
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            for name in assets:
                (root / name).write_bytes((local.ROOT / name).read_bytes())
            with patch.object(local, "ROOT", root):
                for built in [False, True]:
                    if built:
                        (root / "dist").mkdir()
                        (root / "dist/avatar.js").touch()
                    app = local.create_app(None, None, voice=self.voice, address=ADDRESS)
                    with TestClient(app, base_url=ORIGIN) as client:
                        for name, mime in assets.items():
                            response = client.get("/" + name)
                            if built:
                                self.assertEqual(response.headers["content-type"], mime)
                                self.assertEqual(response.content, (root / name).read_bytes())
                                (root / name).unlink()
                                self.assertEqual(client.get("/" + name).status_code, 404)
                            else:
                                self.assertEqual(response.status_code, 404)
                        self.assertEqual(client.get("/framing.mjs").status_code, 404)

    def test_cast_exposes_only_installed_presets_and_preserves_default(self):
        with TemporaryDirectory() as tmp:
            root = Path(tmp)
            (root / "dist").mkdir()
            (root / "dist/avatar.js").touch()
            (root / "cast").mkdir()
            (root / "avatar.vrm").write_bytes(b"default")
            (root / "cast/private.vrm").write_bytes(b"private")
            with patch.object(local, "ROOT", root), patch.object(speech, "MODELS", root):
                for installed in (False, True):
                    sample = root / "cast/sample-a.vrm"
                    if installed:
                        sample.write_bytes(b"guest")
                    app = local.create_app(None, None, voice=self.voice, address=ADDRESS)
                    with TestClient(app, base_url=ORIGIN) as client:
                        caps = client.get("/api/brain").json()
                        self.assertTrue(caps["avatar"])
                        self.assertEqual(client.get("/avatar.vrm").content, b"default")
                        self.assertEqual(client.get("/cast/private.vrm").status_code, 404)
                        self.assertEqual(client.get("/cast/sample-c.vrm").status_code, 404)
                        self.assertEqual(client.get("/cast.py").status_code, 404)
                        if installed:
                            self.assertEqual(list(caps["cast"]), ["sample-a"])
                            self.assertEqual(client.get("/cast/sample-a.vrm").content, b"guest")
                            sample.unlink()
                            self.assertEqual(client.get("/cast/sample-a.vrm").status_code, 404)
                        else:
                            self.assertNotIn("cast", caps)

    def test_cast_download_is_optional_and_checks_local_files(self):
        with TemporaryDirectory() as tmp, patch.object(download_models, "ROOT", Path(tmp)):
            root = Path(tmp)
            (root / "cast").mkdir()
            (root / "cast/sample-a.vrm").write_bytes(b"unrelated")
            with patch.object(download_models, "urlopen") as fetch:
                with self.assertRaisesRegex(ValueError, "Unexpected local file"):
                    download_models.install("cast")
                fetch.assert_not_called()
            self.assertFalse((root / "avatar.vrm").exists())
            self.assertEqual((root / "cast/sample-a.vrm").read_bytes(), b"unrelated")

    def test_input_limits(self):
        for data in [
            {},
            {"text": 2},
            {"text": "..."},
            {"text": "哈" * 181},
            {"text": "好", "id": 1},
        ]:
            self.assertEqual(self.client.post("/api/speech", json=data).status_code, 422)
        self.assertEqual(self.client.post("/api/speech", content=b" " * 2049).status_code, 413)
        self.synth.assert_not_called()

    def test_unicode_boundaries_and_signed_little_endian(self):
        text = "你好👋，今天讲键盘。先来试试手感！"
        response = self.client.post("/api/speech", json={"text": text})
        first, last, end = map(json.loads, response.text.splitlines())
        self.assertEqual(first["start"], 0)
        self.assertEqual(last["start"], first["end"])
        self.assertEqual(first["end"], text.index("。") + 1)
        self.assertEqual(last["end"], len(text))
        self.assertEqual(first["rate"], 24000)
        self.assertEqual(base64.b64decode(first["pcm"]), bytes([0, 0, 1, 128, 255, 127]))
        self.assertEqual(end, {"done": True})
        self.assertEqual("".join(c.args[0] for c in self.synth.call_args_list), text)

    def test_error_never_emits_success_or_provider_details(self):
        self.synth.side_effect = RuntimeError("private-detail")
        self.assertEqual(list(self.voice.stream("你好")), ['{"failed":true}\n'])
        self.assertFalse(self.voice.lock.locked())

    def test_new_turn_can_wait_for_outstanding_inference(self):
        with patch.object(self.voice, "lock") as lock:
            self.assertEqual(json.loads(list(self.voice.stream("继续"))[-1]), {"done": True})
            lock.acquire.assert_called_once_with(timeout=45)
            lock.release.assert_called_once()
