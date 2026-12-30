"""Only synthetic bytes and ephemeral loopback ports are used here."""

import hashlib
import http.client
import socket
import tempfile
import threading
import unittest
from pathlib import Path
from unittest.mock import patch

import bridge

SAMPLE = b"test-only" * 2048


class BridgeTests(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        self.path = Path(temp.name) / "sample"
        self.path.write_bytes(SAMPLE)
        self.enterContext(patch.object(bridge, "DIGEST", hashlib.sha256(SAMPLE).hexdigest()))

    def test_refuse_before_binding(self):
        link = self.path.with_suffix(".link")
        link.symlink_to(self.path)
        with patch.object(bridge.socketserver, "TCPServer") as bind:
            for invalid in (link, self.path.parent, self.path.with_suffix(".missing")):
                with self.assertRaises((OSError, ValueError)):
                    bridge.serve(invalid, 8080)
            for wrong in (0, len(SAMPLE), bridge.LIMIT + 1):
                with self.path.open("wb") as stream:
                    stream.truncate(wrong)
                with self.assertRaises(ValueError):
                    bridge.serve(self.path, 8080)
            bind.assert_not_called()

    def test_port_and_bind(self):
        for port in (-1, 0, 65536):
            with self.assertRaises(ValueError):
                bridge.serve(self.path, port)
        with socket.socket() as held:
            held.bind((bridge.HOST, 0))
            held.listen()
            with self.assertRaises(OSError):
                bridge.serve(self.path, held.getsockname()[1])

    def start(self, lifetime):
        with socket.socket() as s:
            s.bind((bridge.HOST, 0))
            self.address = s.getsockname()
        ready = threading.Event()
        self.outcome = []

        def worker():
            self.outcome.append(bridge.serve(self.path, self.address[1], lifetime=lifetime))

        with patch("builtins.print", side_effect=lambda *a, **kw: ready.set()):
            self.thread = threading.Thread(target=worker, daemon=True)
            self.thread.start()
            self.assertTrue(ready.wait(2))

    def check_exit(self, expected):
        self.thread.join(2)
        self.assertFalse(self.thread.is_alive())
        self.assertEqual(self.outcome, [expected])
        with self.assertRaises(OSError):
            socket.create_connection(self.address, timeout=1)

    def test_expiry(self):
        self.start(0.1)
        self.check_exit(False)

    def test_request_and_snapshot(self):
        self.start(8)
        self.path.write_bytes(b"changed")
        good = bridge.REQUEST + b"\r\nHost: localhost:8888"
        for wrong in [
            b"GET / HTTP/1.1",
            *[good.replace(b"GET", verb) for verb in (b"POST", b"HEAD", b"PUT", b"DELETE")],
            *[
                good.replace(b"/v1", pre)
                for pre in (b"//v1", b"/../v1", b"/%2e%2e/v1", b"http://other/v1")
            ],
            good.replace(b".mp4", b".mp4?"),
            good.replace(b".mp4", b".mp4?a=1"),
            good.replace(b"localhost", b"outside.example"),
            bridge.REQUEST,
            good + b"\r\nHost: localhost",
            good + b"\r\nRange: bytes=0-1",
            good + b"\r\nContent-Length: 1",
            good + b"\r\nTransfer-Encoding: chunked",
        ]:
            with self.subTest(wrong=wrong), socket.create_connection(self.address, timeout=2) as s:
                s.sendall(wrong + b"\r\n\r\n")
                with http.client.HTTPResponse(s) as r:
                    r.begin()
                    self.assertEqual(r.status, 400)
                    self.assertIsNone(r.getheader("Location"))
                    self.assertEqual(r.read(), b"")
        client = http.client.HTTPConnection(*self.address, timeout=2)
        self.addCleanup(client.close)
        client.request("GET", "/v1/cabin/c4.mp4")
        with client.getresponse() as r:
            self.assertEqual(r.status, 200)
            self.assertEqual(r.getheader("Content-Type"), "video/mp4")
            self.assertEqual(r.getheader("Content-Length"), str(len(SAMPLE)))
            self.assertEqual(r.read(), SAMPLE)
        self.check_exit(True)


if __name__ == "__main__":
    unittest.main()
