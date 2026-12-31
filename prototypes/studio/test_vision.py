"""No photos, credentials, network connections or native dependencies required."""

import subprocess
import unittest
from unittest.mock import Mock, patch

import local
import vision
from fastapi.testclient import TestClient

HEADERS = {"origin": "http://127.0.0.1:8111", "x-openlive": "studio", "content-type": "image/jpeg"}
PHOTO = b"\xff\xd8\xfffixture\xff\xd9"
PATH = "/api/program/vision"


class VisionTests(unittest.TestCase):
    def setUp(self):
        self.client = TestClient(local.create_app(local_vision=True), base_url=HEADERS["origin"])

    def test_vision_off_by_default_and_scoped_to_loopback(self):
        other = TestClient(local.create_app(), base_url=HEADERS["origin"])
        self.assertNotIn("programVision", other.get("/api/brain").json())
        self.assertEqual(other.post(PATH, headers=HEADERS, content=PHOTO).status_code, 404)
        self.assertTrue(self.client.get("/api/brain").json()["programVision"])
        with patch.object(vision, "inspect_photo") as helper:
            for override in [
                {"origin": "http://other"},
                {"host": "other"},
                {"x-openlive": "other"},
            ]:
                response = self.client.post(PATH, headers=HEADERS | override, content=PHOTO)
                self.assertEqual(response.status_code, 403)
            helper.assert_not_called()

    def test_bad_and_oversized_bodies_are_rejected_before_processing(self):
        with patch.object(vision, "inspect_photo") as helper:
            for data, status in [(b"invalid", 422), (PHOTO[:-2], 422), (b"x" * 144001, 413)]:
                self.assertEqual(
                    self.client.post(PATH, headers=HEADERS, content=data).status_code, status
                )
            response = self.client.post(
                PATH, headers=HEADERS | {"content-type": "text/plain"}, content=PHOTO
            )
            self.assertEqual(response.status_code, 415)
            helper.assert_not_called()

    def test_uses_stdin_only_and_never_calls_the_text_model(self):
        provider = Mock()
        provider.name = "test"
        client = TestClient(
            local.create_app(local_vision=True, program_model=provider), base_url=HEADERS["origin"]
        )
        with patch.object(vision.subprocess, "run") as run:
            run.return_value = Mock(returncode=0, stdout=b'{"x":48,"y":38}')
            response = client.post(PATH, headers=HEADERS, content=PHOTO)
            self.assertEqual(response.json(), {"x": 48, "y": 38})
            self.assertEqual(run.call_args.args[0], [str(vision.HELPER)])
            self.assertEqual(run.call_args.kwargs["input"], PHOTO)
            self.assertEqual(set(run.call_args.kwargs["env"]), {"PATH"})
            provider.complete.assert_not_called()

    def test_helper_exits_and_timeouts_return_generic_errors(self):
        with patch.object(vision.subprocess, "run") as run:
            for code, status in [(2, 422), (3, 503), (0, 503)]:
                run.return_value = Mock(returncode=code, stdout=b"private-output")
                response = self.client.post(PATH, headers=HEADERS, content=PHOTO)
                self.assertEqual(response.status_code, status)
                self.assertNotIn("private-output", response.text)
            run.side_effect = subprocess.TimeoutExpired("helper", 15)
            self.assertEqual(
                self.client.post(PATH, headers=HEADERS, content=PHOTO).status_code, 504
            )

    def test_vision_alone_is_offline_and_requires_the_local_build(self):
        with (
            patch.object(local.uvicorn, "run") as run,
            patch("getpass.getpass") as prompt,
            patch.object(vision, "HELPER") as binary,
            patch.object(local.os, "access", return_value=True),
            patch("sys.stderr"),
        ):
            binary.is_file.return_value = False
            with self.assertRaises(SystemExit):
                local.main(["--vision"])
            binary.is_file.return_value = True
            local.main(["--vision"])
            caps = (
                TestClient(run.call_args.args[0], base_url=HEADERS["origin"])
                .get("/api/brain")
                .json()
            )
            self.assertTrue(caps["programVision"])
            self.assertFalse(caps["online"])
            prompt.assert_not_called()
