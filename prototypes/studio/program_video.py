"""Opt-in narration batch. The operator supplies the command, never the HTTP client."""

import asyncio
import base64
import json

from fastapi import HTTPException, Request


def synthesize(voice, text):
    audio = "".join(voice.stream(text, short=True))
    parts = [json.loads(line) for line in audio.splitlines()]
    if len(parts) < 2 or parts[-1] != {"done": True} or parts[-2].get("end") != len(text):
        raise ValueError("Incomplete speech")
    if any(p.get("rate") != 24000 for p in parts[:-1]):
        raise ValueError("Expected 24 kHz")
    pcm = b"".join(base64.b64decode(p["pcm"], validate=True) for p in parts[:-1])
    return audio, pcm


async def render(command, payload):
    process = await asyncio.create_subprocess_exec(
        *command,
        stdin=asyncio.subprocess.PIPE,
        stdout=asyncio.subprocess.PIPE,
        stderr=asyncio.subprocess.DEVNULL,
        limit=44_000_000,
    )
    try:
        process.stdin.write(json.dumps(payload).encode() + b"\n")
        await process.stdin.drain()
        # Keep the write end open. The private renderer observes EOF on cancellation.
        data = await process.stdout.readline()
        if await process.wait() or not data.endswith(b"\n"):
            raise ValueError("Render failed")
        return json.loads(data)
    finally:
        process.stdin.close()
        if process.returncode is None:
            try:
                await asyncio.wait_for(process.wait(), 3)
            except TimeoutError:
                process.kill()
                await process.wait()


async def batch(voice, command, image, lines):
    clips, tracks = [], []
    total = 0
    for line in lines:
        audio, pcm = await asyncio.to_thread(synthesize, voice, line)
        if not 128 <= len(pcm) <= 15 * 48000 or total + len(pcm) > 60 * 48000:
            continue
        total += len(pcm)
        tracks.append(base64.b64encode(pcm).decode())
        clips.append({"text": line, "audio": audio})
    if not clips:
        raise HTTPException(422)
    videos = await render(command, {"image": image, "pcm": tracks})
    if not isinstance(videos, list) or len(videos) != len(clips):
        raise ValueError("Missing clips")
    for clip, video in zip(clips, videos, strict=True):
        if not isinstance(video, str) or base64.b64decode(video, validate=True)[4:8] != b"ftyp":
            raise ValueError("Invalid video")
        clip["video"] = video
    return {"clips": clips}


async def disconnected(request):
    while (await request.receive())["type"] != "http.disconnect":
        pass


def register(app, voice, command):
    if not voice or voice.name != "kokoro" or not command:
        raise ValueError("Photo video requires Kokoro and a renderer")
    busy = asyncio.Lock()

    @app.post("/api/program/video")
    async def create(request: Request):
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 1_500_000:
                raise HTTPException(413)
            body.extend(chunk)
        try:
            data = json.loads(body)
            if (
                not isinstance(data, dict)
                or data.keys() != {"image", "lines", "consent"}
                or data["consent"] is not True
            ):
                raise ValueError
            image, lines = data["image"], data["lines"]
            if not isinstance(image, str) or not base64.b64decode(image, validate=True).startswith(
                b"\xff\xd8\xff"
            ):
                raise ValueError
            if (
                not isinstance(lines, list)
                or not 1 <= len(lines) <= 6
                or not all(
                    isinstance(line, str) and line.strip() and len(line) <= 160 for line in lines
                )
            ):
                raise ValueError
        except (ValueError, RecursionError):
            raise HTTPException(422) from None
        if busy.locked():
            raise HTTPException(409)
        async with busy:
            job = asyncio.create_task(batch(voice, command, image, lines))
            closed = asyncio.create_task(disconnected(request))
            try:
                done, _ = await asyncio.wait(
                    [job, closed], timeout=480, return_when=asyncio.FIRST_COMPLETED
                )
                if closed in done:
                    raise HTTPException(499)
                if job not in done:
                    raise HTTPException(504)
                return job.result()
            except (OSError, ValueError, TimeoutError):
                raise HTTPException(503) from None
            finally:
                closed.cancel()
                job.cancel()
                await asyncio.gather(job, closed, return_exceptions=True)
