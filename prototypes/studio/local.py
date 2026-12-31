"""Single-user loopback Studio with optional local speech and model decisions."""

import argparse
import asyncio
import getpass
import json
import os
import warnings
from http.client import HTTPException as ProtocolError
from pathlib import Path
from urllib.error import HTTPError, URLError

import cabin_frames
import cabin_host
import cabin_media
import cabin_motion
import llm
import program_host
import program_video
import qs_idle
import research
import speech
import uvicorn
import vision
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


def read_cabin_reply(response):
    """Preserve only known Studio error categories across a local handoff."""
    if response.status != 200:
        if response.status in (401, 403, 422, 429, 502, 503, 504):
            raise HTTPException(response.status)
        raise HTTPException(503)
    body = response.read(8193)
    if len(body) > 8192:
        raise ValueError("Oversized local response")
    result = json.loads(body)
    if not isinstance(result, dict) or not isinstance(result.get("text"), str):
        raise TypeError("Invalid local response")
    return result["text"]


def create_app(
    endpoint=None,
    key=None,
    *,
    model=None,
    voice=None,
    address=ADDRESS,
    cabin=False,
    cabin_model=None,
    program_model=None,
    local_vision=False,
    program_renderer=None,
    c4_source=None,
    frame_port=None,
    coat_source=None,
    presence=False,
):
    # Keep the original positional QS/offline entry point for existing launchers.
    if endpoint is not None or key is not None:
        if model is not None or not endpoint:
            raise ValueError("Conflicting model settings")
        model = llm.ChatModel.qs(endpoint, key)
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
    if program_renderer is not None:
        program_video.register(app, voice, program_renderer)
        media["programVideo"] = True
    if local_vision:
        vision.register(app)
        media["programVision"] = True
    if frame_port is not None:
        if not cabin or not voice or voice.name != "kokoro" or address == f"{HOST}:{frame_port}":
            raise ValueError("Frame forwarding requires a separate cabin port and Kokoro")
        bridge = cabin_frames.CabinFrames(frame_port)
        app.state.cabin_frames = bridge
        app.post("/api/cabin/frames/{key}")(bridge.take)
        media["cabinFrames"] = True
    if cabin and coat_source:
        try:
            coat = cabin_media.load_coat(coat_source)
        except (OSError, ValueError):
            media["coat"] = False
        else:
            media["coat"] = True

            @app.get("/cabin-coat.mp4")
            async def outfit(request: Request):
                if request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
                    raise HTTPException(403)
                return Response(
                    coat,
                    media_type="video/mp4",
                    headers={"Cross-Origin-Resource-Policy": "same-origin"},
                )

    if cabin and c4_source:
        try:
            movie = cabin_media.load_c4(c4_source)
        except ValueError:
            media["c4"] = False
        else:
            media["c4"] = True

            @app.get("/cabin-c4.mp4")
            async def opening(request: Request):
                if request.headers.get("sec-fetch-site") not in (None, "same-origin", "none"):
                    raise HTTPException(403)
                return Response(
                    movie,
                    media_type="video/mp4",
                    headers={"Cross-Origin-Resource-Policy": "same-origin"},
                )

            if presence:
                try:
                    samples = cabin_motion.build(movie)
                except ValueError:
                    media["cabinMotion"] = False
                else:
                    media["cabinMotion"] = True

                    @app.get("/cabin-motion.bin")
                    async def motion(request: Request):
                        if request.headers.get("sec-fetch-site") != "same-origin":
                            raise HTTPException(403)
                        return Response(
                            samples,
                            media_type="application/octet-stream",
                            headers={"Cross-Origin-Resource-Policy": "same-origin"},
                        )

    warm = cabin_model if cabin and isinstance(cabin_model, qs_idle.WarmQS) else None
    if warm:

        @app.post("/api/cabin/idle/stop")
        async def stop_idle():
            warm.stop()
            return warm.status()

    if program_model is not None:
        media["programModel"] = program_model.name
    if model is not None:
        media["model"] = model.name
    if cabin and cabin_model is not None:
        media["cabinModel"] = cabin_model.name
        if isinstance(cabin_model, llm.MaaSStream):
            media["cabinProvider"] = "maas"
            media["cabinModelId"] = cabin_model.model
    if voice:
        media["voice"] = voice.name
        app.post("/api/speech")(voice.speak)
        bundle = ROOT / "dist/avatar.js"
        avatar = speech.MODELS / "avatar.vrm"
        if bundle.is_file():
            media["avatar"] = avatar.is_file()
            product = ROOT / "dist/cloud75.glb"
            if product.is_file():
                media["product"] = "cloud75"

                @app.get("/cloud75.glb")
                async def keyboard():
                    if not product.is_file():
                        raise HTTPException(404)
                    return FileResponse(product, media_type="model/gltf-binary")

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
                if not avatar.is_file():
                    raise HTTPException(404)
                return FileResponse(avatar, media_type="model/gltf-binary")

    @app.get("/api/brain")
    async def status():
        online = model is not None
        status = {"online": online, "agent": online, "research": online, **media}
        if warm:
            status["qsIdle"] = warm.status()
        return status

    @app.post("/api/research")
    async def prepare(request: Request):
        if model is None:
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
                return await asyncio.to_thread(assistant.run, batch, model)
        except TimeoutError:
            return {"suggestions": [], "notice": "资料助理超时，使用本地资料"}

    @app.post("/api/decide")
    async def decide(request: Request):
        if model is None:
            raise HTTPException(404)
        return await infer(request, worker.decide, await observation(request), model)

    @app.post("/api/program/line")
    async def program_line(request: Request):
        if program_model is None:
            raise HTTPException(404)
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 8192:
                raise HTTPException(413)
            body.extend(chunk)
        try:
            brief = program_host.BRIEF.validate_json(body)
        except ValidationError:
            raise HTTPException(422, "Invalid program brief") from None
        return await infer(request, program_host.generate, brief, program_model)

    @app.post("/api/cabin/line")
    async def cabin_line(request: Request):
        provider = cabin_model or model
        if not cabin or provider is None:
            raise HTTPException(404)
        body = bytearray()
        async for chunk in request.stream():
            if len(body) + len(chunk) > 8192:
                raise HTTPException(413)
            body.extend(chunk)
        try:
            brief = cabin_host.Brief.model_validate_json(body)
        except ValidationError:
            raise HTTPException(422, "Invalid brief") from None
        return await infer(request, cabin_host.generate, brief, provider)

    async def infer(request, run, cue, provider):
        # Aborting fetch cannot stop an already running upstream request.
        # Serialize its replacement and skip any queued requests since cancelled.
        async with busy:
            if await request.is_disconnected():
                raise HTTPException(499)
            try:
                return await asyncio.to_thread(run, cue, provider)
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


def configured_model(provider, voice):
    if provider is None:
        provider = "offline" if voice else "qs"
    if provider == "offline":
        return None
    if provider == "qs":
        endpoint = os.environ.get("OPENLIVE_QS_URL", "")
        if not llm.QS_ENDPOINT.fullmatch(endpoint):
            raise ValueError("Expected OPENLIVE_QS_URL for QS")
        key = os.environ.pop("OPENLIVE_API_KEY", "") or getpass.getpass("QS API key: ")
        return llm.ChatModel.qs(endpoint, key, os.environ.get("OPENLIVE_QS_MODEL", llm.QS_MODEL))
    return llm.ChatModel(
        provider,
        os.environ.get("OPENLIVE_LLM_BASE_URL", ""),
        os.environ.get("OPENLIVE_LLM_MODEL", ""),
        os.environ.pop("OPENLIVE_LLM_API_KEY", ""),
    )


def main(argv=None):
    parser = argparse.ArgumentParser()
    parser.add_argument("--voice", choices=("kokoro", "Vivian", "Serena"))
    parser.add_argument(
        "--port",
        type=int,
        help="Loopback port (default 8116 for cabin, 8113 with voice, 8111 without)",
    )
    parser.add_argument("--models-dir", type=Path, help="Local avatar and speech model directory")
    parser.add_argument("--vision", action="store_true", help="Enable local Mac photo analysis")
    parser.add_argument(
        "--program-renderer",
        type=Path,
        help="Trusted private photo renderer executable (requires --vision --voice kokoro)",
    )
    group = parser.add_mutually_exclusive_group()
    group.add_argument(
        "--cabin-direct",
        action="store_true",
        help="Opt in to text-only HTTP streaming on a trusted network",
    )
    group.add_argument(
        "--cabin-qs", action="store_true", help="Use QS for cabin host speech text only"
    )
    group.add_argument(
        "--cabin-maas", action="store_true", help="Use MaaS DeepSeek for cabin speech text only"
    )
    group.add_argument(
        "--program-maas", action="store_true", help="Enable MaaS only for opted-in rundowns"
    )
    group.add_argument("--llm", choices=("offline", "qs", "openai-compatible"))
    group.add_argument(
        "--deepseek", dest="llm", action="store_const", const="qs", help="Alias for --llm qs"
    )
    parser.add_argument(
        "--cabin", action="store_true", help="Use the local snow scene on port 8116"
    )
    parser.add_argument(
        "--qs-keepalive",
        action="store_true",
        help="Keep cabin QS warm after 90 idle minutes for up to eight hours",
    )
    parser.add_argument(
        "--cabin-c4",
        action="store_true",
        help="Verify the approved opening from OPENLIVE_C4_SOURCE",
    )
    parser.add_argument(
        "--cabin-frame-port",
        type=int,
        help="Opt in to an approved OLV1 loopback forward for synthesized cabin audio",
    )
    parser.add_argument("--cabin-coat", type=Path, help="Local verified AVA-22 coat introduction")
    parser.add_argument(
        "--cabin-presence", action="store_true", help="Use silent C4 motion with local speech"
    )
    args = parser.parse_args(argv)
    renderer = None
    if args.program_renderer:
        path = args.program_renderer.expanduser().resolve()
        if not args.vision or args.voice != "kokoro" or args.cabin:
            parser.error("--program-renderer requires Studio --vision --voice kokoro")
        if not path.is_file() or not os.access(path, os.X_OK):
            parser.error("Expected a trusted executable for --program-renderer")
        renderer = [str(path)]
    if args.vision and not (vision.HELPER.is_file() and os.access(vision.HELPER, os.X_OK)):
        parser.error("Build dist/openlive-vision before enabling --vision")
    if args.cabin_presence and not args.cabin_c4:
        parser.error("--cabin-presence requires --cabin-c4")
    if args.cabin_coat and not args.cabin:
        parser.error("--cabin-coat requires --cabin")
    if args.qs_keepalive and not args.cabin_qs:
        parser.error("--qs-keepalive requires --cabin-qs")
    if args.cabin_c4 and not (args.cabin and os.environ.get("OPENLIVE_C4_SOURCE")):
        parser.error("--cabin-c4 requires --cabin and OPENLIVE_C4_SOURCE")
    if args.cabin and (not args.voice or not (ROOT / "dist/cabin.html").is_file()):
        parser.error("--cabin requires --voice and a built dist/cabin.html")

    port = (
        args.port
        if args.port is not None
        else (8116 if args.cabin else 8113 if args.voice else PORT)
    )
    if args.cabin_frame_port is not None and (
        not args.cabin
        or args.voice != "kokoro"
        or args.cabin_frame_port == port
        or not 1 <= args.cabin_frame_port <= 65535
    ):
        parser.error("Use a separate authorized --cabin-frame-port with --cabin --voice kokoro")
    if not 1 <= port <= 65535:
        parser.error("Invalid loopback port")
    try:
        if (args.cabin_direct or args.cabin_qs or args.cabin_maas) and not args.cabin:
            parser.error("Cabin providers require --cabin")
        cabin_model = program_model = None
        if args.cabin_qs:
            cabin_model = configured_model("qs", args.voice)
        elif args.cabin_maas or args.program_maas:
            with warnings.catch_warnings():
                warnings.simplefilter("error", getpass.GetPassWarning)
                try:
                    key = getpass.getpass("MaaS API key (hidden): ")
                except (getpass.GetPassWarning, EOFError):
                    parser.error("MaaS requires a terminal with hidden input")
            if args.program_maas:
                program_model = llm.MaaSStream(key)
            else:
                cabin_model = llm.MaaSStream(key)
            del key
        elif args.cabin_direct:
            cabin_model = cabin_host.DirectStream(os.environ.get("OPENLIVE_CABIN_ADDRESS", ""))
        provider = "offline" if args.vision and args.llm is None else args.llm
        model = None if cabin_model or program_model else configured_model(provider, args.voice)
    except ValueError as error:
        parser.error(str(error))
    if args.models_dir is not None:
        speech.MODELS = args.models_dir.expanduser().resolve()
    voice = None
    if args.voice:
        engine = speech.kokoro() if args.voice == "kokoro" else speech.qwen(args.voice)
        voice = speech.Speech(args.voice, engine)
    warm = qs_idle.WarmQS(cabin_model) if args.qs_keepalive else None
    server = create_app(
        model=model,
        voice=voice,
        cabin=args.cabin,
        cabin_model=warm or cabin_model,
        program_model=program_model,
        local_vision=args.vision,
        program_renderer=renderer,
        frame_port=args.cabin_frame_port,
        coat_source=args.cabin_coat,
        presence=args.cabin_presence,
        c4_source=os.environ.get("OPENLIVE_C4_SOURCE") if args.cabin_c4 else None,
        address=f"{HOST}:{port}",
    )
    if warm:
        warm.start()
    try:
        uvicorn.run(server, host=HOST, port=port, access_log=False, proxy_headers=False)
    finally:
        if warm:
            warm.stop()


if __name__ == "__main__":
    main()
