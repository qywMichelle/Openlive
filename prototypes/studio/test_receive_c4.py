"""One bounded C4 transfer, with isolated socket peers and synthetic bytes."""

import socket
import tempfile
import unittest
from contextlib import contextmanager
from hashlib import sha256
from pathlib import Path
from unittest.mock import patch

import receive_c4 as rx

TAKE = b"test-only-c4"
HEAD = (
    b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\nContent-Length: "
    + str(len(TAKE)).encode()
    + b"\r\nConnection: close\r\n\r\n"
)


class ReceiverTests(unittest.TestCase):
    def setUp(self):
        self.root = Path(self.enterContext(tempfile.TemporaryDirectory()))
        self.enterContext(patch.object(rx, "SIZE", len(TAKE)))
        self.enterContext(patch.object(rx, "C4_SHA256", sha256(TAKE).hexdigest()))

    def read(self, data):
        @contextmanager
        def fake(port, alias):
            client, server = socket.socketpair()
            with client, server:
                server.sendall(data)
                server.shutdown(socket.SHUT_WR)
                try:
                    yield client
                finally:
                    self.assertEqual(server.recv(8192), rx.REQUEST)

        with patch.object(rx, "channel", side_effect=fake) as connect:
            try:
                return rx.receive(self.root, 12345)
            finally:
                connect.assert_called_once_with(12345, None)

    def test_exact_request_private_copy_and_no_overwrite(self):
        self.assertEqual(
            rx.REQUEST,
            b"GET /v1/cabin/c4.mp4 HTTP/1.1\r\nHost: 127.0.0.1\r\nConnection: close\r\n\r\n",
        )
        a = self.read(HEAD + TAKE)
        b = self.read(HEAD + TAKE)
        self.assertNotEqual(a.parent, b.parent)
        self.assertEqual(a.read_bytes(), TAKE)
        self.assertEqual(a.stat().st_mode & 0o777, 0o600)
        self.assertEqual(a.parent.stat().st_mode & 0o777, 0o700)
        self.assertFalse(list(self.root.glob("*/*.part")))

    def test_invalid_response_never_promoted_or_retried(self):
        for data in (
            HEAD + TAKE[:-1],
            HEAD + b"!" * len(TAKE),
            HEAD.replace(b"200 OK", b"302 Found") + TAKE,
            HEAD.replace(b"video/mp4", b"text/html") + TAKE,
            HEAD.replace(b"Content-Length", b"Content-Length: 1\r\nContent-Length") + TAKE,
            HEAD.replace(b"Content-Length", b"Transfer-Encoding: chunked\r\nContent-Length") + TAKE,
            HEAD.replace(b"Content-Length", b"X-Length") + TAKE,
            HEAD.replace(b"Content-Length: ", b"Content-Length: 1") + TAKE,
        ):
            with self.subTest(data=data), self.assertRaises(ValueError):
                self.read(data)
        self.assertFalse(list(self.root.glob("*/*.mp4")))
        self.assertEqual(len(list(self.root.glob("*/quarantine.part"))), 8)

    def test_rejects_unsafe_inputs_before_forwarding(self):
        with patch.object(rx, "channel") as connect:
            for alias, port in [
                ("-oProxyCommand=bad", 123),
                ("user@example", 123),
                ("two words", 123),
                ("alias", 0),
                (None, 65536),
            ]:
                with self.assertRaises(ValueError):
                    rx.receive(self.root, port, alias)
            with self.assertRaises(ValueError):
                rx.receive(Path(__file__).resolve().parent, 12345)
            connect.assert_not_called()
            self.assertEqual(list(self.root.iterdir()), [])

    def test_rejects_other_checkouts_and_symlinks_before_connecting(self):
        with patch.object(rx, "channel") as connect:
            for name in ("linked", "main"):
                base = self.root / name
                (base / "nested").mkdir(parents=True)
                marker = base / ".git"
                if name == "linked":
                    marker.touch()
                else:
                    marker.mkdir()
                link = self.root / (name + "-link")
                link.symlink_to(base / "nested")
                with self.assertRaises(ValueError):
                    rx.receive(link, 12345)
            connect.assert_not_called()

    def test_stalled_headers_are_cut_off_by_total_timeout(self):
        client, server = socket.socketpair()
        with client, server, patch.object(rx, "TIMEOUT", 0.05), patch.object(rx, "channel") as ch:
            ch.return_value.__enter__.return_value = client
            server.sendall(b"HTTP/1.1 200 OK\r\nContent-Type: video/mp4\r\n")
            with self.assertRaises((ValueError, rx.HTTPException)):
                rx.receive(self.root, 12345)
            self.assertEqual(server.recv(8192), rx.REQUEST)
            self.assertEqual(server.recv(1), b"")
        self.assertFalse(list(self.root.glob("*/*.mp4")))

    def test_bad_ssh_exit_keeps_verified_bytes_quarantined(self):
        def fail(args, stdin, **kwargs):
            peer = self.enterContext(stdin.dup())
            peer.sendall(HEAD + TAKE)
            return proc

        with patch.object(rx.subprocess, "Popen") as start:
            proc = start.return_value
            proc.__enter__.return_value = proc
            proc.returncode = 1
            start.side_effect = fail
            with self.assertRaisesRegex(OSError, "SSH forwarding"):
                rx.receive(self.root, 12345, "local-test")
            start.assert_called_once()
        self.assertFalse(list(self.root.glob("*/*.mp4")))
        self.assertEqual(next(self.root.glob("*/quarantine.part")).read_bytes(), TAKE)

    def test_only_pinned_host_and_one_remote_loopback_destination(self):
        cmd = rx.ssh_command("cabin-test", 12345)
        self.assertEqual(cmd[-3:], ["-W", "127.0.0.1:12345", "cabin-test"])
        for opt in (
            "-a",
            "-x",
            "-T",
            "-oBatchMode=yes",
            "-oStrictHostKeyChecking=yes",
            "-oClearAllForwardings=yes",
        ):
            self.assertIn(opt, cmd)
        self.assertFalse(any(flag in cmd for flag in ("-R", "-L", "-D")))

    def test_local_forwarded_port_has_no_proxy_or_dns_name(self):
        with patch.object(rx.socket, "create_connection") as connect:
            with rx.channel(9876):
                pass
            connect.assert_called_once_with(("127.0.0.1", 9876), timeout=5)
