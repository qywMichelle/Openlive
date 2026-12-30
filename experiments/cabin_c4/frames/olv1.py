"""Single-flight OLV1 loopback transport for an explicitly supplied producer."""

import hashlib
import io
import logging
import select
import socket
import struct
import threading
import time
from contextlib import suppress

from PIL import Image

HEADER = struct.Struct("!4s16s32sI")
SIZE = struct.Struct("!I")
MAX_SAMPLES = 153600
MAX_JPEG = 131072
DEADLINE = 12.0


def _recv(conn, length, until):
    data = bytearray()
    while len(data) < length:
        remaining = until - time.monotonic()
        if remaining <= 0:
            raise TimeoutError
        conn.settimeout(remaining)
        chunk = conn.recv(length - len(data))
        if not chunk:
            raise ConnectionAbortedError
        data.extend(chunk)
    return bytes(data)


def _validate(jpeg):
    if not 0 < len(jpeg) <= MAX_JPEG or not jpeg.endswith(b"\xff\xd9"):
        raise ValueError("Invalid frame length or ending")
    # SOF0, 8 bits per component, height 384, width 704, three components.
    if b"\xff\xc0\x00\x11\x08\x01\x80\x02\xc0\x03" not in jpeg:
        raise ValueError("Expected baseline JPEG")
    with Image.open(io.BytesIO(jpeg), formats=["JPEG"]) as frame:
        if frame.size != (704, 384) or frame.mode != "RGB" or frame.info.get("progressive"):
            raise ValueError("Wrong JPEG format")
        frame.load()


def _shutdown(conn):
    with suppress(OSError):
        conn.shutdown(socket.SHUT_RDWR)


class Server:
    """One active producer, no pending work. Producers must cooperate with cancellation."""

    def __init__(self, port, produce):
        self.port = port
        self.produce = produce
        self.busy = threading.Event()
        self._stop = threading.Event()
        self._worker = None
        self._active = None

    def __enter__(self):
        self._listener = socket.create_server(("127.0.0.1", self.port), backlog=4)
        self.port = self._listener.getsockname()[1]
        self._listener.settimeout(0.05)
        self._thread = threading.Thread(target=self._accept, daemon=True)
        self._thread.start()
        return self

    def __exit__(self, *exc):
        self._stop.set()
        self._thread.join()
        self._listener.close()
        active = self._active
        if active is not None:
            _shutdown(active)
        if self._worker:
            self._worker.join(timeout=2)

    def _accept(self):
        while not self._stop.is_set():
            try:
                conn, _ = self._listener.accept()
            except TimeoutError:
                continue
            if self.busy.is_set() or self._stop.is_set():
                conn.close()
                continue
            self.busy.set()
            self._active = conn
            self._worker = threading.Thread(
                target=self._serve, args=(conn, time.monotonic() + DEADLINE), daemon=True
            )
            self._worker.start()

    def _serve(self, conn, until):
        cancelled = threading.Event()
        done = threading.Event()
        watcher = None

        def monitor():
            # Any new input (including EOF) invalidates this one-request connection.
            while not done.is_set():
                remaining = until - time.monotonic()
                if (
                    self._stop.is_set()
                    or remaining <= 0
                    or select.select([conn], [], [], min(remaining, 0.01))[0]
                ):
                    if not done.is_set():
                        cancelled.set()
                        _shutdown(conn)
                    return

        try:
            head = _recv(conn, HEADER.size, until)
            version, _, digest, count = HEADER.unpack(head)
            if version != b"OLV1" or not 1 <= count <= MAX_SAMPLES:
                return
            pcm = _recv(conn, count * 2, until)
            if hashlib.sha256(pcm).digest() != digest or select.select([conn], [], [], 0)[0]:
                return
            if self._stop.is_set() or time.monotonic() >= until:
                return
            conn.setsockopt(socket.IPPROTO_TCP, socket.TCP_NODELAY, 1)
            conn.sendall(head)
            watcher = threading.Thread(target=monitor, daemon=True)
            watcher.start()
            total = (count + 959) // 960
            sent = 0

            def emit(jpeg):
                nonlocal sent
                if cancelled.is_set() or done.is_set() or sent >= total:
                    raise ConnectionAbortedError
                try:
                    _validate(jpeg)
                    if cancelled.is_set() or time.monotonic() >= until:
                        raise ConnectionAbortedError
                    conn.sendall(SIZE.pack(len(jpeg)) + jpeg)
                except (ValueError, OSError):
                    cancelled.set()
                    _shutdown(conn)
                    raise
                sent += 1
                if sent == total:
                    # The response is complete. Keep the single-flight slot
                    # until the model has also drained the padded last block.
                    done.set()
                    with suppress(OSError):
                        conn.shutdown(socket.SHUT_WR)

            self.produce(pcm, emit, cancelled)
            if sent != total:
                cancelled.set()
        except OSError:
            cancelled.set()
        except (ValueError, RuntimeError, TypeError) as exc:
            cancelled.set()
            logging.getLogger(__name__).warning("OLV1 producer failed (%s)", type(exc).__name__)
        finally:
            done.set()
            self._active = None
            self.busy.clear()
            _shutdown(conn)
            if watcher:
                watcher.join()
            conn.close()
