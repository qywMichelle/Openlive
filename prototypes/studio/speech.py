"""Local single-user TTS. Only synthesize accepted speech, one sentence at a time."""

import asyncio
import base64
import json
import re
import threading
from pathlib import Path

from fastapi import HTTPException, Request
from fastapi.responses import StreamingResponse

MODELS = Path.home() / ".cache" / "openlive" / "models"
KOKORO = "kokoro-multi-lang-v1_1"
QWEN = "Qwen3-TTS-12Hz-1.7B-CustomVoice"


def kokoro():
    import sherpa_onnx as sherpa

    root = MODELS / KOKORO
    config = sherpa.OfflineTtsKokoroModelConfig(
        model=str(root / "model.onnx"),
        tokens=str(root / "tokens.txt"),
        voices=str(root / "voices.bin"),
        data_dir=str(root / "espeak-ng-data"),
        lexicon=f"{root}/lexicon-us-en.txt,{root}/lexicon-zh.txt",
    )
    tts = sherpa.OfflineTts(
        sherpa.OfflineTtsConfig(
            model=sherpa.OfflineTtsModelConfig(kokoro=config, num_threads=3),
            rule_fsts=f"{root}/date-zh.fst,{root}/number-zh.fst",
        )
    )

    def synthesize(text):
        audio = tts.generate(text=text, sid=0, speed=1.0)
        return audio.samples, audio.sample_rate

    return synthesize


def qwen(speaker):
    import torch
    from qwen_tts import Qwen3TTSModel

    if not torch.cuda.is_available():
        raise RuntimeError("Qwen requires CUDA in this adapter. Use --voice kokoro for CPU.")
    root = MODELS / QWEN
    if not root.is_dir():
        raise FileNotFoundError(root)
    model = Qwen3TTSModel.from_pretrained(
        str(root), device_map="cuda:0", dtype=torch.bfloat16, attn_implementation="sdpa"
    )

    def synthesize(text):
        wavs, rate = model.generate_custom_voice(
            text=text, language="Chinese", speaker=speaker, max_new_tokens=512
        )
        return wavs[0], rate

    return synthesize


def segments(text):
    """Return source offsets in Unicode code points, preserving punctuation."""
    start = 0
    for i, char in enumerate(text, 1):
        boundary = i - start >= 48 or (i - start >= 6 and char in "。！？；!?\n")
        if boundary and re.search(r"\w", text[start:i]) and re.search(r"\w", text[i:]):
            yield i, text[start:i]
            start = i
    yield len(text), text[start:]


def clauses(text):
    """Prefer short spoken phrases; the hard cap bounds synthesis on unpunctuated text."""
    start = 0
    for end, char in enumerate(text, 1):
        size = end - start
        boundary = size >= 22 or (size >= 6 and char in "，,。！？；：!?;:、\n")
        if boundary and re.search(r"\w", text[start:end]) and re.search(r"\w", text[end:]):
            yield end, text[start:end]
            start = end
    yield len(text), text[start:]


class Speech:
    def __init__(self, name, synthesize):
        self.name = name
        self.synthesize = synthesize
        self.lock = threading.Lock()

    def stream(self, text, *, short=False, issue=None):
        import numpy as np

        try:
            for end, part in (clauses if short else segments)(text):
                # A cancelled fetch can still have one inference in progress.
                if not self.lock.acquire(timeout=45):
                    raise RuntimeError("Busy")
                try:
                    samples, rate = self.synthesize(part)
                finally:
                    self.lock.release()
                audio = np.asarray(samples, dtype=np.float32)
                if not 0 < audio.size <= rate * 60 or not np.isfinite(audio).all():
                    raise ValueError("Invalid audio")
                pcm = (audio.clip(-1, 1) * 32767).astype("<i2").tobytes()
                item = {
                    "start": end - len(part),
                    "end": end,
                    "rate": rate,
                    "pcm": base64.b64encode(pcm).decode(),
                }
                if issue:
                    key = issue(pcm, rate)
                    if key:
                        item["frame_id"] = key
                yield json.dumps(item) + "\n"
            yield '{"done":true}\n'
        except (RuntimeError, ValueError, TypeError, IndexError, OSError):
            yield '{"failed":true}\n'

    async def speak(self, request: Request):
        body = bytearray()
        async for block in request.stream():
            if len(body) + len(block) > 2048:
                raise HTTPException(413)
            body.extend(block)
        try:
            payload = json.loads(body)
        except (ValueError, RecursionError):
            raise HTTPException(422) from None
        if not isinstance(payload, dict) or payload.keys() != {"text"}:
            raise HTTPException(422)
        line = payload["text"]
        if (
            not isinstance(line, str)
            or not re.search(r"\w", line)
            or len(line) > 180
            or re.search(r"[\x00-\x08\ud800-\udfff]", line)
        ):
            raise HTTPException(422)
        short = self.name == "kokoro" and request.headers.get("x-openlive-cadence") == "cabin"
        bridge = getattr(request.app.state, "cabin_frames", None) if short else None
        register = None
        mode = request.headers.get("x-openlive-frames")
        if bridge and mode in ("1", "prepare"):
            loop = asyncio.get_running_loop()

            def register(pcm, rate):
                key = bridge.issue(pcm, rate, prepare=mode == "prepare")
                if key:
                    loop.call_soon_threadsafe(loop.call_later, 15, bridge.expire, key)
                return key

        return StreamingResponse(
            self.stream(line, short=short, issue=register), media_type="application/x-ndjson"
        )
