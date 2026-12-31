"""One JPEG at a time on loopback. Only the packaged local helper may run."""

import asyncio
import json
import subprocess
from pathlib import Path

from fastapi import HTTPException, Request, Response

HELPER = Path(__file__).parent / "dist/openlive-vision"


def inspect_photo(data: bytes, portrait=False):
    try:
        result = subprocess.run(
            [str(HELPER), "--portrait"] if portrait else [str(HELPER)],
            input=data,
            stdout=subprocess.PIPE,
            stderr=subprocess.DEVNULL,
            timeout=15,
            check=False,
            env={"PATH": "/usr/bin:/bin"},
        )
        if result.returncode == 2:
            raise HTTPException(422, "Invalid photo")
        if portrait:
            if (
                result.returncode
                or len(result.stdout) > 1500000
                or not result.stdout.startswith(b"\x89PNG\r\n\x1a\n")
            ):
                raise HTTPException(503, "Local segmentation unavailable")
            return Response(
                result.stdout,
                media_type="image/png",
                headers={"Cross-Origin-Resource-Policy": "same-origin"},
            )
        if result.returncode or len(result.stdout) > 16384:
            raise HTTPException(503, "Local vision unavailable")
        return json.loads(result.stdout)
    except subprocess.TimeoutExpired:
        raise HTTPException(504, "Local vision timeout") from None
    except (OSError, ValueError):
        raise HTTPException(503, "Local vision unavailable") from None


def register(app):
    lock = asyncio.Lock()

    async def read_photo(request: Request, portrait=False):
        if request.headers.get("content-type") != "image/jpeg":
            raise HTTPException(415)
        data = bytearray()
        async for chunk in request.stream():
            if len(data) + len(chunk) > 144000:
                raise HTTPException(413)
            data.extend(chunk)
        if not data.startswith(b"\xff\xd8\xff") or not data.endswith(b"\xff\xd9"):
            raise HTTPException(422)
        async with lock:
            if await request.is_disconnected():
                raise HTTPException(499)
            if portrait:
                return await asyncio.to_thread(inspect_photo, bytes(data), True)
            return await asyncio.to_thread(inspect_photo, bytes(data))

    @app.post("/api/program/vision")
    async def analyze(request: Request):
        return await read_photo(request)

    @app.post("/api/program/portrait")
    async def portrait(request: Request):
        return await read_photo(request, True)
