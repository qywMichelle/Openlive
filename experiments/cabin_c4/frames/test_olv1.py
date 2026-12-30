"""Only this test fixture produces synthetic pixels. No model or network service is required."""

import hashlib
import io
import socket
import threading
import time
import unittest
from unittest.mock import patch

import olv1
from PIL import Image


def image(color, **kwargs):
    output = io.BytesIO()
    Image.new("RGB", (704, 384), color).save(output, "JPEG", **kwargs)
    return output.getvalue()


RED = image("red")
BLUE = image("blue")


def request(tag, count, version=b"OLV1"):
    data = bytes((tag, 0)) * count
    return olv1.HEADER.pack(version, bytes([tag]) * 16, hashlib.sha256(data).digest(), count) + data


def receive(conn, size):
    result = bytearray()
    while len(result) < size:
        data = conn.recv(min(41, size - len(result)))
        if not data:
            raise EOFError
        result.extend(data)
    return bytes(result)


def frame(conn):
    return receive(conn, olv1.SIZE.unpack(receive(conn, 4))[0])


def closed(conn):
    try:
        return not conn.recv(1)
    except (ConnectionResetError, BrokenPipeError):
        return True


class ProtocolTests(unittest.TestCase):
    def start(self, produce):
        self.server = self.enterContext(olv1.Server(0, produce))

    def connect(self):
        return self.enterContext(
            socket.create_connection(("127.0.0.1", self.server.port), timeout=2)
        )

    def idle(self):
        end = time.monotonic() + 1
        while self.server.busy.is_set() and time.monotonic() < end:
            time.sleep(0.002)
        self.assertFalse(self.server.busy.is_set())

    def test_fragmented_early_frame_and_busy(self):
        release = threading.Event()
        received = []

        def produce(pcm, emit, cancelled):
            received.append(pcm)
            emit(RED)
            if release.wait(1):
                emit(BLUE)

        self.start(produce)
        first = self.connect()
        a = request(1, 961)
        for i in range(0, len(a), 19):
            first.sendall(a[i : i + 19])
        self.assertEqual(receive(first, 56), a[:56])
        self.assertEqual(frame(first), RED)
        other = self.connect()
        try:
            other.sendall(request(2, 960))
        except (BrokenPipeError, ConnectionResetError):
            pass
        self.assertTrue(closed(other))
        release.set()
        self.assertEqual(frame(first), BLUE)
        self.assertTrue(closed(first))
        self.assertEqual(received, [a[56:]])

    def test_invalid_no_ack_or_inference(self):
        calls = []
        self.start(lambda *args: calls.append(True))
        a = request(3, 1)
        for data in [
            a[:14],
            a[:-1],
            a[:-1] + b"x",
            request(4, 1, b"OLV2"),
            a + b"x",
            request(4, 0),
            request(4, 153601)[:56],
        ]:
            with self.subTest(length=len(data)):
                s = self.connect()
                s.sendall(data)
                if len(data) in (14, 57):
                    s.shutdown(socket.SHUT_WR)
                self.assertTrue(closed(s))
                self.idle()
        self.assertEqual(calls, [])

    def test_cancel_drain_and_new_request(self):
        observed = threading.Event()
        draining = threading.Event()

        def produce(pcm, emit, cancelled):
            if pcm[0] == 1:
                if cancelled.wait(1):
                    try:
                        emit(RED)
                    except ConnectionAbortedError:
                        observed.set()
                draining.wait(1)
            else:
                emit(BLUE)

        self.start(produce)
        s = self.connect()
        a = request(1, 960)
        s.sendall(a)
        self.assertEqual(receive(s, 56), a[:56])
        s.close()
        self.assertTrue(observed.wait(1))
        self.assertTrue(self.server.busy.is_set())
        draining.set()
        self.idle()
        s = self.connect()
        b = request(2, 1)
        s.sendall(b)
        self.assertEqual(receive(s, 56), b[:56])
        self.assertEqual(frame(s), BLUE)
        self.assertTrue(closed(s))

    def test_expiry_signals_producer(self):
        observed = threading.Event()

        def produce(pcm, emit, cancelled):
            if cancelled.wait(1):
                observed.set()

        with patch.object(olv1, "DEADLINE", 0.15):
            self.start(produce)
            s = self.connect()
            s.sendall(request(1, 960))
            receive(s, 56)
            self.assertTrue(closed(s))
            self.assertTrue(observed.wait(1))

    def test_late_extra_input(self):
        observed = threading.Event()

        def produce(pcm, emit, cancelled):
            if cancelled.wait(1):
                observed.set()

        self.start(produce)
        s = self.connect()
        s.sendall(request(5, 960))
        receive(s, 56)
        s.sendall(b"more")
        self.assertTrue(observed.wait(1))
        self.assertTrue(closed(s))

    def test_max_samples(self):
        def produce(pcm, emit, cancelled):
            for i in range(160):
                emit(RED if i % 2 else BLUE)

        self.start(produce)
        s = self.connect()
        a = request(7, 153600)
        s.sendall(a)
        self.assertEqual(receive(s, 56), a[:56])
        for i in range(160):
            self.assertEqual(frame(s), RED if i % 2 else BLUE)
        self.assertTrue(closed(s))

    def test_reject_frame(self):
        for data in [b"", b"a" * 131073, image("red", progressive=True), RED[:-2]]:
            with self.assertRaises(ValueError):
                olv1._validate(data)


if __name__ == "__main__":
    unittest.main()
