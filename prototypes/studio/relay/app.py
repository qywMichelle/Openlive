"""SSO-scoped rendezvous for Studio. Only in-flight requests live here."""

import asyncio
import json
from pathlib import Path
from time import monotonic
from uuid import uuid4

from fastapi import Depends, FastAPI, Header, HTTPException, Request
from fastapi.responses import FileResponse
from pydantic import BaseModel, ConfigDict, Field, ValidationError, model_validator

app = FastAPI(docs_url=None, redoc_url=None, openapi_url=None)
WEB = Path(__file__).parent / "web"
ASSETS = {
    "helper.js",
    "library.js",
    "desk.js",
    "app.js",
    "simulation.js",
    "agent.js",
    "program.js",
    "shots.js",
    "rundown.js",
    "editor.js",
    "vision.js",
    "quickstart.js",
    "room.svg",
    "studio.css",
}


def identity(decrypted_userinfo: str | None = Header(default=None, alias="Decrypted-Userinfo")):
    try:
        data = json.loads((decrypted_userinfo or "").encode("latin-1").decode("utf-8"))
        uid = data.get("userId") or data.get("id") or data.get("email")
        if uid:
            return str(uid)
    except (ValueError, UnicodeError, AttributeError):
        pass
    raise HTTPException(401, "Sign in to Cowork")


def actor(request: Request, uid: str = Depends(identity)):
    if request.headers.get("x-openlive") != "studio":
        raise HTTPException(403)
    return uid


class Question(BaseModel):
    model_config = ConfigDict(extra="forbid")
    author: str = Field(min_length=1, max_length=24)
    text: str = Field(min_length=1, max_length=120)


class Previous(BaseModel):
    question: str | None = Field(max_length=120)
    spoken: str = Field(min_length=1, max_length=180)


class Cue(BaseModel):
    model_config = ConfigDict(extra="forbid")
    topic: str = Field(min_length=1, max_length=48)
    segment: str = Field(min_length=1, max_length=24)
    question: Question | None
    history: list[Previous] = Field(max_length=4)


class Viewer(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    author: str = Field(min_length=1, max_length=24)
    count: int = Field(ge=1)
    last_text: str | None = Field(min_length=1, max_length=120)
    memory: str = Field(max_length=200)


class Room(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)
    recent: int = Field(ge=0)
    participants: int = Field(ge=0)
    quiet_seconds: float = Field(ge=0)


class Reference(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    title: str = Field(max_length=60)
    text: str = Field(max_length=160)
    product: str | None = Field(default=None, max_length=1)
    url: str | None = Field(default=None, max_length=1600)


class ResearchRow(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    query: str = Field(max_length=120)
    ids: list[int] = Field(min_length=1, max_length=20)
    source: str = Field(max_length=20)
    hits: list[Reference] = Field(max_length=2)


class ChatReply(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    ids: list[int] = Field(min_length=1, max_length=20)
    text: str = Field(min_length=1, max_length=120)


class ChatContext(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    eligible: list[int] = Field(max_length=20)
    recent: list[ChatReply] = Field(max_length=3)


class Observation(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True, allow_inf_nan=False)
    topic: str = Field(min_length=1, max_length=48)
    goal: str = Field(min_length=1, max_length=160)
    time: float = Field(ge=0)
    plan: list[str] = Field(max_length=8)
    done: list[str] = Field(max_length=32)
    memory: str = Field(max_length=800)
    history: list[dict] = Field(max_length=12)
    pending: int = Field(ge=0)
    messages: list[dict] = Field(max_length=20)
    changes: str = Field(max_length=1000)
    speaking: dict | None
    results: list[dict] = Field(max_length=24)
    products: list[str] = Field(max_length=20)
    reason: str = Field(max_length=200)
    viewers: list[Viewer] = Field(default_factory=list, max_length=10)
    room: Room | None = None
    catalog: dict[str, str] = Field(default_factory=dict, max_length=6)
    ideas: list[str] = Field(default_factory=list, max_length=12)
    covered: list[str] = Field(default_factory=list, max_length=8)
    research: list[ResearchRow] = Field(default_factory=list, max_length=3)
    researching: bool = False
    chat_helper: ChatContext | None = None

    @model_validator(mode="after")
    def validate_viewers(self):
        if not self.model_fields_set.intersection({"room", "viewers"}):
            return self  # v0.1 has neither field.
        if self.room is None or "viewers" not in self.model_fields_set:
            raise ValueError("Missing live context")
        if self.room.participants > self.room.recent:
            raise ValueError("Invalid participant count")
        if len({v.author for v in self.viewers}) != len(self.viewers):
            raise ValueError("Duplicate viewer")
        for group in self.messages:
            ids, authors = group.get("ids"), group.get("authors")
            if not (
                isinstance(ids, list)
                and isinstance(authors, list)
                and 1 <= len(ids) == len(authors) <= 20
                and all(isinstance(a, str) and 1 <= len(a) <= 24 for a in authors)
                and all(type(i) is int and i > 0 for i in ids)
            ):
                raise ValueError("Invalid grouped authors")
        return self


class Decision(BaseModel):
    model_config = ConfigDict(extra="forbid")
    summary: str = Field(min_length=1, max_length=120)
    calls: list[dict] = Field(min_length=1, max_length=6)


class Answer(BaseModel):
    text: str | None = Field(max_length=8192)


# The Cowork template runs one event loop. No chat history or credentials are stored.
class Link:
    def __init__(self):
        self.waiting = asyncio.Event()
        self.pending = {}
        self.seen = self.agent_seen = 0.0

    def online(self, agent=False):
        seen = self.agent_seen if agent else self.seen
        return bool(seen and monotonic() - seen < 38)

    async def ask(self, cue, request, agent=False):
        if not self.online(agent):
            raise HTTPException(503, "Worker offline")
        if len(self.pending) >= 2:
            raise HTTPException(429, "Busy")
        key = uuid4().hex
        result = asyncio.get_running_loop().create_future()
        self.pending[key] = (cue, result, agent)
        self.waiting.set()
        try:
            async with asyncio.timeout(27):
                while not result.done():
                    if await request.is_disconnected():
                        raise HTTPException(499, "Client disconnected")
                    await asyncio.wait({result}, timeout=0.25)
                return result.result()
        except TimeoutError:
            raise HTTPException(504, "Generation timed out") from None
        finally:
            self.pending.pop(key, None)

    async def take(self, agent=False):
        self.seen = monotonic()
        if agent:
            self.agent_seen = self.seen
        for _ in range(2):
            for key, (cue, task, decision) in self.pending.items():
                if decision and not agent:
                    continue
                if cue is not None and not task.done():
                    self.pending[key] = (None, task, decision)
                    return {"id": key, "input": cue, "agent": decision}
            self.waiting.clear()
            try:
                await asyncio.wait_for(self.waiting.wait(), timeout=15)
            except TimeoutError:
                break
        return {}

    def answer(self, key, text):
        entry = self.pending.get(key)
        if not entry or entry[0] is not None or entry[1].done():
            raise HTTPException(410, "Turn expired")
        self.seen = monotonic()
        if entry[2]:
            self.agent_seen = self.seen
        elif text and len(text) > 180:
            raise HTTPException(422, "Line too long")
        entry[1].set_result(text)


links: dict[str, Link] = {}


@app.get("/health")
def health():
    return {"ok": True}


@app.get("/api/brain")
async def status(uid: str = Depends(actor)):
    return {
        "online": uid in links and links[uid].online(),
        "agent": uid in links and links[uid].online(agent=True),
    }


@app.post("/api/line")
async def line(cue: Cue, request: Request, uid: str = Depends(actor)):
    if uid not in links:
        raise HTTPException(503, "Worker offline")
    text = await links[uid].ask(cue.model_dump(), request)
    if not text:
        raise HTTPException(502, "Model unavailable")
    return {"text": text}


async def observation(request: Request):
    body = bytearray()
    async for chunk in request.stream():
        if len(body) + len(chunk) > 65536:
            raise HTTPException(413, "Observation too large")
        body.extend(chunk)
    try:
        return Observation.model_validate_json(body).model_dump(exclude_unset=True)
    except ValidationError:
        raise HTTPException(422, "Invalid observation") from None


@app.post("/api/decide")
async def decide(request: Request, uid: str = Depends(actor)):
    if uid not in links or not links[uid].online(agent=True):
        raise HTTPException(503, "Agent offline")
    cue = await observation(request)
    text = await links[uid].ask(cue, request, agent=True)
    try:
        return Decision.model_validate_json(text or "")
    except ValidationError:
        raise HTTPException(502, "Invalid decision") from None


@app.post("/api/next")
async def take(request: Request, uid: str = Depends(actor)):
    agent = request.headers.get("x-openlive-agent") == "1"
    return await links.setdefault(uid, Link()).take(agent=agent)


@app.post("/api/answer/{key}")
async def answer(key: str, result: Answer, uid: str = Depends(actor)):
    if uid not in links:
        raise HTTPException(410)
    links[uid].answer(key, result.text)
    return {"ok": True}


@app.get("/")
def home(uid: str = Depends(identity)):
    return FileResponse(WEB / "index.html")


@app.get("/{name}")
def asset(name: str, uid: str = Depends(identity)):
    if name not in ASSETS:
        raise HTTPException(404)
    return FileResponse(WEB / name)
