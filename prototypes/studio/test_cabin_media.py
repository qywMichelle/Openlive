"""Validate the C4 trust boundary using synthetic bytes, with no actual network calls."""

import unittest
from hashlib import sha256
from http.client import HTTPException
from io import BytesIO
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import cabin_media as media

SOURCE = "http://127.0.0.1:8123/v1/cabin/c4.mp4"
TAKE = b"synthetic take"


class CabinMediaTests(unittest.TestCase):
    def setUp(self):
        self.http = self.enterContext(patch.object(media, "HTTPConnection"))
        self.client = self.http.return_value
        self.response = self.client.getresponse.return_value.__enter__.return_value
        self.response.status = 200
        self.response.getheader.return_value = None
        self.response.read1.side_effect = BytesIO(TAKE).read1

    def test_matches_calibrated_studio_take(self):
        reference = Path(__file__).resolve().parents[1] / "cabin/c4.mjs"
        self.assertIn(f"export const c4Hash = '{media.C4_SHA256}'", reference.read_text())
        with self.assertRaises(ValueError):
            media.load_c4(SOURCE)

    def test_only_approved_local_mp4(self):
        with TemporaryDirectory() as directory:
            path = Path(directory) / "private.mp4"
            path.write_bytes(TAKE)
            with self.assertRaises(ValueError) as error:
                media.load_c4(str(path))
            self.assertNotIn(str(path), str(error.exception))
            with patch.object(media, "C4_SHA256", sha256(TAKE).hexdigest()):
                self.assertEqual(media.load_c4(str(path)), TAKE)
                path.write_bytes(TAKE + b"changed")
                with self.assertRaises(ValueError):
                    media.load_c4(str(path))
                path.write_bytes(TAKE)
                with patch.object(media, "MAX_BYTES", len(TAKE) - 1), self.assertRaises(ValueError):
                    media.load_c4(str(path))
        self.http.assert_not_called()

    def test_strict_tunnel(self):
        with patch.object(media, "C4_SHA256", sha256(TAKE).hexdigest()):
            self.assertEqual(media.load_c4(SOURCE), TAKE)
        self.http.assert_called_once_with("127.0.0.1", 8123, timeout=media.TIMEOUT)
        self.client.request.assert_called_once_with("GET", "/v1/cabin/c4.mp4")
        self.client.close.assert_called_once()

    def test_invalid_sources_never_connect(self):
        for source in (
            None,
            "",
            "local.mp4",
            "//host/take.mp4",
            "file:///private.mp4",
            SOURCE.replace("127.0.0.1", "localhost"),
            SOURCE.replace("127.0.0.1", "user@127.0.0.1"),
            SOURCE.replace("127.0.0.1", "127.0.0.1.example.org"),
            SOURCE.replace(":8123", ""),
            SOURCE.replace("8123", "65536"),
            SOURCE.replace("8123", "0"),
            SOURCE.replace("http:", "https:"),
            SOURCE.replace("v1/", "v1/../"),
            SOURCE + "?x",
            SOURCE + "#fragment",
            SOURCE + "\n",
        ):
            with self.subTest(source=source), self.assertRaises(ValueError):
                media.load_c4(source)
        self.http.assert_not_called()

    def test_no_redirects_or_oversized_declared_length(self):
        for status, size in [
            (302, None),
            (206, None),
            (200, "bad"),
            (200, str(media.MAX_BYTES + 1)),
        ]:
            self.response.status = status
            self.response.getheader.return_value = size
            with self.subTest(status=status, size=size), self.assertRaises(ValueError):
                media.load_c4(SOURCE)
        self.response.read1.assert_not_called()

    def test_unknown_size_bound_and_truncation(self):
        with patch.object(media, "C4_SHA256", sha256(TAKE).hexdigest()):
            with patch.object(media, "MAX_BYTES", len(TAKE) - 1), self.assertRaises(ValueError):
                media.load_c4(SOURCE)
            self.response.getheader.return_value = str(len(TAKE) + 1)
            self.response.read1.side_effect = BytesIO(TAKE).read1
            with self.assertRaises(ValueError):
                media.load_c4(SOURCE)

    def test_deadline_and_redacted_transport_errors(self):
        with (
            patch.object(media, "monotonic", side_effect=[0, media.TIMEOUT]),
            self.assertRaises(ValueError),
        ):
            media.load_c4(SOURCE)
        self.response.read1.side_effect = [TimeoutError("secret"), HTTPException("secret")]
        for _ in range(2):
            with self.assertRaises(ValueError) as error:
                media.load_c4(SOURCE)
            self.assertNotIn("secret", str(error.exception))
        self.assertEqual(self.client.close.call_count, 3)
