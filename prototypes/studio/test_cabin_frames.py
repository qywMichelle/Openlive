"""Short synthesized audio is the only input to the optional loopback bridge."""

import asyncio
import json
import unittest
from hashlib import sha256
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest.mock import patch

import cabin_frames as frames
import cabin_media
import local
import speech
from fastapi.testclient import TestClient

ORIGIN = "http://" + local.ADDRESS
HEADERS = {"Origin": ORIGIN, "X-OpenLive": "studio"}
# Minimal SOF0 header for wire parsing. Real JPEG decoding belongs to the browser.
JPEG = bytes.fromhex("ffd8 ffc0 0011 08 0180 02c0 03") + bytes(9) + b"\xff\xd9"
PACKET = frames.LENGTH.pack(len(JPEG)) + JPEG


class FrameAccess(unittest.TestCase):
    def test_explicit_local_configuration(self):
        voice = speech.Speech("kokoro", lambda _: ([0, 1, 0], 24000))
        for port in [0, -1, 65536, local.PORT]:
            with self.assertRaises(ValueError):
                local.create_app(cabin=True, voice=voice, frame_port=port)
        with self.assertRaises(ValueError):
            local.create_app(voice=voice, frame_port=1234)
        for enabled in [False, True]:
            app = local.create_app(cabin=True, voice=voice, frame_port=1234 if enabled else None)
            with TestClient(app, base_url=ORIGIN, headers=HEADERS) as client:
                self.assertEqual(client.get("/api/brain").json().get("cabinFrames", False), enabled)
                for cadence, want in [("other", "1"), ("cabin", "0"), ("cabin", "1")]:
                    resp = client.post(
                        "/api/speech",
                        json={"text": "你好"},
                        headers={"X-OpenLive-Cadence": cadence, "X-OpenLive-Frames": want},
                    )
                    part, done = map(json.loads, resp.text.splitlines())
                    self.assertTrue(done["done"])
                    self.assertIn("pcm", part)
                    self.assertEqual(
                        "frame_id" in part, enabled and cadence == "cabin" and want == "1"
                    )
                if enabled:
                    key = part["frame_id"]
                    route = "/api/cabin/frames/" + key
                    self.assertEqual(
                        client.post(route, headers={"origin": "null"}).status_code, 403
                    )
                    with patch("asyncio.open_connection", side_effect=ConnectionRefusedError):
                        self.assertEqual(client.post(route).content, b"")
                    self.assertEqual(client.post(route).status_code, 404)

    def test_local_coat_requires_matching_digest_and_same_origin(self):
        with TemporaryDirectory() as tmp:
            path = Path(tmp) / "test.mp4"
            path.write_bytes(b"sample")
            app = local.create_app(cabin=True, coat_source=path)
            with TestClient(app, base_url=ORIGIN) as client:
                self.assertFalse(client.get("/api/brain").json()["coat"])
                self.assertEqual(client.get("/cabin-coat.mp4").status_code, 404)
            with patch.object(cabin_media, "COAT_SHA256", sha256(b"sample").hexdigest()):
                app = local.create_app(cabin=True, coat_source=path)
            with TestClient(app, base_url=ORIGIN) as client:
                self.assertTrue(client.get("/api/brain").json()["coat"])
                self.assertEqual(client.get("/cabin-coat.mp4").content, b"sample")
                self.assertEqual(
                    client.get(
                        "/cabin-coat.mp4", headers={"sec-fetch-site": "cross-site"}
                    ).status_code,
                    403,
                )

    def test_limits_and_expiration(self):
        bridge = frames.CabinFrames(1234)
        for bad in [b"", b"a", bytes(307202)]:
            self.assertIsNone(bridge.issue(bad, 24000))
        self.assertIsNone(bridge.issue(b"ab", 16000))
        first = bridge.issue(bytes(307200), 24000)
        for _ in range(12):
            last = bridge.issue(b"ab", 24000)
        self.assertEqual(len(bridge.pending), 12)
        self.assertNotIn(first, bridge.pending)
        bridge.expire(last)
        self.assertNotIn(last, bridge.pending)


class FrameWire(unittest.IsolatedAsyncioTestCase):
    async def run_stream(self, payload, *, corrupt=False, cancel=False):
        pcm = bytes(1922)
        closed = asyncio.Event()
        received = []

        async def service(reader, writer):
            try:
                head = await reader.readexactly(56)
                received.append((head, await reader.readexactly(len(pcm))))
                writer.write((bytes(56) if corrupt else head) + payload)
                await writer.drain()
                if cancel:
                    await reader.read()
            finally:
                writer.close()
                closed.set()

        async with await asyncio.start_server(service, "127.0.0.1", 0) as server:
            bridge = frames.CabinFrames(server.sockets[0].getsockname()[1])
            key = bridge.issue(pcm, 24000)
            response = await bridge.take(key)
            stream = response.body_iterator
            async with asyncio.timeout(2):
                if cancel:
                    self.assertEqual(await anext(stream), PACKET)
                    await stream.aclose()
                    await closed.wait()
                    result = []
                else:
                    result = [data async for data in stream]
            expected = frames.HEADER.pack(b"OLV1", bytes.fromhex(key), sha256(pcm).digest(), 961)
            self.assertEqual(received, [(expected, pcm)])
            return result

    async def test_overload_after_response_creation_does_not_queue(self):
        bridge = frames.CabinFrames(1234)
        response = await bridge.take(bridge.issue(b"ab", 24000))
        async with asyncio.timeout(1), bridge.slots:
            self.assertEqual([data async for data in response.body_iterator], [])

    async def test_prepare_only_extends_receiver_drain(self):
        bridge = frames.CabinFrames(1234)
        for prepare, seconds in [(True, 32), (False, 12)]:
            key = bridge.issue(b"ab", 24000, prepare=prepare)
            response = await bridge.take(key)
            with (
                patch("asyncio.timeout", wraps=asyncio.timeout) as timeout,
                patch("asyncio.open_connection", side_effect=ConnectionRefusedError),
            ):
                self.assertEqual([data async for data in response.body_iterator], [])
                timeout.assert_called_once_with(seconds)

    async def test_echo_count_and_cancel(self):
        self.assertEqual(await self.run_stream(PACKET * 3), [PACKET, PACKET])
        self.assertEqual(await self.run_stream(PACKET, corrupt=True), [])
        await self.run_stream(PACKET, cancel=True)

    async def test_empty_truncated_or_incompatible(self):
        for payload in [
            b"",
            PACKET[:-1],
            frames.LENGTH.pack(131073),
            PACKET.replace(b"\xff\xc0", b"\xff\xc2"),
            PACKET.replace(b"\x02\xc0", b"\xff\xff"),
        ]:
            self.assertEqual(await self.run_stream(payload), [])
