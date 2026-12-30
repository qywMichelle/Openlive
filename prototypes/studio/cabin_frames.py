"""Opt-in OLV1 bridge. Only freshly synthesized cabin audio can leave this process."""

import asyncio
import secrets
import struct
from hashlib import sha256
from threading import Lock
from time import monotonic

from fastapi import HTTPException
from fastapi.responses import StreamingResponse

MAX_SAMPLES = 153600
MAX_JPEG = 131072
HEADER = struct.Struct("!4s16s32sI")
LENGTH = struct.Struct("!I")


def baseline_jpeg(frame):
    """Check SOF0 before decoding. Refuse oversized or progressive images."""
    if not frame.startswith(b"\xff\xd8") or not frame.endswith(b"\xff\xd9"):
        return False
    offset = 2
    while offset + 4 <= len(frame):
        if frame[offset] != 255:
            return False
        marker = frame[offset + 1]
        length = int.from_bytes(frame[offset + 2 : offset + 4], "big")
        if length < 2 or offset + 2 + length > len(frame):
            return False
        if marker == 0xC0:
            return length == 17 and frame[offset + 4 : offset + 10] == struct.pack(
                "!BHHB", 8, 384, 704, 3
            )
        if marker not in (0xC4, 0xDB, 0xDD, 0xFE) and not 0xE0 <= marker <= 0xEF:
            return False
        offset += 2 + length
    return False


class CabinFrames:
    def __init__(self, port):
        if type(port) is not int or not 1 <= port <= 65535:
            raise ValueError("Invalid local frame port")
        self.port = port
        self.pending = {}
        self.lock = Lock()
        self.slots = asyncio.Semaphore(1)

    def issue(self, pcm, rate, *, prepare=False):
        # Called on a synthesis worker. The browser never supplies audio or a target.
        if rate != 24000 or not 0 < len(pcm) <= 2 * MAX_SAMPLES or len(pcm) % 2:
            return None
        key = secrets.token_hex(16)
        with self.lock:
            if len(self.pending) >= 12:
                self.pending.pop(next(iter(self.pending)))
            self.pending[key] = (monotonic() + 15, pcm, prepare)
        return key

    def expire(self, key):
        with self.lock:
            self.pending.pop(key, None)

    async def take(self, key: str):
        with self.lock:
            entry = self.pending.pop(key, None)
        if not entry or entry[0] <= monotonic():
            raise HTTPException(404)
        if self.slots.locked():
            raise HTTPException(503)
        return StreamingResponse(
            self.stream(key, entry[1], prepare=entry[2]),
            media_type="application/octet-stream",
            headers={"Cross-Origin-Resource-Policy": "same-origin"},
        )

    async def stream(self, key, pcm, *, prepare=False):
        samples = len(pcm) // 2
        header = HEADER.pack(b"OLV1", bytes.fromhex(key), sha256(pcm).digest(), samples)
        # Response iteration can start later than take(). Never queue a stale utterance.
        if self.slots.locked():
            return
        writer = None
        try:
            # Only the receiver gets more time to drain the forwarded JPEGs.
            async with asyncio.timeout(32 if prepare else 12), self.slots:
                reader, writer = await asyncio.open_connection("127.0.0.1", self.port)
                writer.write(header + pcm)
                await writer.drain()
                if await reader.readexactly(HEADER.size) != header:
                    return
                for _ in range((samples + 959) // 960):
                    prefix = await reader.readexactly(4)
                    size = LENGTH.unpack(prefix)[0]
                    if not 4 <= size <= MAX_JPEG:
                        return
                    frame = await reader.readexactly(size)
                    if not baseline_jpeg(frame):
                        return
                    yield prefix + frame
        except (OSError, asyncio.IncompleteReadError):
            # An empty or short stream is visual fallback, never an audio failure.
            return
        finally:
            if writer is not None:
                writer.close()
