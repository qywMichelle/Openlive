"""Single-user loopback Studio with optional local speech and DeepSeek."""

import argparse
import asyncio
import getpass
import os
from http.client import HTTPException as ProtocolError
from pathlib import Path
from urllib.error import HTTPError, URLError

import research
import speech
import uvicorn
import worker
from cast import CAST
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import ValidationError
from relay.app import ASSETS, observation

ROOT = Path(__file__).parent
HOST = "127.0.0.1"
PORT = 8111
ADDRESS = f"{HOST}:{PORT}"


def create_app(endpoint, key, *, voice=None, address=ADDRESS, cabin=False):
    if endpoint is not None:
        worker.validate_endpoint(endpoint)
    if endpoint is not None and not key:
        raise ValueError("Missing API key")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    busy = asyncio.Lock()
    assistant = research.Assistant()

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        if request.headers.get("host") != address:
            return Response(status_code=403)
        if request.method == "POST" and (
            request.headers.get("origin") != f"http://{address}"
            or request.headers.get("x-openlive") != "studio"
        ):
            return Response(status_code=403)
        response = await call_next(request)
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Cache-Control"] = "no-store"
        return response

    media = {}
    if voice:
        media["voice"] = voice.name
        app.post("/api/speech")(voice.speak)
        bundle = ROOT / "dist/avatar.js"
        model = speech.MODELS / "avatar.vrm"
        if bundle.is_file():
            media["avatar"] = model.is_file()

            cast = {
                key: label
                for key, (label, _, _) in CAST.items()
                if (speech.MODELS / "cast" / f"{key}.vrm").is_file()
            }
            if cast:
                media["cast"] = cast

            @app.get("/cast/{key}.vrm")
            async def cast_model(key: str):
                if key not in cast:
                    raise HTTPException(404)
                path = speech.MODELS / "cast" / f"{key}.vrm"
                if not path.is_file():
                    raise HTTPException(404)
                return FileResponse(path, media_type="model/gltf-binary")

            @app.get("/avatar.js")
            async def avatar_script():
                return FileResponse(bundle)

            @app.get("/dusk.webp")
            async def backdrop():
                if not (ROOT / "dusk.webp").is_file():
                    raise HTTPException(404)
                return FileResponse(ROOT / "dusk.webp", media_type="image/webp")

            @app.get("/microphone.svg")
            async def microphone():
                if not (ROOT / "microphone.svg").is_file():
                    raise HTTPException(404)
                return FileResponse(ROOT / "microphone.svg", media_type="image/svg+xml")

            @app.get("/avatar.vrm")
            async def avatar_model():
                if not model.is_file():
                    raise HTTPException(404)
                return FileResponse(model, media_type="model/gltf-binary")

    @app.get("/api/brain")
    async def status():
        online = endpoint is not None
        return {"online": online, "agent": online, "research": online, **media}

    @app.post("/api/research")
    async def prepare(request: Request):
        if endpoint is None:
            raise HTTPException(404)
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 16384:
                raise HTTPException(413, "Batch too large")
            body.extend(chunk)
        try:
            batch = research.Batch.model_validate_json(body)
        except ValidationError:
            raise HTTPException(422, "Invalid batch") from None
        if len({m.id for m in batch.messages}) != len(batch.messages):
            raise HTTPException(422, "Duplicate message")
        if await request.is_disconnected():
            raise HTTPException(499)
        try:
            async with asyncio.timeout(25):
                return await asyncio.to_thread(assistant.run, batch, endpoint, key)
        except TimeoutError:
            return {"suggestions": [], "notice": "资料助理超时，使用本地资料"}

    @app.post("/api/decide")
    async def decide(request: Request):
        if endpoint is None:
            raise HTTPException(404)
        cue = await observation(request)
        # Aborting fetch cannot stop an already running upstream request.
        # Serialize its replacement and skip any queued requests since cancelled.
        async with busy:
            if await request.is_disconnected():
                raise HTTPException(499)
            try:
                return await asyncio.to_thread(worker.decide, cue, endpoint, key)
            except HTTPError as error:
                # Only expose the failure category. Provider bodies and URLs may be private.
                error.close()
                status = {401: 401, 403: 401, 408: 504, 429: 429, 504: 504}.get(error.code, 503)
                raise HTTPException(status) from None
            except (OSError, ProtocolError) as error:
                reason = error.reason if isinstance(error, URLError) else error
                raise HTTPException(504 if isinstance(reason, TimeoutError) else 503) from None
            except (ValueError, IndexError, KeyError, TypeError, RecursionError):
                raise HTTPException(502, "Invalid model output") from None

    @app.get("/")
    async def home():
        if cabin and voice and (ROOT / "dist/cabin.html").is_file():
            return FileResponse(ROOT / "dist/cabin.html")
        return FileResponse(ROOT / "index.html")

    @app.get("/{name}")
    async def asset(name: str):
        if name not in ASSETS and not (voice and name == "voice.mjs"):
            raise HTTPException(404)
        return FileResponse(ROOT / name)

    return app


if __name__ == "__main__":
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", choices=("kokoro", "Vivian", "Serena"))
    parser.add_argument("--deepseek", action="store_true", help="Enable DeepSeek in voice mode")
    parser.add_argument(
        "--cabin", action="store_true", help="Use the local snow scene on port 8116"
    )
    args = parser.parse_args()
    if args.cabin and (not args.voice or not (ROOT / "dist/cabin.html").is_file()):
        parser.error("--cabin requires --voice and a built dist/cabin.html")
    port = 8116 if args.cabin else 8113 if args.voice else PORT
    endpoint = key = voice = None
    if not args.voice or args.deepseek:
        endpoint = os.environ["OPENLIVE_QS_URL"]
        key = os.environ.pop("OPENLIVE_API_KEY", "") or getpass.getpass("DeepSeek API key: ")
    if args.voice:
        engine = speech.kokoro() if args.voice == "kokoro" else speech.qwen(args.voice)
        voice = speech.Speech(args.voice, engine)
    server = create_app(endpoint, key, voice=voice, address=f"{HOST}:{port}", cabin=args.cabin)
    uvicorn.run(server, host=HOST, port=port, access_log=False, proxy_headers=False)
