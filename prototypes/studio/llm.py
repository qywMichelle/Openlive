"""Server-side Chat Completions adapters. Never take provider settings from a room."""

import json
import re
import urllib.request
from dataclasses import dataclass, field
from urllib.parse import urlsplit

QS_MODEL = "DeepSeek-V4.1-Flash"
QS_ENDPOINT = re.compile(
    r"https://rai-offline-service\.devops\.xiaohongshu\.com/qs-offline-[0-9-]+/v1/chat/completions"
)
LOOPBACK = {"127.0.0.1", "localhost", "::1"}


class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args):
        return None


def post(url, headers, data):
    request = urllib.request.Request(
        url,
        data=json.dumps(data, ensure_ascii=False).encode(),
        headers={"Content-Type": "application/json", **headers},
    )
    handlers = [NoRedirect()]
    if urlsplit(url).hostname in LOOPBACK:
        handlers.append(urllib.request.ProxyHandler({}))
    with urllib.request.build_opener(*handlers).open(request, timeout=23) as response:
        return json.loads(response.read(512_000))


def compatible_endpoint(base_url):
    if not base_url.isascii() or re.search(r"[\s\\@?#\x00-\x1f\x7f]", base_url):
        raise ValueError("Invalid OPENLIVE_LLM_BASE_URL")
    try:
        url = urlsplit(base_url)
        host = url.hostname
        port = url.port
    except ValueError:
        raise ValueError("Invalid OPENLIVE_LLM_BASE_URL") from None
    if (
        not host
        or port == 0
        or not re.fullmatch(r"(?:[A-Za-z0-9._-]+|\[[0-9A-Fa-f:.]+\])(?::[0-9]+)?", url.netloc)
    ):
        raise ValueError("Invalid OPENLIVE_LLM_BASE_URL")
    if url.scheme != "https" and not (url.scheme == "http" and host in LOOPBACK):
        raise ValueError("Use HTTPS or a loopback HTTP service")
    if url.path.rstrip("/").endswith("/chat/completions"):
        raise ValueError("Set OPENLIVE_LLM_BASE_URL without /chat/completions")
    return base_url.rstrip("/") + "/chat/completions"


@dataclass(frozen=True)
class ChatModel:
    provider: str
    url: str = field(repr=False)
    name: str
    key: str = field(repr=False)

    def __post_init__(self):
        if (
            not self.name
            or self.name != self.name.strip()
            or len(self.name) > 200
            or not self.name.isprintable()
        ):
            raise ValueError("Invalid model name")
        if self.key and not re.fullmatch(r"[!-~]+", self.key):
            raise ValueError("Invalid API key")
        if self.provider == "qs":
            if not QS_ENDPOINT.fullmatch(self.url):
                raise ValueError("Expected the QS chat completions endpoint")
            if not self.key:
                raise ValueError("Missing QS API key")
        elif self.provider == "openai-compatible":
            endpoint = compatible_endpoint(self.url)
            if not self.key and urlsplit(endpoint).hostname not in LOOPBACK:
                raise ValueError("Missing OPENLIVE_LLM_API_KEY")
        else:
            raise ValueError("Unknown model provider")
        self.check_public(self.name)

    @classmethod
    def qs(cls, endpoint, key, model=QS_MODEL):
        return cls("qs", endpoint, model, key)

    def check_public(self, text):
        if (self.key and self.key in text) or "<think" in text.lower():
            raise ValueError("Unusable model output")

    def generation_options(self):
        if self.provider == "qs" and self.name == QS_MODEL:
            return {"chat_template_kwargs": {"enable_thinking": False}}
        return {}

    def complete(self, cue, prompt):
        if self.provider == "qs":
            endpoint = self.url
            headers = {"api-key": self.key}
        else:
            endpoint = compatible_endpoint(self.url)
            headers = {"Authorization": f"Bearer {self.key}"} if self.key else {}
        body = post(
            endpoint,
            headers,
            {
                "model": self.name,
                **self.generation_options(),
                "messages": [
                    {"role": "system", "content": prompt},
                    {"role": "user", "content": json.dumps(cue, ensure_ascii=False)},
                ],
            },
        )
        text = body["choices"][0]["message"]["content"]
        if not isinstance(text, str) or not text.strip():
            raise ValueError("No usable response")
        self.check_public(text)
        return text


def read_stream(response):
    # Wait for a complete turn before authorizing any part for speech.
    parts = []
    remaining = 128_000
    stopped = False
    while remaining > 0:
        line = response.readline(remaining)
        if not line:
            break
        remaining -= len(line)
        if not line.startswith(b"data:"):
            continue
        data = line[5:].strip()
        if data == b"[DONE]":
            if stopped and parts:
                return "".join(parts)
            break
        event = json.loads(data)
        if not isinstance(event, dict) or "error" in event:
            break
        if event.get("choices") == []:
            continue
        choice = event["choices"][0]
        if (
            not isinstance(choice, dict)
            or stopped
            or choice.get("finish_reason") not in (None, "stop")
        ):
            break
        delta = choice["delta"]
        if not isinstance(delta, dict) or delta.get("tool_calls"):
            break
        if delta.get("content"):
            parts.append(delta["content"])
        stopped = choice.get("finish_reason") == "stop"
    raise ValueError("Incomplete response")


class MaaSStream:
    """Fixed HTTPS target. Legacy Studio launchers use the family name for handoff."""

    name = "DeepSeek-V4.1-Flash"
    model = "deepseek-v4.1-flash-1214"
    endpoint = "https://maas.devops.xiaohongshu.com/gateway-v2/v1/chat/completions"

    def __init__(self, key):
        if not re.fullmatch(r"[!-~]+", key):
            raise ValueError("Missing or invalid MaaS API key")
        self._key = key

    def complete(self, cue, prompt):
        body = {
            "model": self.model,
            "messages": [
                {"role": "system", "content": prompt},
                {"role": "user", "content": json.dumps(cue, ensure_ascii=False)},
            ],
            "max_tokens": 256,
            "stream": True,
            "thinking": {"type": "disabled"},
            "chat_template_kwargs": {"enable_thinking": False},
        }
        request = urllib.request.Request(
            self.endpoint,
            data=json.dumps(body, ensure_ascii=False).encode(),
            headers={"Content-Type": "application/json", "api-key": self._key},
        )
        with urllib.request.build_opener(NoRedirect()).open(request, timeout=15) as response:
            text = read_stream(response)
        if self._key in text or "<think" in text.lower():
            raise ValueError("Invalid MaaS response")
        return text
