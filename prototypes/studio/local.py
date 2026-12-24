"""Optional loopback-only DeepSeek Studio for a single trusted developer."""

import asyncio
import getpass
import os
from pathlib import Path

import research
import uvicorn
import worker
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import FileResponse, Response
from pydantic import ValidationError
from relay.app import ASSETS, observation

ROOT = Path(__file__).parent
HOST = "127.0.0.1"
PORT = 8111
ADDRESS = f"{HOST}:{PORT}"


def create_app(endpoint, key):
    worker.validate_endpoint(endpoint)
    if not key:
        raise ValueError("Missing API key")
    app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
    busy = asyncio.Lock()
    assistant = research.Assistant()

    @app.middleware("http")
    async def local_only(request: Request, call_next):
        if request.headers.get("host") != ADDRESS:
            return Response(status_code=403)
        if request.method == "POST" and (
            request.headers.get("origin") != f"http://{ADDRESS}"
            or request.headers.get("x-openlive") != "studio"
        ):
            return Response(status_code=403)
        response = await call_next(request)
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/api/brain")
    async def status():
        return {"online": True, "agent": True, "research": True}

    @app.post("/api/research")
    async def prepare(request: Request):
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
        cue = await observation(request)
        # Aborting fetch cannot stop an already running upstream request.
        # Serialize its replacement and skip any queued requests since cancelled.
        async with busy:
            if await request.is_disconnected():
                raise HTTPException(499)
            try:
                return await asyncio.to_thread(worker.decide, cue, endpoint, key)
            except (OSError, ValueError, IndexError, KeyError, TypeError):
                raise HTTPException(502, "Model unavailable") from None

    @app.get("/")
    async def home():
        return FileResponse(ROOT / "index.html")

    @app.get("/{name}")
    async def asset(name: str):
        if name not in ASSETS:
            raise HTTPException(404)
        return FileResponse(ROOT / name)

    return app


if __name__ == "__main__":
    server = create_app(
        os.environ["OPENLIVE_QS_URL"],
        os.environ.pop("OPENLIVE_API_KEY", "") or getpass.getpass("DeepSeek API key: "),
    )
    uvicorn.run(server, host=HOST, port=PORT, access_log=False, proxy_headers=False)
